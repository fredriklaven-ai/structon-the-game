/**
 * Gemensamma mått, palett och hjälpare för stadens rendering.
 * Ren logik utan Three.js och utan beroende av någon särskild karta.
 * 1 enhet = 1 meter. +x är öster och +z är norr.
 */

export const SCALE = {
    groundFloor: 4.2,
    floor: 3.2,
    windowWidth: 1.2,
    windowHeight: 1.8,
    sill: 0.85,
    roadY: 0.04,
    walkY: 0.16,
    groundY: 0,
    waterY: -0.75,
    chunk: 100
};

export const PALETTE = {
    ochre: '#C2A06A',
    oxide: '#9A5B48',
    lime: '#CFC6B4',
    sage: '#8E9484',
    granite: '#77736E',
    roof: '#3A3D40',
    copper: '#6F9484',
    falu: '#7A3328',
    wetAsphalt: '#2E3033',
    autumn: '#B98A2E',
    windowLight: '#F2C98A',
    water: '#4A5A5E',
    siteSign: '#D9A21B'
};

export function makeRng(seed) {
    let s = (Math.imul(Math.floor(seed) | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const pick = (rng, list) => list[Math.floor(rng() * list.length)];

export function overlaps(a, b, gap = 0) {
    return a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.z0 < b.z1 + gap && a.z1 > b.z0 - gap;
}

export function insideRect(r, x, z, pad = 0) {
    return x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
}

export function chunkKey(x, z, size = SCALE.chunk) {
    return `${Math.floor(x / size)},${Math.floor(z / size)}`;
}

/** Delar upp ett intervall i sträckor där test(s) är sant. */
export function runs(from, to, step, test, minLength = 0.5) {
    const out = [];
    const n = Math.max(1, Math.ceil((to - from) / step));
    const ds = (to - from) / n;
    let start = null;
    for (let i = 0; i < n; i++) {
        const ok = test(from + (i + 0.5) * ds);
        if (ok && start === null) start = from + i * ds;
        if (!ok && start !== null) {
            out.push([start, from + i * ds]);
            start = null;
        }
    }
    if (start !== null) out.push([start, to]);
    return out.filter(([a, b]) => b - a >= minLength);
}

/** Hur långt bakom bilen kameran kan stå utan att hamna i ett hinder. */
export function cameraClearance(blockers, x, z, heading, wanted, height) {
    const bx = -Math.sin(heading);
    const bz = -Math.cos(heading);
    const near = blockers.filter((b) => height < b.height + 2 && insideRect(b, x, z, wanted + 1));
    if (!near.length) return wanted;
    for (let d = 1.5; d <= wanted; d += 0.3) {
        const px = x + bx * d;
        const pz = z + bz * d;
        if (near.some((b) => insideRect(b, px, pz, 0.6))) return Math.max(2.2, d - 0.5);
    }
    return wanted;
}
