/**
 * Spelarens möte med gatulivet: mjuk automatisk inbromsning före gående
 * och kontakt med andra fordon. Kopplas in i körmodellen via driveEnv.assist.
 * Ren logik utan Three.js.
 */

import { CAR, driveEnv } from '../vehicle.js';

export const ASSIST = { soft: 3.2, hard: 9, margin: 1.6, side: 0.45 };

/** Minsta förflyttning som skiljer två vridna lådor. Normalen pekar från b mot a. */
export function overlap(a, b) {
    const dx = a.x - b.x, dz = a.z - b.z;
    const reach = a.halfLength + b.halfLength + 1;
    if (dx * dx + dz * dz > reach * reach) return null;
    let best = null;
    const ext = (o, ax, az) => o.halfLength * Math.abs(o.fx * ax + o.fz * az) + o.halfWidth * Math.abs(o.fz * ax - o.fx * az);
    for (const [ax, az] of [[b.fx, b.fz], [b.fz, -b.fx], [a.fx, a.fz], [a.fz, -a.fx]]) {
        const d = dx * ax + dz * az;
        const depth = ext(a, ax, az) + ext(b, ax, az) - Math.abs(d);
        if (depth <= 0) return null;
        if (!best || depth < best.depth) { const s = d < 0 ? -1 : 1; best = { nx: ax * s, nz: az * s, depth }; }
    }
    return best;
}

const body = (c, shrink = 0) => ({ x: c.x, z: c.z, fx: Math.sin(c.heading), fz: Math.cos(c.heading), halfLength: CAR.halfLength - shrink, halfWidth: CAR.halfWidth - shrink });

/**
 * Fri sträcka framför stötfångaren till närmaste gående i bilens bana.
 * dir är 1 framåt och -1 bakåt. Banan följer rattens utslag.
 */
export function clearance(c, people, dir = 1, range = 60) {
    const k = Math.tan(c.wheel || 0) / CAR.wheelbase;
    let best = Infinity;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    for (const p of people) {
        const dx = p.x - c.x, dz = p.z - c.z;
        if (dx * dx + dz * dz > (range + 4) ** 2) continue;
        const along = (dx * fx + dz * fz) * dir;
        if (along < CAR.halfLength - 0.6) continue;
        const side = dx * fz - dz * fx;
        // Sidoförskjutning längs en cirkelbåge med krökningen k.
        const s = Math.min(along, 25);
        const bend = 0.5 * k * s * s;
        const look = (p.v || 0) * 0.6;
        const drift = ((p.fx || 0) * fz - (p.fz || 0) * fx) * look;
        const lim = CAR.halfWidth + ASSIST.side;
        const hit = Math.abs(side - bend) < lim || Math.abs(side + drift - bend) < lim || (Math.abs(k) > 0.02 && along < 8 && Math.abs(side) < lim);
        if (hit) best = Math.min(best, along - CAR.halfLength - 0.3);
    }
    return best;
}

/** Högsta fart som ger ett mjukt stopp före hindret. */
export const safeSpeed = (gap) => Math.sqrt(2 * ASSIST.soft * Math.max(0, gap - ASSIST.margin));

/**
 * Returnerar en funktion som justerar bilens nya läge efter varje steg.
 * world: { people: [], cars: [] } läses vid varje anrop.
 */
export function createAssist(world) {
    return (c, prev, input, dt) => {
        dt = Math.min(Math.max(dt || 0, 0), 0.1);
        c.assist = false;
        if (dt <= 0) return c;
        const people = world.people || [];
        const throttle = input.throttle || 0;
        const dir = c.speed < -0.01 || (Math.abs(c.speed) <= 0.01 && throttle < 0) ? -1 : 1;
        const v = Math.abs(c.speed);
        if (people.length && (v > 0 || throttle * dir > 0)) {
            const gap = clearance(c, people, dir, Math.max(15, (v * v) / (2 * ASSIST.soft) + 10));
            if (gap < Infinity) {
                const cap = safeSpeed(gap);
                if (v > cap) {
                    const was = Math.min(v, Math.max(0, (prev.speed || 0) * dir));
                    const need = (was * was) / (2 * Math.max(0.3, gap - ASSIST.margin * 0.6));
                    const decel = Math.min(ASSIST.hard, Math.max(ASSIST.soft * 1.1, need));
                    let next = Math.max(cap, was - decel * dt);
                    if (cap < 0.6 && was < 0.3) next = 0;
                    // Sista spärren: bilen når aldrig fram.
                    const room = Math.max(0, gap - 0.5);
                    if (next * dt > room || room <= 0.05) next = 0;
                    c.speed = next * dir;
                    c.accel = ((next - Math.abs(prev.speed || 0)) / dt) * dir;
                    c.braking = true;
                    c.assist = true;
                    if (next === 0) { c.x = prev.x; c.z = prev.z; c.slip = 0; c.yaw = 0; if (dir < 0) c.hold = 0.25; }
                }
            }
        }
        // Ingen hamnar inuti bilen, inte heller från sidan.
        if (people.length) {
            const now = body(c), was = body({ x: prev.x, z: prev.z, heading: prev.heading || 0 });
            for (const p of people) {
                const o = { x: p.x, z: p.z, fx: 0, fz: 1, halfLength: 0.25, halfWidth: 0.25 };
                const hit = overlap(now, o);
                if (!hit) continue;
                const old = overlap(was, o);
                if (old && hit.depth <= old.depth) continue;
                Object.assign(c, { x: prev.x, z: prev.z, heading: prev.heading || 0, speed: 0, slip: 0, yaw: 0, braking: true, assist: true });
                break;
            }
        }
        for (const o of world.cars || []) {
            if (o.ghost) continue;
            const hit = overlap(body(c, 0.08), o);
            if (!hit) continue;
            // Har spelaren tryckt mot ett stillastående fordon en stund släpps kontakten.
            if (throttle && (o.v || 0) < 1) {
                o.pressed = (o.pressed || 0) + dt;
                if (o.pressed > 4) { o.ghost = true; o.pressed = 0; continue; }
            }
            c.x += hit.nx * hit.depth;
            c.z += hit.nz * hit.depth;
            const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
            const into = -(fx * hit.nx + fz * hit.nz) * c.speed;
            const theirs = (o.fx * hit.nx + o.fz * hit.nz) * (o.v || 0);
            const closing = into + theirs;
            if (closing > 0) {
                const share = Math.abs(fx * hit.nx + fz * hit.nz);
                const keep = Math.max(0, Math.abs(c.speed) - closing * share);
                if (closing > 2.5) { driveEnv.impacts++; driveEnv.impact = closing; }
                c.speed = Math.sign(c.speed) * keep;
                c.slip = 0;
            }
        }
        return c;
    };
}
