/**
 * Följekamera och fjädring för bilen i den nya staden.
 * Ren logik utan Three.js, i spelkoordinater.
 */

import { CAR } from './vehicle.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const CAMERA_MODES = {
    near: { back: 6.2, height: 2.1, lookAhead: 5, lookHeight: 1.5 },
    high: { back: 10, height: 5.5, lookAhead: 7, lookHeight: 1 }
};
export const FOV = { slow: 55, fast: 62, fastSpeed: 28 };
const MARGIN = 0.5;

/** Avstånd längs strålen till en utvidgad låda, eller Infinity. */
function rayBox(x, z, dx, dz, b, m) {
    let t0 = 0, t1 = Infinity;
    for (const [o, d, lo, hi] of [[x, dx, b.x0 - m, b.x1 + m], [z, dz, b.z0 - m, b.z1 + m]]) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return Infinity; continue; }
        let a = (lo - o) / d, c = (hi - o) / d;
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, c);
        if (t0 > t1) return Infinity;
    }
    return t0;
}

/** Hur långt bakåt kameran kan stå innan en vägg tar emot. */
export function freeDistance(collider, x, z, dx, dz, wanted, height) {
    let free = wanted;
    for (const b of collider.near(x, z, wanted + MARGIN)) {
        if ((b.height ?? 10) < height - 0.5) continue;
        free = Math.min(free, rayBox(x, z, dx, dz, b, MARGIN));
    }
    return free;
}

export class ChaseCamera {
    constructor(collider) {
        this.collider = collider;
        this.mode = 'near';
        this.s = null;
    }

    toggle() {
        this.mode = this.mode === 'near' ? 'high' : 'near';
        return this.mode;
    }

    reset() { this.s = null; }

    update(car, dt, ground = 0) {
        const M = CAMERA_MODES[this.mode];
        const speed = car.speed || 0, heading = car.heading || 0;
        let s = this.s;
        const jump = !s || Math.hypot(car.x - s.x, car.z - s.z) > 15;
        if (jump) s = this.s = { heading, back: M.back, height: M.height, ahead: M.lookAhead, look: M.lookHeight, lead: 0, fast: 0 };
        s.x = car.x; s.z = car.z;
        const k = jump ? 1 : ease(4, dt);
        s.height += (M.height - s.height) * k;
        s.ahead += (M.lookAhead - s.ahead) * k;
        s.look += (M.lookHeight - s.look) * k;

        // Se en bit in i kurvan.
        const lead = clamp((car.yaw || 0) * 0.35 + (car.steer || 0) * 0.08, -0.3, 0.3) * clamp(speed / 6, 0, 1);
        s.lead += (lead - s.lead) * ease(3, dt);
        s.heading = wrap(s.heading + wrap(heading - s.heading) * ease(6, dt));

        const bx = -Math.sin(s.heading), bz = -Math.cos(s.heading);
        const free = this.collider ? freeDistance(this.collider, car.x, car.z, bx, bz, M.back, s.height) : M.back;
        s.back = jump || free < s.back ? free : s.back + (free - s.back) * ease(2.5, dt);
        // När kameran trycks in höjs den så att bilen syns.
        const lift = clamp(1 - s.back / M.back, 0, 1) * 1.6;

        s.fast += (clamp(Math.abs(speed) / FOV.fastSpeed, 0, 1) - s.fast) * ease(2, dt);
        const look = s.heading + s.lead;
        return {
            x: car.x + bx * s.back, y: ground + s.height + lift, z: car.z + bz * s.back,
            tx: car.x + Math.sin(look) * s.ahead, ty: ground + s.look, tz: car.z + Math.cos(look) * s.ahead,
            fov: FOV.slow + (FOV.fast - FOV.slow) * s.fast
        };
    }
}

export const MAX_TILT = 4 * DEG;
export const WHEEL_RADIUS = 0.34;
/** Hjulens lägen i bilens system: [höger, fram]. */
export const WHEELS = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([r, f]) => ({ right: (r * CAR.track) / 2, front: (f * CAR.wheelbase) / 2 }));

function spring(st, key, target, dt, freq = 9, damp = 0.55) {
    const v = `${key}V`;
    const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n;
    for (let i = 0; i < n; i++) {
        st[v] += ((target - st[key]) * freq * freq - 2 * damp * freq * st[v]) * h;
        st[key] += st[v] * h;
    }
}

/**
 * Karossens rörelse. pitch > 0 lyfter nosen, roll > 0 lutar åt vänster
 * (utåt i en högersväng). heave är höjden över vägbanan.
 */
export class Suspension {
    constructor(heightAt = () => 0) {
        this.heightAt = heightAt;
        this.reset();
    }

    reset() {
        this.st = { pitch: 0, pitchV: 0, roll: 0, rollV: 0, heave: 0, heaveV: 0, groundPitch: 0, groundRoll: 0 };
        this.spin = 0;
        this.last = null;
        this.wheels = WHEELS.map(() => 0);
    }

    bump(strength) { this.st.pitchV -= Math.min(0.6, strength * 0.06); }

    update(car, dt) {
        const h = car.heading || 0;
        const fx = Math.sin(h), fz = Math.cos(h);
        const jump = !this.last || Math.hypot(car.x - this.last.x, car.z - this.last.z) > 15;
        if (jump) this.reset();
        const S = this.st;
        if (!jump) this.spin += ((car.x - this.last.x) * fx + (car.z - this.last.z) * fz) / WHEEL_RADIUS;
        this.last = { x: car.x, z: car.z };

        const hs = WHEELS.map((w) => this.heightAt(car.x + fx * w.front + fz * w.right, car.z + fz * w.front - fx * w.right));
        const avg = (hs[0] + hs[1] + hs[2] + hs[3]) / 4;
        const gp = Math.atan2((hs[0] + hs[1] - hs[2] - hs[3]) / 2, CAR.wheelbase);
        const gr = Math.atan2((hs[1] + hs[3] - hs[0] - hs[2]) / 2, CAR.track);
        if (jump) Object.assign(S, { heave: avg, groundPitch: gp, groundRoll: gr });
        else {
            spring(S, 'heave', avg, dt, 14, 0.6);
            S.groundPitch += (gp - S.groundPitch) * ease(12, dt);
            S.groundRoll += (gr - S.groundRoll) * ease(12, dt);
            spring(S, 'pitch', clamp((car.accel || 0) * 0.5 * DEG, -MAX_TILT, MAX_TILT), dt);
            spring(S, 'roll', clamp((car.lat || 0) * 0.45 * DEG, -MAX_TILT, MAX_TILT), dt);
        }
        this.wheels = hs.map((v) => v - avg);
        return {
            y: S.heave,
            pitch: clamp(S.pitch, -MAX_TILT, MAX_TILT),
            roll: clamp(S.roll, -MAX_TILT, MAX_TILT),
            groundPitch: S.groundPitch, groundRoll: S.groundRoll,
            spin: this.spin, steer: car.wheel || 0, wheels: this.wheels
        };
    }
}
