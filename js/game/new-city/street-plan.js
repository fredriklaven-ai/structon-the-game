/**
 * Gatunätets ytor som en exakt uppdelning utan glipor och överlapp.
 * Körbana, korsningar, rundade hörn, trottoarer och mark delar samma kanter.
 * Ren logik utan Three.js.
 */

import { edges, mergeCells, rasterize, roadRect } from './grid.js';
import { LAND, NODES, ROADS, SIGNALS, linksAt, mergedRoads, places } from './map.js';

export const LEVEL = { road: 0.04, walk: 0.16, ground: 0, water: -0.75 };
export const CURB = 0.25;

const RANK = { main: 6, local: 5, link: 4, bridge: 3, alley: 2, country: 1, gravel: 0 };
const isUrban = (r) => r.kind === 'main' || r.kind === 'street';
const raised = (r) => r.kind !== 'rural';
/** Hårdgjord mark i staden ligger i höjd med trottoaren. */
const RAISED_GROUND = new Set(['norrmalm', 'gamla-stan', 'sodermalm', 'kungsholmen', 'parken', 'centralplan', 'kajen']);
const groundLevel = (l) => (RAISED_GROUND.has(l.id) ? LEVEL.walk : LEVEL.ground);

const SURFACE = { main: 'asphalt', local: 'asphalt', link: 'asphalt', bridge: 'asphalt', country: 'asphalt', alley: 'cobble', gravel: 'gravel' };
const WALK = { alley: 'cobble', country: 'gravel', gravel: 'gravel' };

function arms(id) {
    const n = NODES[id];
    return linksAt(id).map(({ to, road }) => {
        const o = NODES[to];
        return { road, dx: Math.sign(o.x - n.x), dz: Math.sign(o.z - n.z) };
    });
}

/** Hur långt körbanan och trottoaren fortsätter förbi en nod. */
function extension(road, id, walk) {
    const size = (r) => r.halfWidth + (walk ? r.sidewalk : 0);
    const others = linksAt(id).map((l) => l.road).filter((r) => r !== road);
    if (!others.length) return walk ? 3 + road.sidewalk : 3;
    const turn = others.filter((r) => Math.abs(r.ux * road.ux + r.uz * road.uz) < 0.5);
    return turn.length ? Math.max(...turn.map(size)) : 0;
}

/** Rundade innerhörn i korsningar och svängar. */
function corners() {
    const out = [];
    for (const id of Object.keys(NODES)) {
        const n = NODES[id], list = arms(id);
        for (const a of list) {
            if (!a.dx) continue;
            for (const b of list) {
                if (!b.dz || !raised(a.road) || !raised(b.road)) continue;
                const r = Math.min(4, a.road.sidewalk, b.road.sidewalk);
                // (x, z) är det skarpa hörnet; rutan sträcker sig in i trottoaren.
                const x = n.x + a.dx * b.road.halfWidth, z = n.z + b.dz * a.road.halfWidth;
                const cx = x + a.dx * r, cz = z + b.dz * r;
                out.push({ x, z, cx, cz, r, sx: a.dx, sz: b.dz, x0: Math.min(x, cx), x1: Math.max(x, cx), z0: Math.min(z, cz), z1: Math.max(z, cz), walk: WALK[a.road.cls] || 'pavement' });
            }
        }
    }
    return out;
}

let cached = null;

export function streetPlan() {
    if (cached) return cached;
    const roads = mergedRoads();
    const layers = [];
    for (const l of LAND) layers.push({ ...l, value: { type: 'ground', id: l.id, surface: l.ground, y: groundLevel(l) } });
    const order = [...roads].sort((a, b) => RANK[a.cls] - RANK[b.cls]);
    for (const r of order) {
        layers.push({ ...roadRect(r, r.halfWidth + r.sidewalk, extension(r, r.a, true), extension(r, r.b, true)),
            value: { type: 'walk', surface: WALK[r.cls] || 'pavement', y: raised(r) ? LEVEL.walk : LEVEL.road, road: r } });
    }
    for (const c of corners()) layers.push({ ...c, value: { type: 'corner', corner: c, surface: c.walk, y: LEVEL.walk } });
    for (const r of order) {
        layers.push({ ...roadRect(r, r.halfWidth, extension(r, r.a, false), extension(r, r.b, false)),
            value: { type: 'road', surface: SURFACE[r.cls], y: LEVEL.road, road: r } });
    }
    const land = rasterize(layers.slice(0, LAND.length));
    const grid = rasterize(layers, (prev, next) => {
        if (next.type === 'road' && prev?.type === 'road') {
            const crossing = prev.junction || Math.abs(prev.road.ux * next.road.ux + prev.road.uz * next.road.uz) < 0.5;
            if (crossing) return { type: 'road', surface: next.surface, y: LEVEL.road, road: next.road, junction: true };
        }
        return next;
    });

    const key = (v) => (v.type === 'road' ? (v.junction ? `j:${v.surface}` : `r:${v.road.id}`) : v.type === 'corner' ? `c:${v.corner.x},${v.corner.z}` : `${v.type}:${v.surface}:${v.y}`);
    const cells = mergeCells(grid, key, 200);

    // Kantsten där upphöjd yta möter körbana, och sockel mot lägre mark.
    const curbs = edges(grid, (a, b) => a.type !== 'corner' && a.y > LEVEL.road && b?.type === 'road');
    const steps = edges(grid, (a, b) => b != null && b.type !== 'road' && a.y > b.y);
    // Brodäck och kajkant.
    const shore = edges(land, (a, b) => b == null);
    const deck = edges(grid, (a, b) => b == null && a.type !== 'ground');
    const overWater = mergeCells(rasterize([
        ...layers.filter((l) => l.value.type !== 'ground').map((l) => ({ ...l, value: 1 })),
        ...LAND.slice(0, 7).map((l) => ({ ...l, value: null }))
    ]));

    cached = { roads, grid, land, cells, curbs, steps, shore, deck, overWater, corners: cells.filter((c) => c.value.type === 'corner').map((c) => c.value.corner), spans: clearSpans(roads), crossings: crossings() };
    return cached;
}

/** Höjd på ytan i en punkt. */
export function planHeight(x, z) {
    const v = streetPlan().grid.valueAt(x, z);
    if (!v) return LEVEL.road;
    if (v.type === 'corner') return Math.hypot(x - v.corner.cx, z - v.corner.cz) > v.corner.r ? LEVEL.road : LEVEL.walk;
    return v.y;
}

/** Fria sträckor mellan korsningar, för markeringar. */
function clearSpans(roads) {
    const out = [];
    for (const r of roads) {
        const cuts = [];
        for (const seg of ROADS) {
            if (seg.name !== r.name || seg.cls !== r.cls || seg.ux !== r.ux || seg.uz !== r.uz) continue;
            for (const id of [seg.a, seg.b]) {
                const n = NODES[id], s = (n.x - r.x1) * r.ux + (n.z - r.z1) * r.uz;
                if (s < -0.01 || s > r.len + 0.01) continue;
                const turn = linksAt(id).filter((l) => Math.abs(l.road.ux * r.ux + l.road.uz * r.uz) < 0.5);
                if (turn.length) { const w = Math.max(...turn.map((l) => l.road.halfWidth)) + 4; cuts.push([s - w, s + w]); }
            }
        }
        cuts.sort((a, b) => a[0] - b[0]);
        let at = 0;
        for (const [a, b] of [...cuts, [r.len, r.len]]) {
            if (a - at > 4) out.push({ road: r, a: at, b: a });
            at = Math.max(at, b);
        }
    }
    return out;
}

/** Övergångsställen vid stadens korsningar. Stopplinjer bara vid signalerna. */
function crossings() {
    const out = [];
    for (const id of Object.keys(NODES)) {
        const list = arms(id), n = NODES[id];
        if (list.length < 3) continue;
        const signal = SIGNALS.includes(id);
        const reach = Math.max(...list.map((a) => a.road.halfWidth));
        list.forEach((a, i) => {
            if (!isUrban(a.road) || a.road.cls === 'link') return;
            if (list.length === 3 && i !== 0 && !signal) return;
            const d = reach + 5.5;
            out.push({ x: n.x + a.dx * d, z: n.z + a.dz * d, dx: a.dx, dz: a.dz, half: a.road.halfWidth, signal, node: id });
        });
    }
    return out;
}

/** Angöringsfickor som rutor längs kantstenen. */
export function bays() {
    return places().map((p) => ({ id: p.id, ...p.bay, length: 9, width: 2.2 }));
}
