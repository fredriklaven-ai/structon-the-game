import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    CAR_START,
    CITY_PLOTS,
    cityGroundHeight,
    createCar,
    isWater,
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
