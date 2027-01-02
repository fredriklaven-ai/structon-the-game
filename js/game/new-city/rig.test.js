import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityCollider, createCollider } from './collision.js';
import { START, createDriver, findPath, inside, measureRoute, places } from './map.js';
import { planHeight as surfaceHeight } from './street-plan.js';
import { CAMERA_MODES, ChaseCamera, MAX_TILT, Suspension } from './rig.js';
import { createVehicle, stepVehicle } from './vehicle.js';

const DT = 1 / 30;
const dist = (c, car) => Math.hypot(c.x - car.x, c.z - car.z);

test('kameran står 6,2 m bakom och 2,1 m över bilen', () => {
    const cam = new ChaseCamera(cityCollider());
    const car = createVehicle(START);
    const c = cam.update(car, DT);
    assert.ok(Math.abs(c.x - (START.x + 6.2)) < 1e-6 && Math.abs(c.z - START.z) < 1e-6);
    assert.equal(c.y, 2.1);
    assert.equal(c.fov, 55);
    let f = c;
    for (let i = 0; i < 150; i++) f = cam.update({ ...car, speed: 35 }, DT);
    assert.ok(Math.abs(f.fov - 62) < 0.05);
    assert.equal(cam.toggle(), 'high');
    for (let i = 0; i < 150; i++) f = cam.update(car, DT);
    assert.ok(Math.abs(f.y - CAMERA_MODES.high.height) < 0.01);
    assert.equal(cam.toggle(), 'near');
});

test('kameran följer mjukt och ser in i kurvan', () => {
    const cam = new ChaseCamera(null);
    cam.update({ x: 0, z: 0, heading: 0, speed: 10 }, DT);
    const c = cam.update({ x: 0, z: 0, heading: 0.5, speed: 10 }, DT);
    assert.ok(c.x < 0 && c.x > -6.2 * Math.sin(0.5) * 0.5);
    const look = new ChaseCamera(null);
    let l;
    for (let i = 0; i < 60; i++) l = look.update({ x: 0, z: 0, heading: 0, speed: 10, yaw: 0.6, steer: 1 }, DT);
    assert.ok(l.tx > 0.5);
});

test('kameran flyttas närmare vid en vägg', () => {
    const cam = new ChaseCamera(createCollider([{ x0: -10, x1: 10, z0: -20, z1: -4, height: 15 }]));
    const car = { x: 0, z: 0, heading: 0 };
    assert.ok(Math.abs(dist(cam.update(car, DT), car) - 3.5) < 1e-6);
});

function assertOutside(c, col) {
    for (const b of col.near(c.x, c.z, 1)) {
        if (b.height < c.y - 0.5) continue;
        assert.ok(!inside(b, c.x, c.z, 0.3), `kameran i en vägg vid ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
    }
}

test('kameran håller sig utanför väggar längs hela mätsträckan', () => {
    const col = cityCollider();
    const routes = [[START, measureRoute().points], ...places('plot').map((p) => [START, findPath(START, p.bay).points])];
    for (const [from, points] of routes) {
        const cams = [new ChaseCamera(col), new ChaseCamera(col)];
        cams[1].toggle();
        let car = createVehicle(from);
        const d = createDriver(points, 14);
        for (let i = 0; i < 8000 && !d.done; i++) {
            car = stepVehicle(car, d.input(car), DT, col);
            for (const cam of cams) assertOutside(cam.update(car, DT), col);
        }
        assert.ok(d.done);
    }
    // Även tätt intill fasaderna, åt alla håll.
    for (const b of col.boxes.filter((q) => q.height > 5)) {
        if (col.near(b.x0 - 1.2, (b.z0 + b.z1) / 2, 1.2).some((q) => q !== b)) continue;
        for (let a = 0; a < 6.28; a += 0.7) assertOutside(new ChaseCamera(col).update({ x: b.x0 - 1.2, z: (b.z0 + b.z1) / 2, heading: a }, DT), col);
    }
});

test('karossen niger och kränger högst 4° och hjulen snurrar', () => {
    const s = new Suspension();
    let p, car = createVehicle({ x: 0, z: 0, heading: 0 });
    const go = (input, n, each) => { for (let i = 0; i < n; i++) { car = stepVehicle(car, input, DT, null); p = s.update(car, DT); each?.(p); } };
    go({ throttle: 1 }, 150);
    assert.ok(p.pitch > 0 && p.spin > 10);
    let low = 0;
    go({ throttle: -1 }, 30, (q) => { low = Math.min(low, q.pitch); });
    assert.ok(low < -0.02);
    go({ throttle: 1, steer: 1 }, 90);
    assert.ok(p.roll > 0.01 && p.steer > 0);
    for (let i = 0; i < 60; i++) {
        p = s.update({ ...car, accel: -30, lat: 30 }, DT);
        assert.ok(Math.abs(p.pitch) <= MAX_TILT && Math.abs(p.roll) <= MAX_TILT);
    }
});

test('fjädringen tar upp kantstenen', () => {
    assert.equal(surfaceHeight(0, 165), 0.04);
    assert.equal(surfaceHeight(0, 173), 0.16);
    const s = new Suspension(surfaceHeight);
    s.update({ x: 0, z: 168, heading: 0 }, DT);
    let p = s.update({ x: 0, z: 173, heading: 0 }, DT);
    assert.ok(p.y > 0.04 && p.y < 0.16);
    for (let i = 0; i < 60; i++) p = s.update({ x: 0, z: 173, heading: 0 }, DT);
    assert.ok(Math.abs(p.y - 0.16) < 0.005);
});
