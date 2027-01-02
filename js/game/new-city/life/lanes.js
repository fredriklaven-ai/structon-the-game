/**
 * Körfältsnät för trafiken, byggt ur kartans vägnät. Varje gata får ett
 * körfält per riktning till höger om mitten, och i korsningarna binder
 * kurvor ihop fälten. Ren logik utan Three.js.
 */

import { NODES, ROADS, SIGNALS, linksAt } from '../map.js';
import { streetPlan } from '../street-plan.js';

const CLOSED = new Set(['alley', 'gravel']);
const RANK = { main: 3, link: 2, bridge: 2, country: 2, local: 1 };

/** Bussens slinga runt City, moturs så att den stannar vid kuren på Centralplan. */
export const BUS_LOOP = [[-40, 165], [-40, 85], [-40, 20], [45, 20], [90, 20], [135, 20], [135, 85], [135, 165], [45, 165]].map(([x, z]) => `n${x}_${z}`);

/** Hållplatser på slingan. (x, z) ligger på gatans mitt; kuren står till höger i färdriktningen. */
export const BUS_STOPS = [
    { id: 'centralplan', name: 'Centralplan', from: 'n-40_165', x: -40, z: 106, built: true },
    { id: 'strandgatan', name: 'Strandgatan', from: 'n-40_20', x: 8, z: 20 },
    { id: 'tvargata-ost', name: 'Tvärgata öst', from: 'n135_85', x: 135, z: 125 },
    { id: 'citygatan', name: 'Citygatan', from: 'n135_165', x: 82, z: 165 }
];

/** Polylinje med ackumulerad längd. */
export function makePath(points) {
    const cum = [0];
    for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    return { points, cum, len: cum[cum.length - 1] };
}

/** Läge och riktning s meter in på en bana. Utanför ändarna förlängs banan rakt. */
export function sample(path, s, out = {}) {
    const { points, cum } = path;
    let i = 1;
    while (i < points.length - 1 && cum[i] < s) i++;
    const a = points[i - 1], b = points[i], l = cum[i] - cum[i - 1] || 1;
    out.fx = (b.x - a.x) / l;
    out.fz = (b.z - a.z) / l;
    out.x = a.x + out.fx * (s - cum[i - 1]);
    out.z = a.z + out.fz * (s - cum[i - 1]);
    return out;
}

function curve(a, fa, b, fb) {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const dot = fa.x * fb.x + fa.z * fb.z;
    if (dot > 0.9) return [{ x: a.x, z: a.z }, { x: b.x, z: b.z }];
    const k = dot < -0.9 ? 9 : d * 0.55;
    const c1 = { x: a.x + fa.x * k, z: a.z + fa.z * k }, c2 = { x: b.x - fb.x * k, z: b.z - fb.z * k };
    const pts = [];
    for (let i = 0; i <= 12; i++) {
        const t = i / 12, u = 1 - t;
        const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
        pts.push({ x: w0 * a.x + w1 * c1.x + w2 * c2.x + w3 * b.x, z: w0 * a.z + w1 * c1.z + w2 * c2.z + w3 * b.z });
    }
    return pts;
}

function near(p, q, r) {
    for (const a of p) for (const b of q) if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 < r * r) return true;
    return false;
}

function dense(path, step = 1.5) {
    const out = [];
    for (let s = 0; s < path.len; s += step) out.push(sample(path, s));
    out.push(sample(path, path.len));
    return out;
}

let cached = null;

export function laneNetwork() {
    if (cached) return cached;
    const roads = ROADS.filter((r) => !CLOSED.has(r.cls));
    const open = (id) => linksAt(id).filter((l) => !CLOSED.has(l.road.cls));
    const crossings = streetPlan().crossings.map((c, i) => ({ ...c, index: i }));
    const nodes = new Map();
    for (const id of Object.keys(NODES)) {
        const list = open(id);
        if (!list.length) continue;
        const all = linksAt(id);
        const reach = Math.max(...all.map((l) => l.road.halfWidth));
        const own = crossings.filter((c) => c.node === id);
        const through = list.length === 2 && Math.abs(list[0].road.ux * list[1].road.ux + list[0].road.uz * list[1].road.uz) > 0.9;
        const setback = own.length ? reach + 5.5 + 3.2 : through ? 1 : list.length === 1 ? 8 : reach + 3;
        nodes.set(id, { id, x: NODES[id].x, z: NODES[id].z, degree: list.length, setback, through, signal: SIGNALS.includes(id), crossings: own, turns: [], holders: new Set(), waiters: new Set() });
    }

    const lanes = [], byKey = new Map();
    for (const r of roads) {
        for (const dir of [1, -1]) {
            const from = dir > 0 ? r.a : r.b, to = dir > 0 ? r.b : r.a;
            const fx = r.ux * dir, fz = r.uz * dir;
            const A = nodes.get(from), B = nodes.get(to);
            const ox = fz * r.lane, oz = -fx * r.lane;
            const path = makePath([
                { x: A.x + fx * A.setback + ox, z: A.z + fz * A.setback + oz },
                { x: B.x - fx * B.setback + ox, z: B.z - fz * B.setback + oz }
            ]);
            const lane = {
                ...path, id: lanes.length, kind: 'lane', road: r, from: A, to: B, fx, fz,
                speed: r.speed / 3.6, rank: RANK[r.cls] || 1, turns: [], into: [], cars: [],
                // Utrymme åt höger för att väja eller stanna vid kanten.
                room: Math.max(0, r.halfWidth - r.lane - 1.1),
                axis: Math.abs(fx) > 0.5 ? 'ew' : 'ns', stop: null, loop: null
            };
            lanes.push(lane);
            byKey.set(`${from}>${to}`, lane);
        }
    }

    const turns = [];
    for (const lane of lanes) {
        const n = lane.to;
        const outs = lanes.filter((o) => o.from === n && (o.road !== lane.road || n.degree === 1));
        for (const o of outs) {
            const a = lane.points[1], b = o.points[0];
            const path = makePath(curve(a, { x: lane.fx, z: lane.fz }, b, { x: o.fx, z: o.fz }));
            const cross = lane.fz * o.fx - lane.fx * o.fz, dot = lane.fx * o.fx + lane.fz * o.fz;
            const dir = dot > 0.9 ? 'straight' : dot < -0.9 ? 'back' : cross > 0 ? 'right' : 'left';
            const speed = dir === 'straight' ? Math.min(lane.speed, o.speed) : dir === 'right' ? 4.5 : dir === 'left' ? 5.5 : 3;
            const samples = dense(path);
            const over = n.crossings.filter((c) => samples.some((p) => {
                const dx = p.x - c.x, dz = p.z - c.z;
                return Math.abs(dx * c.dx + dz * c.dz) < 2.2 && Math.abs(dx * c.dz - dz * c.dx) < c.half;
            }));
            const t = { ...path, id: turns.length, kind: 'turn', from: lane, to: o, node: n, dir, speed, samples, crossings: over, conflicts: new Set(), cars: [] };
            lane.turns.push(t);
            o.into.push(t);
            n.turns.push(t);
            turns.push(t);
        }
    }
    for (const n of nodes.values()) {
        for (const t of n.turns) for (const u of n.turns) {
            if (t === u || t.from === u.from) continue;
            if (t.to === u.to || near(t.samples, u.samples, 2.8)) t.conflicts.add(u);
        }
    }

    const loop = BUS_LOOP.map((id, i) => byKey.get(`${id}>${BUS_LOOP[(i + 1) % BUS_LOOP.length]}`));
    const stops = [];
    loop.forEach((lane, i) => {
        lane.loop = lane.turns.find((t) => t.to === loop[(i + 1) % loop.length]);
        const s = BUS_STOPS.find((b) => b.from === lane.from.id);
        if (!s) return;
        const along = (s.x - lane.points[0].x) * lane.fx + (s.z - lane.points[0].z) * lane.fz;
        const off = lane.road.halfWidth;
        lane.stop = { ...s, lane, s: along, fx: lane.fx, fz: lane.fz, rx: lane.fz, rz: -lane.fx, curb: { x: s.x + lane.fz * off, z: s.z - lane.fx * off } };
        stops.push(lane.stop);
    });

    cached = { lanes, turns, nodes, crossings, loop, stops, lane: (a, b) => byKey.get(`${a}>${b}`) };
    return cached;
}
