/**
 * Körmodell för tjänstebilen: fast tidssteg, cykelmodell och kollision.
 * Ren logik utan Three.js. Tillståndet är ett vanligt objekt som kan sparas.
 */

import { cityCollider, contact } from './collision.js';
import { MAP_ID, drivable, groundAt, nearestRoad } from './map.js';

const G = 9.81, DEG = Math.PI / 180, KMH = 1 / 3.6;

export const CAR = {
    mass: 1500,
    hz: 120,
    wheelbase: 2.76,
    track: 1.58,
    halfWidth: 0.92,
    halfLength: 2.3,
    topSpeed: 130 * KMH,
    reverseSpeed: 20 * KMH,
    // 50 km/h till stillastående på 15 m.
    brake: (50 * KMH) ** 2 / 30,
    wetBrake: 0.85,
    engineBrake: 1,
    handbrake: 3.5,
    steerLow: 34 * DEG,
    steerHigh: 8 * DEG,
    grip: 0.85 * G,
    steerRamp: 0.15
};
const STEP = 1 / CAR.hz;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const approach = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Acceleration vid full gas. Ger 0–50 på 4,5 s och 0–100 på 12 s. */
export function driveAccel(v) {
    const v50 = 50 * KMH, v100 = 100 * KMH;
    if (v < v50) return v50 / 4.5;
    if (v < v100) {
        // Linjärt avtagande med samma tid som ett medelvärde på v50 / 7,5.
        const a0 = 2.6, a1 = 1.2627;
        return a0 + ((a1 - a0) * (v - v50)) / v50;
    }
    const t = clamp((v - v100) / (CAR.topSpeed - v100), 0, 1);
    return 1.2627 * (1 - t) + 0.05;
}

/** Största styrutslag vid given fart. */
export function maxSteer(v) {
    const t = clamp((Math.abs(v) - 2) / (100 * KMH - 2), 0, 1);
    return CAR.steerLow + (CAR.steerHigh - CAR.steerLow) * Math.pow(t, 0.7);
}

/** Underlag: körbana, trottoar eller terräng. */
export function surfaceAt(x, z) {
    if (drivable(x, z)) return 'road';
    const hit = nearestRoad(x, z);
    if (hit.distance <= hit.road.halfWidth + hit.road.sidewalk + 0.5) return 'walk';
    return groundAt(x, z) === 'grass' || groundAt(x, z) === 'park' ? 'grass' : 'walk';
}
const DRAG = { road: 0, walk: 0.8, grass: 2.2 };
const LIMIT = { road: 1, walk: 0.8, grass: 0.55 };

/** Delade inställningar som vyn styr: väta, begärd återställning och gatulivets inbromsning. */
export const driveEnv = { wet: 0, reset: false, impacts: 0, impact: 0, assist: null };

export function createVehicle(pose) {
    return { x: pose.x, z: pose.z, heading: pose.heading || 0, speed: 0, map: MAP_ID, slip: 0, steer: 0, wheel: 0, yaw: 0, accel: 0, lat: 0, acc: 0, hold: 0, braking: false, reversing: false };
}

/** Ställer bilen i närmaste körfält, åt det håll den ungefär pekade. */
export function resetToLane(car) {
    const { road, along } = nearestRoad(car.x, car.z);
    const s = clamp(along, Math.min(8, road.len / 2), Math.max(road.len - 8, road.len / 2));
    const dir = Math.sin(car.heading || 0) * road.ux + Math.cos(car.heading || 0) * road.uz >= 0 ? 1 : -1;
    const fx = road.ux * dir, fz = road.uz * dir;
    // Högertrafik: höger om (fx, fz) är (fz, -fx).
    return createVehicle({ x: road.x1 + road.ux * s + fz * road.lane, z: road.z1 + road.uz * s - fx * road.lane, heading: Math.atan2(fx, fz) });
}

function longitudinal(c, throttle, hand, surface, wet) {
    const v = c.speed, brake = CAR.brake * (1 - (1 - CAR.wetBrake) * wet);
    let a = 0;
    c.braking = false;
    if (throttle > 0) {
        c.hold = 0;
        if (v < -0.05) { a = brake * throttle; c.braking = true; }
        else a = driveAccel(Math.max(0, v)) * throttle * LIMIT[surface];
    } else if (throttle < 0) {
        if (v > 0.05) { a = -brake * -throttle; c.braking = true; c.hold = 0.25; }
        else if (c.hold > 0) { c.hold -= STEP; c.braking = true; return 0; }
        else a = v > -CAR.reverseSpeed ? -2.4 * -throttle : 0;
    } else {
        c.hold = 0;
        a = -Math.sign(v) * CAR.engineBrake;
    }
    let resist = DRAG[surface] + (hand ? CAR.handbrake : 0);
    if (surface !== 'road' && Math.abs(v) > 14) resist += 3;
    if (hand) c.braking = true;
    let next = v + a * STEP;
    // Broms och motstånd stannar vid noll.
    if ((c.braking || !throttle) && Math.sign(next) !== Math.sign(v)) next = 0;
    next = approach(next, 0, resist * STEP);
    return clamp(next, -CAR.reverseSpeed, CAR.topSpeed);
}

function collide(c, collider) {
    let vx = Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.slip;
    let vz = Math.cos(c.heading) * c.speed - Math.sin(c.heading) * c.slip;
    let hit = false;
    const boxes = collider.near(c.x, c.z, 3);
    for (let pass = 0; pass < 3 && boxes.length; pass++) {
        let any = false;
        for (const b of boxes) {
            const k = contact(c.x, c.z, c.heading, CAR.halfWidth, CAR.halfLength, b);
            if (!k) continue;
            any = hit = true;
            c.x += k.nx * k.depth;
            c.z += k.nz * k.depth;
            const into = -(vx * k.nx + vz * k.nz);
            if (into > 0) {
                vx += k.nx * into;
                vz += k.nz * into;
                const total = Math.hypot(vx, vz) || 1;
                const glance = into / (Math.hypot(into, total) || 1);
                // Sned träff: bilen vrids längs kanten. Rak träff stoppar.
                const loss = glance > 0.75 ? 0.6 : 1 - 0.25 * glance;
                vx *= loss; vz *= loss;
                if (into > 1.5) { driveEnv.impacts++; driveEnv.impact = into; }
            }
            const move = c.speed >= 0 ? 1 : -1;
            const fx = Math.sin(c.heading) * move, fz = Math.cos(c.heading) * move;
            const facing = -(fx * k.nx + fz * k.nz);
            if (facing > 0 && facing < 0.8) {
                let tx = -k.nz, tz = k.nx;
                if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
                const want = Math.atan2(tx * move, tz * move);
                c.heading += clamp(wrap(want - c.heading), -3 * STEP, 3 * STEP);
            }
        }
        if (!any) break;
    }
    if (hit) {
        const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
        const along = vx * fx + vz * fz;
        c.speed = Math.abs(along) < 0.05 ? 0 : along;
        c.slip = (vx * fz - vz * fx) * 0.9;
    }
}

function tick(c, input, collider, surface, wet) {
    const throttle = clamp(input.throttle || 0, -1, 1), hand = !!input.brake;
    const before = c.speed;
    c.speed = longitudinal(c, throttle, hand, surface, wet);
    c.accel = (c.speed - before) / STEP;
    c.reversing = c.speed < -0.05 || (throttle < 0 && !c.braking);

    c.steer = approach(c.steer, clamp(input.steer || 0, -1, 1), STEP / CAR.steerRamp);
    c.wheel = c.steer * maxSteer(c.speed);

    const v = c.speed, sp = Math.abs(v);
    const grip = CAR.grip * (1 - 0.12 * wet);
    let yaw = (v * Math.tan(c.wheel)) / CAR.wheelbase;
    const loose = hand && sp > 4;
    // Mjukt släpp: över gränsen växer svängen bara lite till.
    const cap = (grip / Math.max(sp, 1)) * (loose ? 1.5 : 1);
    const mag = Math.abs(yaw), knee = cap * 0.8;
    let over = 0;
    if (mag > knee) {
        const soft = knee + cap * 0.2 * Math.tanh((mag - knee) / (cap * 0.2));
        over = mag - soft;
        yaw = Math.sign(yaw) * (loose ? Math.min(mag, cap * 1.2) : soft);
    }
    c.yaw += (yaw - c.yaw) * (1 - Math.exp(-STEP * (loose ? 5 : 14)));
    c.lat = c.yaw * v;

    // Färdriktningen släpar efter när greppet tar slut.
    const keep = loose ? 0.75 : Math.min(0.25, over * 0.6);
    c.slip -= c.yaw * v * STEP * keep;
    c.slip *= Math.exp(-STEP * (loose ? 2.2 : 9));
    if (sp < 0.5) c.slip *= 0.9;

    c.heading = wrap(c.heading + c.yaw * STEP);
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    c.x += (fx * v + fz * c.slip) * STEP;
    c.z += (fz * v - fx * c.slip) * STEP;
    if (collider) collide(c, collider);
}

/** Stegar bilen dt sekunder i fasta steg om 1/120 s. */
export function stepVehicle(car, input = {}, dt = 0, collider = cityCollider()) {
    if (driveEnv.reset) {
        driveEnv.reset = false;
        return resetToLane(car);
    }
    const c = { ...createVehicle(car), ...car, map: MAP_ID };
    // Andra delar av spelet kan nollställa farten direkt.
    if (c.speed === 0) { c.slip = 0; c.yaw = 0; }
    c.acc += clamp(dt || 0, 0, 0.1);
    if (c.acc < STEP - 1e-9) return c;
    const surface = collider ? surfaceAt(c.x, c.z) : 'road';
    while (c.acc >= STEP - 1e-9) {
        tick(c, input, collider, surface, driveEnv.wet);
        c.acc -= STEP;
    }
    return driveEnv.assist ? driveEnv.assist(c, car, input, dt) : c;
}
