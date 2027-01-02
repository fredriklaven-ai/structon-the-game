/**
 * Geometri för ett gatunät, oberoende av karta. Ren logik utan Three.js.
 *
 * Varje gata: { x1, z1, x2, z2, halfWidth, sidewalk, kind }
 * kind: 'street' | 'main' | 'alley' | 'rural' | 'bridge'.
 */

import { runs } from './core.js';

export const STREET_CLASSES = {
    main: { halfWidth: 5.5, sidewalk: 4 },
    street: { halfWidth: 3.5, sidewalk: 3 },
    alley: { halfWidth: 2.75, sidewalk: 1.5 },
    rural: { halfWidth: 3.5, sidewalk: 1.2 },
    bridge: { halfWidth: 3.5, sidewalk: 2 }
};

export function distToSegment(px, pz, r) {
    const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((px - r.x1) * dx + (pz - r.z1) * dz) / len2));
    return Math.hypot(px - (r.x1 + dx * t), pz - (r.z1 + dz * t));
}

/** Avstånd utanför körbanans rektangel (0 inuti). */
export function asphaltDistance(x, z, road) {
    const rx = x - road.x1, rz = z - road.z1;
    const along = rx * road.ux + rz * road.uz;
    const across = Math.abs(rx * road.px + rz * road.pz);
    const da = Math.max(-road.ext0 - along, along - road.len - road.ext1, 0);
    const dc = Math.max(across - road.half, 0);
    return Math.hypot(da, dc);
}

export function roadPoint(road, along, across = 0) {
    return { x: road.x1 + road.ux * along + road.px * across, z: road.z1 + road.uz * along + road.pz * across };
}

export const isUrbanStreet = (road) => road.kind === 'street' || road.kind === 'main' || road.kind === 'alley';
export const hasSidewalk = (road) => road.kind !== 'rural';

export function createNetwork(input) {
    const roads = input.map((r, index) => {
        const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
        const len = Math.hypot(dx, dz) || 1;
        const kind = r.kind || 'street';
        const cls = STREET_CLASSES[kind] || STREET_CLASSES.street;
        const half = r.halfWidth ?? cls.halfWidth;
        const walk = r.sidewalk ?? cls.sidewalk;
        return {
            ...r, index, kind, len, half, walk, outer: half + walk,
            ux: dx / len, uz: dz / len, px: -dz / len, pz: dx / len,
            ext0: half, ext1: half, dead0: false, dead1: false
        };
    });

    // Grannlistor så att frågor bara prövar närliggande gator.
    const box = (r, pad) => ({
        x0: Math.min(r.x1, r.x2) - pad, x1: Math.max(r.x1, r.x2) + pad,
        z0: Math.min(r.z1, r.z2) - pad, z1: Math.max(r.z1, r.z2) + pad
    });
    for (const r of roads) {
        const a = box(r, r.outer + 2);
        r.near = roads.filter((o) => {
            if (o === r) return false;
            const b = box(o, o.outer + 2);
            return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
        });
    }
    for (const r of roads) {
        const end = (x, z) => {
            const others = r.near.filter((o) => distToSegment(x, z, o) < 0.5);
            if (!others.length) return { ext: Math.min(r.half, 3.5), dead: true };
            // Fortsätter gatan rakt fram behövs ingen förlängning.
            const turning = others.filter((o) => Math.abs(o.ux * r.ux + o.uz * r.uz) < 0.99);
            return { ext: turning.length ? Math.max(...turning.map((o) => o.half)) : 0, dead: false };
        };
        const e0 = end(r.x1, r.z1), e1 = end(r.x2, r.z2);
        r.ext0 = e0.ext; r.dead0 = e0.dead;
        r.ext1 = e1.ext; r.dead1 = e1.dead;
    }

    const CELL = 32;
    const grid = new Map();
    const PAD = 24;
    for (const r of roads) {
        const b = box(r, r.outer + PAD);
        for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) {
            for (let k = Math.floor(b.z0 / CELL); k <= Math.floor(b.z1 / CELL); k++) {
                const key = i * 100000 + k;
                if (!grid.has(key)) grid.set(key, []);
                grid.get(key).push(r);
            }
        }
    }
    const EMPTY = [];
    const roadsNear = (x, z) => grid.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL)) || EMPTY;

    /** Avstånd till närmaste körbana. Infinity bortom cirka 24 m. */
    const distance = (x, z, except = null) => {
        let best = Infinity;
        for (const r of roadsNear(x, z)) {
            if (r === except) continue;
            const d = asphaltDistance(x, z, r);
            if (d < best) best = d;
            if (best === 0) break;
        }
        return best;
    };
    const onAsphalt = (x, z, except = null) => roadsNear(x, z).some((r) => r !== except && asphaltDistance(x, z, r) === 0);

    const cache = new Map();
    const memo = (key, fn) => {
        if (!cache.has(key)) cache.set(key, fn());
        return cache.get(key);
    };

    /** Trottoarsträckor längs en sida, avbrutna i korsningar. */
    const sidewalkRuns = (road, side) => memo(`w${road.index}:${side}`, () => {
        const H = road.half;
        const offs = [H + 0.05, H + road.walk / 2, road.outer - 0.05].map((o) => o * side);
        const free = (s) => {
            for (const off of offs) {
                const p = roadPoint(road, s, off);
                if (road.near.some((o) => asphaltDistance(p.x, p.z, o) === 0)) return false;
            }
            // Tidigare gator äger hörnen där två trottoarer möts.
            const p = roadPoint(road, s, offs[1]);
            return !road.near.some((o) => o.index < road.index && asphaltDistance(p.x, p.z, o) < o.walk - 0.05);
        };
        const a = -road.ext0 - (road.ext0 ? road.walk : 0);
        const b = road.len + road.ext1 + (road.ext1 ? road.walk : 0);
        return runs(a, b, 0.25, free, 0.6);
    });

    /** Sträckor där gatan går fritt utan korsande körbana. */
    const clearRuns = (road) => memo(`c${road.index}`, () => runs(0, road.len, 0.5, (s) => {
        for (const off of [-road.half + 0.3, 0, road.half - 0.3]) {
            const p = roadPoint(road, s, off);
            if (road.near.some((o) => asphaltDistance(p.x, p.z, o) < 0.5)) return false;
        }
        return true;
    }, 3));

    const junctions = () => memo('j', () => {
        const found = new Map();
        for (const a of roads) {
            for (const b of a.near) {
                if (b.index <= a.index) continue;
                const denom = a.ux * b.uz - a.uz * b.ux;
                if (Math.abs(denom) < 1e-6) continue;
                const qx = b.x1 - a.x1, qz = b.z1 - a.z1;
                const t = (qx * b.uz - qz * b.ux) / denom;
                const u = (qx * a.uz - qz * a.ux) / denom;
                if (t < -0.01 || t > a.len + 0.01 || u < -0.01 || u > b.len + 0.01) continue;
                const x = a.x1 + a.ux * t, z = a.z1 + a.uz * t;
                const key = `${Math.round(x)},${Math.round(z)}`;
                if (!found.has(key)) found.set(key, { x, z });
            }
        }
        return [...found.values()].map((j) => {
            const arms = [];
            for (const road of roadsNear(j.x, j.z)) {
                if (distToSegment(j.x, j.z, road) > 0.1) continue;
                const s = (j.x - road.x1) * road.ux + (j.z - road.z1) * road.uz;
                if (s > 6) arms.push({ road, s, dir: -1 });
                if (road.len - s > 6) arms.push({ road, s, dir: 1 });
            }
            const reach = Math.max(0, ...arms.map((a) => a.road.half));
            return { ...j, arms, reach };
        });
    });

    /** Övergångsställen strax utanför korsningar. */
    const crossings = () => memo('x', () => {
        const out = [];
        for (const j of junctions()) {
            if (j.arms.length < 3) continue;
            j.arms.forEach((arm, i) => {
                const { road, s, dir } = arm;
                if (road.kind !== 'street' && road.kind !== 'main') return;
                if (j.arms.length === 3 && i !== 0) return;
                const c = s + dir * (j.reach + 1.8);
                if (c < 1 || c > road.len - 1) return;
                const p = roadPoint(road, c);
                if (out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 9)) return;
                const blocked = [-road.half + 0.3, 0, road.half - 0.3].some((o) => [-1.3, 1.3].some((d) => {
                    const q = roadPoint(road, c + d, o);
                    return onAsphalt(q.x, q.z, road);
                }));
                if (!blocked) out.push({ ...p, road, s: c, dir, signal: j.arms.length >= 4 });
            });
        }
        return out;
    });

    return { roads, roadsNear, distance, onAsphalt, sidewalkRuns, clearRuns, junctions, crossings };
}

/**
 * Vilken sida (+1 eller -1 längs road.px/pz) som ligger till höger för trafik
 * i riktning dir. Spelets koordinater har +x öster och +z norr, så höger om
 * (dx, dz) är (dz, -dx).
 */
export function rightSide(road, dir = 1) {
    return (road.uz * road.px - road.ux * road.pz) * dir > 0 ? 1 : -1;
}
