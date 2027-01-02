import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../three-hooks.js';
import { QUALITY_LEVELS } from '../../city-render/quality.js';
import { laneNetwork } from './lanes.js';
import { Pedestrians } from './pedestrians.js';
import { Traffic, VEHICLES } from './traffic.js';

const { personModel, vehicleModels } = await import('./models.js');
const { Crowd, Fleet, SignalLights } = await import('./render.js');
const tris = (g) => g.index.count / 3;

test('fordonsmodellerna stämmer med måtten i simuleringen', () => {
    const models = vehicleModels();
    for (const [type, spec] of Object.entries(VEHICLES)) {
        const g = models[type], b = g.boundingBox;
        assert.ok(g.attributes.position.array.every(Number.isFinite), type);
        assert.ok(Math.abs(b.max.z - spec.halfLength) < 0.2 && Math.abs(-b.min.z - spec.halfLength) < 0.2, type);
        assert.ok(Math.abs(b.max.x - spec.halfWidth) < 0.3, type);
        assert.ok(tris(g) < 1200, `${type}: ${tris(g)}`);
    }
});

test('full trafik och folkmassa ryms i en bråkdel av budgeten', () => {
    const car = tris(vehicleModels().estate), person = tris(personModel());
    for (const q of Object.values(QUALITY_LEVELS)) {
        const total = (car * q.vehicles + person * q.pedestrians) * (q.shadowMapSize ? 2 : 1);
        assert.ok(total < q.budget.triangles * 0.2, `${q.id}: ${total}`);
    }
});

test('ritningen följer simuleringen', () => {
    const T = new Traffic({ max: 20 }), P = new Pedestrians({ max: 40, traffic: T });
    const at = { x: 60, z: 165, heading: 0, speed: 0 };
    T.update(0.1, at); P.update(0.1, at);
    const fleet = new Fleet(32), crowd = new Crowd(70), lights = new SignalLights(laneNetwork());
    fleet.draw(T.cars, 0, null, 0);
    crowd.draw(P.people, null, 0);
    assert.equal(Object.values(fleet.meshes).reduce((n, m) => n + m.count, 0), T.cars.length);
    assert.equal(crowd.mesh.count, P.people.length);
    assert.equal(lights.lamps.length, 8 * 3);
    lights.draw(T);
    const before = lights.key;
    T.time += 21;
    lights.draw(T);
    assert.notEqual(lights.key, before);
});
