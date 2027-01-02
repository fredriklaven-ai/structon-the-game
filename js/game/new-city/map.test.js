import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, NODES, PLACES, ROAD_CLASSES, ROADS, START, center, createDriver, drivable, findPath, groundAt, inside, linksAt, measureRoute, nearestRoad, placeFor, places, pointOnPath } from './map.js';
import { solidVolumes } from './blocks.js';
import { Measurement } from './measure.js';

// Kartan väljs när city.js läses in.
globalThis.location = { search: '?stad=ny' };
const city = await import('../city.js');
const nav = await import('../navigation.js');
const { mapBounds } = await import('../plot-map.js');
const { wantsNewCity } = await import('./adapter.js');

const PLOTS = ['solbacken', 'karrtomten', 'tegelkanten', 'flygstraket', 'hamnlaget', 'citylaget'];
const LANDMARKS = ['centralplan', 'centralstationen', 'vasagatan', 'gamla-stan', 'kungliga-slottet'];

test('nya kartan väljs bara med ?stad=ny', () => {
    assert.equal(wantsNewCity('?stad=ny'), true);
    assert.equal(wantsNewCity(''), false);
    assert.equal(wantsNewCity('?stad=gammal'), false);
});

test('manusets id finns på kartan och slås upp mot en angöring', () => {
    assert.deepEqual(Object.keys(PLACES).sort(), [...PLOTS, ...LANDMARKS].sort());
    assert.deepEqual(Object.keys(city.CITY_PLOTS).sort(), [...PLOTS].sort());
    assert.deepEqual(city.LANDMARKS.map((l) => l.id).sort(), [...LANDMARKS].sort());
    assert.equal(placeFor({ landmarkId: 'gamla-stan' }).id, 'gamla-stan');
    assert.equal(placeFor({ plotId: 'hamnlaget' }).kind, 'plot');
    assert.equal(placeFor('kontoret'), null);
    for (const id of PLOTS) {
        assert.equal(city.plotSite(id).x, PLACES[id].bay.x);
        assert.deepEqual(city.plotBuildingPoint(city.plotSite(id)), center(PLACES[id].lot));
        assert.equal(city.nearestPlot(PLACES[id].bay.x, PLACES[id].bay.z).id, id);
    }
    for (const id of LANDMARKS) assert.equal(city.nearestLandmark(PLACES[id].bay.x, PLACES[id].bay.z).id, id);
});

test('vägnätet hänger ihop och går på land eller bro', () => {
    const seen = new Set(), open = [Object.keys(NODES)[0]];
    while (open.length) {
        const id = open.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        for (const l of linksAt(id)) open.push(l.to);
    }
    assert.equal(seen.size, Object.keys(NODES).length);
    for (const n of Object.values(NODES)) assert.ok(Number.isFinite(n.y));
    for (const r of ROADS) {
        if (r.cls === 'bridge') continue;
        for (let s = 0; s <= r.len; s += 2) assert.ok(groundAt(r.x1 + r.ux * s, r.z1 + r.uz * s), `${r.name} över vatten`);
    }
    const width = (c) => 2 * (ROAD_CLASSES[c].halfWidth + ROAD_CLASSES[c].sidewalk);
    assert.ok(width('main') >= 18 && width('main') <= 22);
    assert.ok(width('local') >= 12 && width('local') <= 14);
    assert.ok(width('alley') >= 8 && width('alley') <= 9);
    assert.ok(width('link') >= 10 && width('link') <= 14);
});

test('hus och tomter lämnar gaturummet fritt', () => {
    const solid = [...solidVolumes(), ...places('plot').map((p) => p.lot)];
    for (const r of ROADS) {
        const reach = r.halfWidth + r.sidewalk - 0.1;
        const box = { x0: Math.min(r.x1, r.x2) - reach, x1: Math.max(r.x1, r.x2) + reach, z0: Math.min(r.z1, r.z2) - reach, z1: Math.max(r.z1, r.z2) + reach };
        for (const v of solid) assert.ok(!(v.x0 < box.x1 && v.x1 > box.x0 && v.z0 < box.z1 && v.z1 > box.z0), `${r.name} krockar med ${JSON.stringify(v)}`);
    }
    for (const p of places('plot')) assert.ok(groundAt(p.lot.x0, p.lot.z0) && groundAt(p.lot.x1, p.lot.z1), p.id);
    const lot = PLACES.citylaget.lot;
    assert.deepEqual([lot.x1 - lot.x0, lot.z1 - lot.z0], [50, 38]);
    assert.ok(BLOCKS.some((b) => inside(b, 90, 132)));
});

test('alla angöringar nås från starten och från varandra', () => {
    for (const p of places()) {
        const hit = nearestRoad(p.bay.x, p.bay.z);
        assert.ok(hit.distance <= hit.road.halfWidth, `${p.id} ligger utanför körbanan`);
        assert.ok(drivable(p.bay.x, p.bay.z));
        for (const from of [START, ...places().map((q) => q.bay)]) {
            const path = findPath(from, p.bay);
            assert.ok(path, p.id);
            for (let s = 0; s < path.length; s += 5) {
                const q = pointOnPath(path.points, s);
                assert.ok(city.canDriveTo(q.x, q.z));
            }
        }
    }
    for (const id of PLOTS) assert.ok(nav.findRoute(city.createCar(), id), id);
});

test('bilen kan köra till varje angöring', () => {
    for (const p of places()) {
        let car = city.createCar();
        const driver = createDriver(findPath(car, p.bay).points);
        for (let i = 0; i < 6000 && !driver.done; i++) car = city.stepCar(car, driver.input(car), 0.05);
        assert.ok(Math.hypot(car.x - p.bay.x, car.z - p.bay.z) < 10, `${p.id}: stannade vid ${car.x}, ${car.z}`);
    }
});

test('körsträckorna i akt I följer planen', () => {
    const len = (a, b) => findPath(PLACES[a].bay, PLACES[b].bay).length;
    const near = (v, want) => assert.ok(Math.abs(v - want) < want * 0.2, `${v} mot ${want}`);
    near(len('centralplan', 'hamnlaget'), 550);
    near(len('citylaget', 'solbacken'), 350);
    near(len('solbacken', 'gamla-stan'), 600);
    near(len('gamla-stan', 'karrtomten'), 250);
});

test('sparad position från gamla kartan ger start i City', () => {
    const car = city.createCar({ x: 45, z: 85, heading: 1 });
    assert.deepEqual([car.x, car.z, car.heading], [START.x, START.z, START.heading]);
    const kept = city.createCar(city.stepCar({ ...car, x: 60 }, {}, 0.05));
    assert.equal(kept.x, 60);
    const site = city.plotSite('citylaget');
    assert.equal(city.createCar({ x: site.x, z: site.z, heading: 0 }).heading, PLACES.citylaget.bay.heading);
    const b = mapBounds();
    assert.ok(b.minX < -680 && b.maxX > 430);
});

test('mätläget kör hela sträckan och sammanfattar', () => {
    const m = new Measurement(50);
    assert.ok(measureRoute().length > 1000);
    while (!m.done) m.record({ drawCalls: 10, triangles: 100 }, 0.1, m.pose(0.1));
    const r = m.summary();
    assert.equal(r.drawCalls.max, 10);
    assert.equal(r.triangles.avg, 100);
    assert.ok(Math.abs(r.fps - 10) < 0.01);
});
