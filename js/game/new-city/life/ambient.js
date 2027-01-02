/**
 * Rörelser i bakgrunden: tågets och pendelbåtens tidtabeller.
 * Ren logik utan Three.js.
 */

import { RAILWAY } from '../map.js';

const ease = (t) => t * t * (3 - 2 * t);

/** Fram och tillbaka mellan a och b med uppehåll i båda ändar. */
export function shuttle(t, { a, b, travel, dwellA, dwellB, offset = 0 }) {
    const cycle = travel * 2 + dwellA + dwellB;
    let u = (((t + offset) % cycle) + cycle) % cycle;
    const leg = (from, to, k) => ({ s: from + (to - from) * ease(k), dir: Math.sign(to - from), moving: 6 * k * (1 - k) / 1.5 });
    if (u < travel) return leg(a, b, u / travel);
    u -= travel;
    if (u < dwellB) return { s: b, dir: Math.sign(b - a), moving: 0 };
    u -= dwellB;
    if (u < travel) return leg(b, a, u / travel);
    return { s: a, dir: Math.sign(a - b), moving: 0 };
}

export const TRAIN = { x: RAILWAY.tracks[3], cars: 4, carLength: 22, a: -470, b: 104, travel: 50, dwellA: 10, dwellB: 25, offset: 25, portal: -375 };
/** Tågets mitt längs spåret. Det kommer ur en tunnel i söder, rullar in över bron och vänder vid perrongen. */
export function trainAt(t) {
    const r = shuttle(t, TRAIN);
    return { x: TRAIN.x, z: r.s, dir: r.dir, moving: r.moving };
}

export const BOAT = { z: -12, a: 620, b: 200, travel: 70, dwellA: 10, dwellB: 20, offset: 35 };
/** Pendelbåten mellan hamnen och kajen i City. Den vänder i en vid båge. */
export function boatAt(t) {
    const r = shuttle(t, BOAT);
    const cycle = BOAT.travel * 2 + BOAT.dwellA + BOAT.dwellB;
    const u = (((t + BOAT.offset) % cycle) + cycle) % cycle;
    // Utgående tur går en bit längre söderut.
    const back = u > BOAT.travel + BOAT.dwellB / 2 && u < cycle - BOAT.dwellA / 2;
    const k = (r.s - BOAT.b) / (BOAT.a - BOAT.b);
    const swing = Math.sin(Math.PI * Math.min(1, k));
    const out = back ? 14 * Math.min(1, swing * 3) : 0;
    let heading = back ? Math.PI / 2 : -Math.PI / 2;
    // Vänd under uppehållet.
    const turn = (v, d, from) => from + Math.PI * ease(Math.min(1, Math.max(0, v / d)));
    if (u >= BOAT.travel && u < BOAT.travel + BOAT.dwellB) heading = turn(u - BOAT.travel, BOAT.dwellB, -Math.PI / 2);
    else if (u >= cycle - BOAT.dwellA) heading = turn(u - (cycle - BOAT.dwellA), BOAT.dwellA, Math.PI / 2);
    return { x: r.s, z: BOAT.z - out, heading, moving: r.moving };
}

/** Platser där måsar kretsar. */
export const FLOCKS = [{ x: 420, z: 70, n: 9, r: 45 }, { x: 150, z: -5, n: 5, r: 40 }, { x: 60, z: -180, n: 4, r: 40 }, { x: -240, z: 120, n: 4, r: 40 }];
