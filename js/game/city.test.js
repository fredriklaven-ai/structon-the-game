import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    CITY_PLOTS,
    cityGroundHeight,
    createCar,
    nearestPlot,
    onRoad,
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
    assert.equal(onRoad(-40, 0), true);
    assert.equal(onRoad(-60, 20), false);
    let car = createCar();
    for (let i = 0; i < 40; i++) {
        car = stepCar(car, { throttle: 1, steer: 0, brake: false }, 0.05);
    }
    assert.ok(car.x > -40);
    assert.equal(onRoad(car.x, car.z), true);
});

test('bilen kan köras från en stadstomt till ett exploateringsområde', () => {
    let car = createCar({ x: -40, z: 0, heading: 0 });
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

test('yttervägarna ligger över terrängen', () => {
    assert.equal(cityGroundHeight(190, 0), 0);
    assert.equal(cityGroundHeight(150, -140), 0);
    assert.equal(cityGroundHeight(150, -120), 0);
    assert.ok(cityGroundHeight(150, 120) > 0.2);
    assert.ok(cityGroundHeight(190, 40) >= 0);
});
