import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    CAR_START,
    CITY_PLOTS,
    cityGroundHeight,
    createCar,
    distToSegment,
    isWater,
    LANDMARKS,
    nearestLandmark,
    nearestPlot,
    plotGuide,
    steerHint,
    PLOT_GUIDE_REACH,
    PLOT_REACH,
    onRoad,
    plotBuildingPoint,
    RAIL_BRIDGE,
    ROAD_HALF_WIDTH,
    ROADS,
    routeToPlot,
    stepCar,
    steerAlongRoute
} from './city.js';
import { PLOTS } from './development.js';

test('stadstomter är rivna kvarter och ytterområden kräver exploatering', () => {
    const city = PLOTS.filter((plot) => plot.zone === 'city');
    const outer = PLOTS.filter((plot) => plot.zone === 'development');
    assert.ok(city.length >= 2);
    assert.ok(outer.length >= 2);
    for (const plot of city) {
        assert.equal(plot.site, 'demolished');
        assert.equal(CITY_PLOTS[plot.id].zone, 'city');
    }
    for (const plot of outer) {
        assert.equal(plot.site, 'exploatering');
        assert.ok(plot.agreement?.cost > 0);
        assert.ok(plot.agreement?.days > 0);
    }
});

test('bilen håller sig på gatan och kan köras', () => {
    assert.equal(onRoad(CAR_START.x, CAR_START.z), true);
    assert.equal(onRoad(CITY_PLOTS.citylaget.x, CITY_PLOTS.citylaget.z), false);
    let car = createCar();
    for (let i = 0; i < 40; i++) {
        car = stepCar(car, { throttle: 1, steer: 0, brake: false }, 0.05);
    }
    assert.ok(car.x > CAR_START.x);
    assert.equal(onRoad(car.x, car.z), true);
});

test('bilen kan köras från en stadstomt till ett exploateringsområde', () => {
    let car = createCar({ x: CAR_START.x, z: CAR_START.z, heading: 0 });
    const route = routeToPlot(car, 'solbacken');
    assert.ok(route.length > 3);
    let index = 0;
    for (let step = 0; step < 2400; step++) {
        const guided = steerAlongRoute(car, route, index);
        index = guided.index;
        car = stepCar(car, guided.input, 0.05);
        const near = nearestPlot(car.x, car.z);
        if (near?.id === 'solbacken') break;
    }
    const arrived = nearestPlot(car.x, car.z);
    assert.equal(arrived?.id, 'solbacken');
});

test('alla tomter går att nå längs innerstadens gator', () => {
    for (const plotId of Object.keys(CITY_PLOTS)) {
        let car = createCar();
        const route = routeToPlot(car, plotId);
        assert.ok(route.length > 2, plotId);
        let index = 0;
        for (let step = 0; step < 4000; step++) {
            const guided = steerAlongRoute(car, route, index);
            index = guided.index;
            car = stepCar(car, guided.input, 0.05);
            if (nearestPlot(car.x, car.z)?.id === plotId) break;
        }
        assert.equal(nearestPlot(car.x, car.z)?.id, plotId);
    }
});

test('vattnet ligger kring öarna och yttervägarna ligger över terrängen', () => {
    assert.equal(isWater(-40, 20), true);
    assert.equal(isWater(10, 20), false);
    assert.equal(cityGroundHeight(150, 50), 0);
    assert.equal(cityGroundHeight(-168, 64), 0);
    assert.equal(cityGroundHeight(28, 140), 0);
    assert.ok(cityGroundHeight(-40, 20) < -0.2);
    assert.ok(cityGroundHeight(70, 90) >= 0);
});

test('innersta staden har station, Vasagatan, Centralplan, vatten och slott', () => {
    const station = LANDMARKS.find((item) => item.id === 'centralstationen');
    const palace = LANDMARKS.find((item) => item.id === 'kungliga-slottet');
    assert.equal(isWater(station.x, station.z), false);
    assert.equal(isWater(palace.x, palace.z), false);
    assert.equal(onRoad(-16, 58), true);
    assert.equal(onRoad(-3, 44), true);
    assert.equal(isWater(10, 33), true);
    assert.equal(isWater(0, 33), true);
    assert.ok(cityGroundHeight(-16, 32) < -0.2);
    assert.ok(cityGroundHeight(42, 28) < -0.2);
    assert.equal(nearestLandmark(-16, 58)?.id, 'vasagatan');
    assert.equal(nearestLandmark(-3, 61)?.name, 'Centralstationen');
    assert.equal(nearestLandmark(29, 27)?.name, 'Kungliga slottet');
    assert.equal(isWater(RAIL_BRIDGE.x, RAIL_BRIDGE.z0), false);
    assert.equal(isWater(RAIL_BRIDGE.x, RAIL_BRIDGE.z1), false);
    assert.equal(isWater(RAIL_BRIDGE.x, 12), true);
    const sidewalkReach = ROAD_HALF_WIDTH + 0.16 + 2.35;
    for (let z = RAIL_BRIDGE.z0; z <= RAIL_BRIDGE.z1; z += 1) {
        for (const x of [RAIL_BRIDGE.x - RAIL_BRIDGE.halfWidth, RAIL_BRIDGE.x, RAIL_BRIDGE.x + RAIL_BRIDGE.halfWidth]) {
            assert.equal(onRoad(x, z), false);
            assert.ok(Math.min(...ROADS.map((road) => distToSegment(x, z, road))) > sidewalkReach);
        }
    }
    for (const x of [RAIL_BRIDGE.x - RAIL_BRIDGE.halfWidth, RAIL_BRIDGE.x, RAIL_BRIDGE.x + RAIL_BRIDGE.halfWidth]) {
        assert.equal(isWater(x, RAIL_BRIDGE.z0), false);
        assert.equal(isWater(x, RAIL_BRIDGE.z1), false);
    }
});

test('körvyn namnger närmaste tomt redan från Centralstationen', () => {
    const fromStation = nearestPlot(6, 72);
    assert.equal(fromStation, null);
    const guide = plotGuide(6, 72, Math.PI / 2);
    assert.ok(guide);
    assert.equal(guide.id, 'citylaget');
    assert.ok(guide.distance > PLOT_REACH);
    assert.ok(guide.distance < PLOT_GUIDE_REACH);
    assert.equal(guide.close, false);
    assert.equal(guide.compass, 'öster');
    assert.equal(guide.steer, 'rakt fram');
    assert.equal(steerHint(0, 10, 0), 'åt höger');
    assert.equal(steerHint(0, -10, 0), 'åt vänster');
    assert.equal(steerHint(Math.PI / 2, 0, 10), 'åt vänster');
    let turning = { ...CAR_START, heading: 0, speed: 8 };
    turning = stepCar(turning, { throttle: 0, steer: 1, brake: false }, 0.05);
    assert.ok(turning.heading > 0);
    const atPlot = plotGuide(CITY_PLOTS.citylaget.x, CITY_PLOTS.citylaget.z, 0);
    assert.equal(atPlot.close, true);
    assert.equal(atPlot.id, 'citylaget');
});

test('bilen kan köras förbi Centralstationen och Kungliga slottet', () => {
    const route = [
        { x: 6, z: 72 },
        { x: -16, z: 72 },
        { x: -16, z: 50 },
        { x: -16, z: 44 },
        { x: 10, z: 44 },
        { x: 10, z: 27 },
        { x: 29, z: 27 }
    ];
    let car = createCar({ x: 6, z: 72, heading: -Math.PI / 2 });
    let index = 0;
    let sawStation = false;
    let sawPalace = false;
    for (let step = 0; step < 2400; step++) {
        const guided = steerAlongRoute(car, route, index);
        index = guided.index;
        car = stepCar(car, guided.input, 0.05);
        if (nearestLandmark(car.x, car.z, 18)?.id === 'centralstationen' || nearestLandmark(car.x, car.z, 14)?.id === 'vasagatan') {
            sawStation = true;
        }
        if (nearestLandmark(car.x, car.z, 18)?.id === 'kungliga-slottet') sawPalace = true;
        if (sawStation && sawPalace && Math.hypot(car.x - 29, car.z - 27) < 4) break;
    }
    assert.equal(sawStation, true);
    assert.equal(sawPalace, true);
});

test('färdiga exploateringshus står vid sidan av tillfartsvägen', () => {
    for (const id of ['solbacken', 'flygstraket', 'hamnlaget']) {
        const site = CITY_PLOTS[id];
        const built = plotBuildingPoint(site);
        assert.equal(onRoad(site.x, site.z), true, id);
        assert.equal(onRoad(built.x, built.z), false, id);
        assert.ok(Math.hypot(built.x - site.x, built.z - site.z) > ROAD_HALF_WIDTH, id);
    }
});
