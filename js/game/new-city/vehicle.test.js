import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barriers, cityCollider, contact, createCollider } from './collision.js';
import { PLACES, START, createDriver, findPath, measureRoute, nearestRoad, places } from './map.js';
import { CAR, createVehicle, driveEnv, maxSteer, resetToLane, stepVehicle, surfaceAt } from './vehicle.js';

const kmh = (v) => v / 3.6;
const DT = 1 / 60;
const car = (o = {}) => ({ ...createVehicle({ x: 0, z: 0, heading: 0 }), ...o });
const run = (c, input, seconds, collider = null, each) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
        c = stepVehicle(c, input, DT, collider);
        if (each?.(c, (i + 1) * DT)) break;
    }
    return c;
};

test('acceleration: 0–50 på 4,5 s, 0–100 på 12 s, toppfart 130', () => {
    let t50 = 0, t100 = 0;
    const c = run(car(), { throttle: 1 }, 90, null, (s, t) => {
        if (!t50 && s.speed >= kmh(50)) t50 = t;
        if (!t100 && s.speed >= kmh(100)) t100 = t;
    });
    assert.ok(Math.abs(t50 - 4.5) < 0.1, `${t50}`);
    assert.ok(Math.abs(t100 - 12) < 0.2, `${t100}`);
    assert.ok(Math.abs(c.speed * 3.6 - 130) < 0.5);
});

test('bromssträcka 50–0 är cirka 15 m och längre i väta', () => {
    const stop = () => run(car({ speed: kmh(50) }), { throttle: -1 }, 5, null, (s) => s.speed === 0).z;
    assert.ok(Math.abs(stop() - 15) < 0.5, `${stop()}`);
    driveEnv.wet = 1;
    const wet = stop();
    driveEnv.wet = 0;
    assert.ok(wet > 16 && wet < 20);
});

test('motorbroms 1 m/s², S bromsar först och backar sedan högst 20 km/h', () => {
    assert.ok(Math.abs(run(car({ speed: 10 }), {}, 2).speed - 8) < 0.05);
    let c = run(car({ speed: 5 }), { throttle: -1 }, 3, null, (s) => s.speed === 0);
    assert.equal(c.speed, 0);
    c = run(c, { throttle: -1 }, 0.1);
    assert.equal(c.speed, 0);
    assert.ok(c.braking);
    c = run(c, { throttle: -1 }, 10);
    assert.ok(Math.abs(c.speed * 3.6 + 20) < 0.1);
    assert.ok(c.reversing);
});

test('fast tidssteg ger samma resultat oavsett bildfrekvens', () => {
    const go = (dt) => { let c = car(); for (let i = 0; i < Math.round(3 / dt); i++) c = stepVehicle(c, { throttle: 1, steer: 0.5 }, dt, null); return c; };
    const a = go(1 / 30), b = go(1 / 120);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.01);
});

test('vändcirkeln är 11 m och styrutslaget minskar med farten', () => {
    assert.ok(Math.abs((maxSteer(1) * 180) / Math.PI - 34) < 0.01);
    assert.ok(Math.abs((maxSteer(kmh(100)) * 180) / Math.PI - 8) < 0.01);
    let c = run(car({ speed: 2 }), { steer: 1 }, 0.5);
    // Yttre främre hörnets bana, alltså vändcirkeln mellan väggar.
    let x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < 1500; i++) {
        const s = (c = stepVehicle({ ...c, speed: 2 }, { steer: 1 }, DT, null));
        const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
        const x = s.x + fx * CAR.halfLength - fz * CAR.halfWidth;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    }
    assert.ok(Math.abs(x1 - x0 - 11) < 0.6, `${x1 - x0}`);
});

test('styrningen rampas in på 0,15 s och greppet tar slut vid 0,85 g', () => {
    assert.ok(Math.abs(run(car(), { steer: 1 }, 0.075).steer - 0.5) < 0.07);
    assert.equal(run(car(), { steer: 1 }, 0.2).steer, 1);
    let peak = 0;
    run(car({ speed: kmh(90) }), { steer: 1, throttle: 0.5 }, 3, null, (s) => { peak = Math.max(peak, Math.abs(s.lat)); });
    assert.ok(peak > 7.5 && peak <= 0.85 * 9.81 + 0.05, `${peak}`);
});

test('handbromsen löser bakvagnen', () => {
    const a = run(car({ speed: 15 }), { steer: 1 }, 0.8);
    const b = run(car({ speed: 15 }), { steer: 1, brake: true }, 0.8);
    assert.ok(Math.abs(b.slip) > Math.abs(a.slip) + 1);
    assert.ok(b.heading > a.heading);
});

test('sned träff glider längs väggen, rak träff stoppar', () => {
    const wall = createCollider([{ x0: 3, x1: 10, z0: -50, z1: 200 }]);
    const c = run(car({ speed: 12, heading: 0.35 }), { throttle: 1 }, 4, wall, (s) => {
        assert.ok(!contact(s.x, s.z, s.heading, CAR.halfWidth - 0.05, CAR.halfLength - 0.05, wall.boxes[0]));
    });
    assert.ok(c.z > 40, `${c.z}`);
    assert.ok(c.speed > 8);
    assert.ok(Math.abs(c.heading) < 0.05);
    const n = driveEnv.impacts;
    const d = run(car({ speed: 12, heading: Math.PI / 2, x: -5 }), {}, 3, wall);
    assert.ok(d.x <= 3 - CAR.halfLength + 0.01);
    assert.ok(Math.abs(d.speed) < 0.5);
    assert.ok(driveEnv.impacts > n);
});

test('bilen i toppfart går inte igenom ett räcke', () => {
    const rail = createCollider([{ x0: -20, x1: 20, z0: 10, z1: 11 }]);
    assert.ok(run(car({ speed: CAR.topSpeed }), { throttle: 1 }, 2, rail).z < 10);
});

test('trottoarer ger motstånd och vatten och spår är spärrade', () => {
    assert.equal(surfaceAt(100, 165), 'road');
    assert.equal(surfaceAt(100, 173), 'walk');
    assert.equal(surfaceAt(90, 50), 'grass');
    const col = cityCollider();
    const road = run(car({ x: 60, z: 165, heading: Math.PI / 2, speed: 8 }), {}, 2, col);
    const walk = run(car({ x: 60, z: 173, heading: Math.PI / 2, speed: 8 }), {}, 2, col);
    assert.ok(walk.speed < road.speed - 1);
    assert.ok(barriers().some((b) => b.kind === 'bridge') && barriers().some((b) => b.kind === 'wall'));
    // Mot vattnet, mot spåren och ut från bron.
    assert.ok(run(car({ x: 0, z: 20, heading: Math.PI }), { throttle: 1 }, 8, col).z > 4);
    assert.ok(run(car({ x: -60, z: 60, heading: -Math.PI / 2 }), { throttle: 1 }, 10, col).x > -112);
    assert.ok(run(car({ x: 90, z: -20, heading: Math.PI / 2 }), { throttle: 1 }, 5, col).x < 96);
});

test('R ställer bilen i närmaste körfält', () => {
    driveEnv.reset = true;
    const c = stepVehicle(car({ x: 80, z: 173, heading: -1.2, speed: 3 }), {}, DT);
    assert.equal(c.speed, 0);
    assert.ok(Math.abs(c.z - 166.75) < 1e-6);
    assert.ok(Math.abs(c.heading + Math.PI / 2) < 1e-6);
    assert.ok(Math.abs(resetToLane({ x: -38, z: 120, heading: 0.2 }).x + 38.25) < 1e-6);
});

test('alla angöringar går att köra till med kollision', () => {
    const col = cityCollider();
    for (const p of [START, ...places().map((q) => q.bay)]) {
        for (const b of col.near(p.x, p.z, 3)) assert.equal(contact(p.x, p.z, p.heading, CAR.halfWidth, CAR.halfLength, b), null);
    }
    const drive = (from, points, goal) => {
        let c = createVehicle(from);
        const d = createDriver(points, 14);
        for (let i = 0; i < 20000 && !d.done; i++) c = stepVehicle(c, d.input(c), 1 / 30, col);
        assert.ok(Math.hypot(c.x - goal.x, c.z - goal.z) < 10, `stannade vid ${c.x}, ${c.z} på ${nearestRoad(c.x, c.z).road.name}`);
    };
    drive(START, measureRoute().points, PLACES.citylaget.bay);
    // Även mellan ytterområdena, där bilen måste vända.
    const order = ['solbacken', 'gamla-stan', 'karrtomten', 'flygstraket', 'hamnlaget'];
    for (let i = 1; i < order.length; i++) {
        const a = PLACES[order[i - 1]].bay, b = PLACES[order[i]].bay;
        drive(a, findPath(a, b).points, b);
    }
});
