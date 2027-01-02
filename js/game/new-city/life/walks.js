/**
 * Gångnät längs trottoarerna, över övergångsställena och genom parken och
 * Centralplan. Byggs ur samma vägnät som trafiken. Ren logik utan Three.js.
 */

import { NODES, ROADS, linksAt } from '../map.js';
import { streetPlan } from '../street-plan.js';
import { laneNetwork, makePath } from './lanes.js';

/** Var på trottoaren man går, räknat från kantstenen. Träd och möbler står närmare gatan. */
export const walkLine = (r) => (r.sidewalk >= 4 ? 2.9 : r.sidewalk * 0.62);

const walkable = (r) => (r.cls === 'main' || r.cls === 'local') && r.z1 < 260 && r.z2 < 260;

/** Hur livligt det är på en plats. Tätast vid stationen. */
export function liveliness(x, z) {
    if (z < -200) return 0.5;
    if (z < 0 || x > 300) return 0.3;
    const d = Math.hypot(x + 55, z - 122);
    return 1 + 3 * Math.exp(-d / 60);
}

let cached = null;

export function walkNetwork() {
    if (cached) return cached;
    const nodes = [], edges = [], crossings = laneNetwork().crossings;
    const node = (x, z) => { const n = { id: nodes.length, x, z, edges: [] }; nodes.push(n); return n; };
    const edge = (a, b, via = [], extra = {}) => {
        const e = { ...makePath([{ x: a.x, z: a.z }, ...via, { x: b.x, z: b.z }]), id: edges.length, a, b, kind: 'walk', ...extra };
        const m = e.points[0], q = e.points[e.points.length - 1];
        e.mx = (m.x + q.x) / 2; e.mz = (m.z + q.z) / 2;
        e.weight = liveliness(e.mx, e.mz) * (extra.boost || 1);
        edges.push(e); a.edges.push(e); b.edges.push(e);
        return e;
    };

    const ends = new Map();
    for (const id of Object.keys(NODES)) {
        const all = linksAt(id), n = NODES[id];
        if (!all.some((l) => walkable(l.road))) continue;
        const reach = Math.max(...all.map((l) => l.road.halfWidth));
        const D = reach + 5.5;
        const arms = all.map(({ to, road }) => {
            const dx = Math.sign(NODES[to].x - n.x), dz = Math.sign(NODES[to].z - n.z);
            const w = road.halfWidth + walkLine(road);
            // Höger om riktningen ut från noden.
            const at = (side) => node(n.x + dx * D + dz * w * side, n.z + dz * D - dx * w * side);
            const arm = { road, dx, dz, w, angle: Math.atan2(dx, dz), right: at(1), left: at(-1) };
            ends.set(`${id}:${road.id}`, arm);
            return arm;
        }).sort((p, q) => p.angle - q.angle);
        arms.forEach((a, i) => {
            const c = crossings.find((k) => k.node === id && k.dx === a.dx && k.dz === a.dz);
            if (c) edge(a.left, a.right, [], { kind: 'cross', crossing: c });
            if (arms.length < 2) return;
            const b = arms[(i + 1) % arms.length];
            const dot = a.dx * b.dx + a.dz * b.dz;
            const via = [];
            if (Math.abs(dot) < 0.5) {
                // Runt hörnet där de båda gånglinjerna möts.
                const p = { x: n.x + a.dz * a.w, z: n.z - a.dx * a.w };
                const q = { x: n.x - b.dz * b.w, z: n.z + b.dx * b.w };
                via.push(a.dx ? { x: q.x, z: p.z } : { x: p.x, z: q.z });
            }
            edge(a.right, b.left, via, { kind: 'corner' });
        });
    }
    for (const r of ROADS) {
        if (!walkable(r)) continue;
        const A = ends.get(`${r.a}:${r.id}`), B = ends.get(`${r.b}:${r.id}`);
        edge(A.right, B.left, [], { road: r, side: 1 });
        edge(A.left, B.right, [], { road: r, side: -1 });
    }

    /** Delar en rak gångkant vid närmaste punkt och returnerar skarven. */
    const split = (x, z) => {
        let best = null;
        for (const e of edges) {
            if (!e.road) continue;
            const [p, q] = e.points, t = Math.max(0.05, Math.min(0.95, ((x - p.x) * (q.x - p.x) + (z - p.z) * (q.z - p.z)) / (e.len * e.len)));
            const px = p.x + (q.x - p.x) * t, pz = p.z + (q.z - p.z) * t, d = Math.hypot(px - x, pz - z);
            if (!best || d < best.d) best = { e, x: px, z: pz, d };
        }
        const { e } = best, m = node(best.x, best.z), old = e.b;
        old.edges.splice(old.edges.indexOf(e), 1);
        Object.assign(e, makePath([e.points[0], { x: m.x, z: m.z }]), { b: m });
        e.mx = (e.a.x + m.x) / 2; e.mz = (e.a.z + m.z) / 2;
        m.edges.push(e);
        edge(m, old, [], { road: e.road, side: e.side });
        return m;
    };

    // Centralplan mellan trottoaren och stationens entré.
    const door = node(-67, 122), plaza = node(-57, 122), north = node(-57, 150), south = node(-57, 94);
    edge(door, plaza, [], { boost: 4 });
    edge(plaza, split(-48, 122), [], { boost: 4 });
    edge(plaza, north, [], { boost: 2 });
    edge(plaza, south, [], { boost: 2 });
    edge(north, split(-57, 157), [], { boost: 1.5 });
    edge(south, split(-48, 94), [], { boost: 1.5 });

    // Parkens gångar runt dammen.
    const ring = [[90, 61], [97, 54], [90, 47], [83, 54]].map(([x, z]) => node(x, z));
    ring.forEach((r, i) => {
        const o = ring[(i + 1) % 4], a = (i + 0.5) * Math.PI / 2;
        edge(r, o, [{ x: 90 + Math.sin(a) * 7, z: 54 + Math.cos(a) * 7 }], { boost: 1.5 });
    });
    [[90, 79], [127, 54], [90, 28], [50, 54]].forEach(([x, z], i) => edge(ring[i], split(x, z), [], { boost: 1.5 }));

    // Platser där folk står och väntar.
    const spots = [];
    for (const s of laneNetwork().stops) {
        const off = s.built ? 6.5 : 0.8;
        for (let i = 0; i < 4; i++) {
            const u = (i - 1.5) * 1.3;
            const o = off + (i % 2) * (s.built ? 0.5 : 0.9);
            spots.push({ x: s.curb.x + s.rx * o + s.fx * u, z: s.curb.z + s.rz * o + s.fz * u, heading: Math.atan2(-s.rx, -s.rz) + (i - 1.5) * 0.3, stop: s.id, weight: s.built ? 6 : 2 });
        }
    }
    for (const [x, z, h] of [[-62, 116, 1.6], [-61.2, 117, -1.6], [-55, 131, 1.4], [-58, 108, 2.2], [-66, 128, 1.2], [-54, 126, 0.4]]) spots.push({ x, z, heading: h, stop: 'station', weight: 3 });

    const grid = streetPlan().grid;
    cached = { nodes, edges, spots: spots.filter((s) => grid.valueAt(s.x, s.z)?.type !== 'road') };
    return cached;
}
