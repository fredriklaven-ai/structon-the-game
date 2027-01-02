import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAR_START, CITY_PLOTS, PLOT_REACH, canDriveTo, createCar, onRoad, stepCar } from './city.js';
import {
    angleDelta,
    findRoute,
    formatDistance,
    locateOnRoute,
    maneuverIcon,
    nextManeuver,
    pointAlong,
    remainingPoints,
    startNavigation,
    updateNavigation
} from './navigation.js';

const ids = Object.keys(CITY_PLOTS);

/** En försiktig förare som följer rutten och saktar in före svängar. */
function drive(nav, car, steps = 6000) {
    let reroutes = 0;
    for (let i = 0; i < steps && !nav.arrived; i++) {
        const target = pointAlong(nav.route, nav.along + 5);
        const diff = angleDelta(car.heading, Math.atan2(target.x - car.x, target.z - car.z));
        const limit = nav.maneuver.distance < 14 || Math.abs(diff) > 0.4 ? 6 : 14;
        car = stepCar(car, { throttle: car.speed < limit ? 1 : 0, steer: Math.max(-1, Math.min(1, diff * 2.5)), brake: car.speed > limit + 3 }, 0.05);
        nav = updateNavigation(nav, car);
        if (nav.rerouted) reroutes++;
    }
    return { nav, car, reroutes };
}

test('rutten går längs gatorna och vänder aldrig tillbaka samma väg', () => {
    const starts = [CAR_START, ...Object.values(CITY_PLOTS), { x: 28, z: 120 }, { x: -60, z: 2 }, { x: 120, z: 72 }];
    for (const from of starts) {
        for (const id of ids) {
            const route = findRoute(from, id);
            assert.ok(route, id);
            const end = route.points[route.points.length - 1];
            assert.ok(Math.hypot(end.x - CITY_PLOTS[id].x, end.z - CITY_PLOTS[id].z) <= PLOT_REACH);
            assert.ok(onRoad(end.x, end.z));
            for (let s = 0; s <= route.length; s += 1) {
                const p = pointAlong(route, s);
                assert.ok(canDriveTo(p.x, p.z), `${id} vid ${s}`);
            }
            for (let i = 2; i < route.points.length; i++) {
                const [a, b, c] = route.points.slice(i - 2, i + 1);
                const turn = angleDelta(Math.atan2(b.x - a.x, b.z - a.z), Math.atan2(c.x - b.x, c.z - b.z));
                assert.ok(Math.abs(turn) < 2.8, `${id} vänder vid ${b.x},${b.z}`);
            }
        }
    }
});

test('rutten tar närmaste vägen och slutar där bilen når tomten', () => {
    const route = findRoute(CAR_START, 'solbacken');
    assert.deepEqual(route.points, [{ x: 6, z: 72 }, { x: 28, z: 72 }, { x: 28, z: 158 }]);
    assert.equal(route.length, 108);
    assert.ok(Math.abs(route.arrival - (108 - PLOT_REACH)) <= 0.5);
    assert.deepEqual(route.turns, [{ at: 22, side: 'left' }]);
    assert.equal(findRoute(CAR_START, 'finns-inte'), null);
});

test('rutten undviker onödiga svängar och väljer rätt utfart från en tomt', () => {
    // Från Kärrtomtens mitt finns fyra lika nära gator. Utfarten går norrut mot bron.
    const out = findRoute({ ...CITY_PLOTS.karrtomten, heading: 0 }, 'solbacken');
    assert.deepEqual(out.points[1], { x: -17, z: -32 });
    const across = findRoute({ x: 28, z: 158, heading: Math.PI }, 'karrtomten');
    assert.ok(across.turns.length <= 3, JSON.stringify(across.points));
});

test('vid två nästan lika långa vägar väljs den som ligger framför bilen', () => {
    // Mitt på gatan mellan två korsningar, med målet rakt norrut bakom kvarteret.
    const east = findRoute({ x: 39, z: 50, heading: Math.PI / 2 }, 'citylaget');
    const west = findRoute({ x: 39, z: 50, heading: -Math.PI / 2 }, 'citylaget');
    assert.equal(east.points[1].x, 50);
    assert.equal(west.points[1].x, 28);
});

test('instruktionerna säger sväng, vänd och var målet ligger', () => {
    const route = findRoute(CAR_START, 'solbacken');
    assert.deepEqual(nextManeuver(route, CAR_START, 0), { kind: 'left', distance: 22, text: 'Sväng vänster om 20\u00a0m' });
    assert.equal(nextManeuver(route, { x: 24, z: 72, heading: Math.PI / 2 }, 18).text, 'Sväng vänster nu');
    assert.equal(nextManeuver(route, { ...CAR_START, heading: -Math.PI / 2 }, 0).kind, 'uturn');
    assert.equal(nextManeuver(route, { ...CAR_START, heading: 0 }, 0).text, 'Sväng höger');
    assert.equal(nextManeuver(route, { x: 28, z: 90, heading: 0 }, 40).kind, 'straight');
    assert.equal(nextManeuver(route, { x: 28, z: 130, heading: 0 }, 80).kind, 'arrive');

    const city = findRoute(CAR_START, 'citylaget');
    assert.equal(nextManeuver(city, { x: 16, z: 72, heading: Math.PI / 2 }, 10).text, 'Målet till vänster om 12\u00a0m');
    assert.equal(formatDistance(123), '125\u00a0m');
    assert.match(maneuverIcon('right'), /path/);
});

test('ett hörn som bilen kört förbi behåller svänginstruktionen', () => {
    const route = findRoute(CAR_START, 'solbacken');
    const car = { x: 31, z: 75, heading: Math.PI / 2, speed: 10 };
    assert.equal(nextManeuver(route, car, 25).text, 'Sväng vänster nu');
    assert.equal(nextManeuver(route, { x: 18, z: 72, heading: Math.PI / 2, speed: 16 }, 12).text, 'Sväng vänster nu');
});

test('bilen som följer vägvisningen kommer fram mellan alla tomter', () => {
    for (const fromId of ids) {
        for (const toId of ids) {
            if (fromId === toId) continue;
            const car = createCar({ ...CITY_PLOTS[fromId], heading: 0 });
            const result = drive(startNavigation(car, toId), car);
            assert.ok(result.nav.arrived, `${fromId} → ${toId}`);
            assert.equal(result.reroutes, 0, `${fromId} → ${toId}`);
        }
    }
});

test('fel väg ger en ny rutt från bilens läge', () => {
    let nav = startNavigation(CAR_START, 'solbacken');
    const version = nav.version;
    nav = updateNavigation(nav, { x: 16, z: 72, heading: Math.PI / 2 });
    assert.equal(nav.rerouted, false);
    assert.equal(nav.version, version);
    assert.equal(nav.remaining, 82);

    nav = updateNavigation(nav, { x: 50, z: 72, heading: Math.PI / 2 });
    assert.equal(nav.rerouted, true);
    assert.deepEqual(nav.route.points[0], { x: 50, z: 72 });

    let back = startNavigation({ x: 28, z: 100, heading: 0 }, 'karrtomten');
    back = updateNavigation(back, { x: 28, z: 80, heading: Math.PI });
    back = updateNavigation(back, { x: 28, z: 98, heading: 0 });
    assert.equal(back.rerouted, true);
});

test('ingen vägvisning när bilen redan står vid tomten', () => {
    assert.equal(startNavigation({ ...CITY_PLOTS.citylaget, heading: 0 }, 'citylaget'), null);
    const nav = startNavigation(CAR_START, 'citylaget');
    const done = updateNavigation(nav, { x: 39, z: 72, heading: 0 });
    assert.equal(done.arrived, true);
    assert.equal(done.remaining, 0);
});

test('återstående rutt börjar vid bilen', () => {
    const route = findRoute(CAR_START, 'solbacken');
    const spot = locateOnRoute(route, 30, 100);
    assert.equal(spot.along, 50);
    assert.equal(spot.offset, 2);
    assert.deepEqual(remainingPoints(route, 50), [{ x: 28, z: 100 }, { x: 28, z: 158 }]);
});
