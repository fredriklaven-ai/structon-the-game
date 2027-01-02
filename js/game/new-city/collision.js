/**
 * Hinder i den nya staden och kollision mellan bilens låda och hindren.
 * Ren logik utan Three.js.
 */

import { edges, rasterize, roadRect } from './grid.js';
import { solidVolumes } from './blocks.js';
import { LAND, RAILWAY, ROADS, linksAt, places } from './map.js';

/** Rektanglar för hela gaturummet, med hörnen ifyllda i korsningar. */
export function corridorRects(extra = 0) {
    return ROADS.map((r) => {
        const ext = (id) => {
            const others = linksAt(id).filter((l) => l.road !== r);
            if (!others.length) return r.sidewalk + 3;
            const turn = others.filter((l) => Math.abs(l.road.ux * r.ux + l.road.uz * r.uz) < 0.5);
            return turn.length ? Math.max(...turn.map((l) => l.road.halfWidth + l.road.sidewalk)) : 0;
        };
        return roadRect(r, r.halfWidth + r.sidewalk + extra, ext(r.a), ext(r.b));
    });
}

/** Räcken mot vatten och murar mot spåren, som kanter med normalen utåt. */
export function barriers() {
    const layers = [
        ...LAND.slice(0, 7).map((l) => ({ ...l, value: 'land' })),
        { ...RAILWAY, z0: 0, value: null },
        ...corridorRects().map((r) => ({ ...r, value: 'road' }))
    ];
    const g = rasterize(layers);
    return edges(g, (a, b) => b == null).map((e) => {
        const mx = (e.x1 + e.x2) / 2 + e.nx * 0.5, mz = (e.z1 + e.z2) / 2 + e.nz * 0.5;
        const rail = mx > RAILWAY.x0 && mx < RAILWAY.x1 && mz > 4;
        return { x1: e.x1, z1: e.z1, x2: e.x2, z2: e.z2, nx: e.nx, nz: e.nz, kind: e.value === 'road' ? 'bridge' : rail ? 'wall' : 'shore' };
    });
}

const barrierBox = (e, t = 1) => ({
    x0: Math.min(e.x1, e.x2, e.x1 + e.nx * t), x1: Math.max(e.x1, e.x2, e.x1 + e.nx * t),
    z0: Math.min(e.z1, e.z2, e.z1 + e.nz * t), z1: Math.max(e.z1, e.z2, e.z1 + e.nz * t),
    height: 1, kind: e.kind
});

/** Alla fasta hinder. Tomterna är inhägnade. */
export function obstacles(volumes = solidVolumes()) {
    return [
        ...volumes.map(({ x0, z0, x1, z1, height, kind }) => ({ x0, z0, x1, z1, height, kind: kind || 'building' })),
        ...places('plot').map((p) => ({ ...p.lot, height: 2, kind: 'lot' })),
        ...barriers().map((e) => barrierBox(e))
    ];
}

const CELL = 24;

export function createCollider(boxes) {
    const grid = new Map();
    for (const b of boxes) {
        for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) {
            for (let k = Math.floor(b.z0 / CELL); k <= Math.floor(b.z1 / CELL); k++) {
                const key = i * 4096 + k;
                if (!grid.has(key)) grid.set(key, []);
                grid.get(key).push(b);
            }
        }
    }
    const near = (x, z, r) => {
        const out = new Set();
        for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
            for (let k = Math.floor((z - r) / CELL); k <= Math.floor((z + r) / CELL); k++) {
                for (const b of grid.get(i * 4096 + k) || []) if (b.x0 < x + r && b.x1 > x - r && b.z0 < z + r && b.z1 > z - r) out.add(b);
            }
        }
        return [...out];
    };
    return { boxes, near };
}

/**
 * Minsta förflyttning som skiljer en vriden låda från en axelparallell.
 * Returnerar { nx, nz, depth } där normalen pekar från hindret mot bilen.
 */
export function contact(x, z, heading, hw, hl, b) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, ex = (b.x1 - b.x0) / 2, ez = (b.z1 - b.z0) / 2;
    const fx = Math.sin(heading), fz = Math.cos(heading), rx = fz, rz = -fx;
    const dx = x - cx, dz = z - cz;
    let best = null;
    for (const [ax, az] of [[1, 0], [0, 1], [fx, fz], [rx, rz]]) {
        const rb = ex * Math.abs(ax) + ez * Math.abs(az);
        const rc = hl * Math.abs(fx * ax + fz * az) + hw * Math.abs(rx * ax + rz * az);
        const d = dx * ax + dz * az;
        const depth = rb + rc - Math.abs(d);
        if (depth <= 0) return null;
        // Världsaxlarna föredras vid nästan lika djup, så att bilen glider längs väggen.
        if (!best || depth < best.depth - 0.02) {
            const s = d < 0 ? -1 : 1;
            best = { nx: ax * s, nz: az * s, depth };
        }
    }
    return best;
}

let shared = null;
/** Stadens gemensamma kollisionsvärld. */
export function cityCollider() {
    return (shared ||= createCollider(obstacles()));
}
