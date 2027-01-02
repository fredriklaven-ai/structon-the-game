/**
 * Gator, korsningar, broar och kaj för den nya staden i sammanslagen geometri.
 */

import * as THREE from 'three';
import { ChunkedBuilder, UV01, frame } from '../city-render/batch.js';
import { makeRng } from '../city-render/core.js';
import { GROUND_TYPES, buildContactShadows, buildWater } from '../city-render/streets.js';
import { barriers } from './collision.js';
import { BOUNDS, RAILWAY, groundAt } from './map.js';
import { CURB, LEVEL, bays, planHeight, streetPlan } from './street-plan.js';

const WHITE = '#e4e3dc', CURB_COLOR = '#9c9892', WALK_COLOR = '#a8a49c', IRON = '#2f3834', STONE = '#77736e';
const MARK = LEVEL.road + 0.015;
const CHUNK = 350;

const roadFrame = (r) => frame(r.x1, r.z1, r.ux, r.uz, -r.uz, r.ux);
/** System längs en kant, med w inåt från kanten. */
const edgeFrame = (e) => {
    const len = Math.hypot(e.x2 - e.x1, e.z2 - e.z1);
    const f = frame(e.x1, e.z1, (e.x2 - e.x1) / len, (e.z2 - e.z1) / len, -e.nx, -e.nz);
    f.len = len;
    return f;
};

/** Delar en lång sträcka så att bitarna hamnar i rätt ruta. */
function along(chunks, f, a, b, fn, max = 60) {
    const n = Math.max(1, Math.ceil((b - a) / max));
    for (let i = 0; i < n; i++) {
        const s0 = a + ((b - a) * i) / n, s1 = a + ((b - a) * (i + 1)) / n;
        const [x, , z] = f((s0 + s1) / 2, 0, 0);
        fn(chunks.at(x, z), s0, s1);
    }
}

/** Lodrät vägg längs en kant, vänd utåt. */
function wall(pen, f, s0, s1, y0, y1, color, low = color) {
    const a = f(s0, y0, 0), b = f(s1, y0, 0), c = f(s1, y1, 0), d = f(s0, y1, 0);
    if (f.flip) pen.quad(a, b, c, d, color, null, [low, low, color, color]);
    else pen.quad(b, a, d, c, color, null, [low, low, color, color]);
}

function upTri(pen, a, b, c, color) {
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    if (ny >= 0) pen.tri(a, b, c, color); else pen.tri(a, c, b, color);
}

function upQuad(pen, a, b, c, d, color) {
    const ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
    if (ny >= 0) pen.quad(a, b, c, d, color); else pen.quad(a, d, c, b, color);
}

function surfacePen(set, v) {
    if (v.type === 'ground') {
        const t = GROUND_TYPES[v.surface] || GROUND_TYPES.pavement;
        return [set.get(t.surface), t.tint];
    }
    if (v.type === 'road') return [set.get(v.surface), v.surface === 'cobble' ? '#85807a' : v.surface === 'gravel' ? '#c8bba8' : '#ffffff'];
    return [set.get(v.surface), v.surface === 'gravel' ? '#b0a898' : v.surface === 'cobble' ? '#9a958e' : WALK_COLOR];
}

function corner(set, c) {
    const N = 6;
    const P = (i, r, y) => {
        const a = (i / N) * Math.PI / 2;
        // Exakta ändpunkter så att bågen möter de raka kanterna.
        const u = i === N ? 0 : Math.cos(a), v = i === 0 ? 0 : Math.sin(a);
        return [c.cx - c.sx * u * r, y, c.cz - c.sz * v * r];
    };
    const road = set.get('asphalt'), curb = set.get('granite'), walk = set.get(c.walk);
    const tint = c.walk === 'cobble' ? '#9a958e' : WALK_COLOR;
    for (let i = 0; i < N; i++) {
        upTri(road, [c.x, LEVEL.road, c.z], P(i, c.r, LEVEL.road), P(i + 1, c.r, LEVEL.road), '#e6e6e6');
        upQuad(curb, P(i, c.r, LEVEL.walk), P(i + 1, c.r, LEVEL.walk), P(i + 1, c.r - CURB, LEVEL.walk), P(i, c.r - CURB, LEVEL.walk), CURB_COLOR);
        upTri(walk, [c.cx, LEVEL.walk, c.cz], P(i, c.r - CURB, LEVEL.walk), P(i + 1, c.r - CURB, LEVEL.walk), tint);
        const a = P(i, c.r, LEVEL.road), b = P(i + 1, c.r, LEVEL.road), t = P(i + 1, c.r, LEVEL.walk), s = P(i, c.r, LEVEL.walk);
        // Normalen ska peka bort från bågens mitt.
        const nx = (b[2] - a[2]) * -1, nz = b[0] - a[0];
        if (nx * (a[0] - c.cx) + nz * (a[2] - c.cz) > 0) curb.quad(a, b, t, s, CURB_COLOR);
        else curb.quad(b, a, s, t, CURB_COLOR);
    }
}

function surfaces(chunks, plan) {
    for (const c of plan.cells) {
        const v = c.value, set = chunks.at((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2);
        if (v.type === 'corner') { corner(set, v.corner); continue; }
        const [pen, tint] = surfacePen(set, v);
        if (v.type === 'road' && !v.junction && v.surface === 'asphalt') {
            const r = v.road, f = roadFrame(r);
            const s = [c.x0, c.x1].flatMap((x) => [c.z0, c.z1].map((z) => (x - r.x1) * r.ux + (z - r.z1) * r.uz));
            pen.road(f, Math.min(...s), Math.max(...s), r.halfWidth, v.y, tint, r.kind === 'main' || r.kind === 'street' ? 2 : 1);
        } else pen.floor(c.x0, c.z0, c.x1, c.z1, v.y, tint);
    }
    for (const e of plan.curbs) {
        const f = edgeFrame(e);
        along(chunks, f, 0, f.len, (set, a, b) => {
            wall(set.get('granite'), f, a, b, LEVEL.road, e.value.y, CURB_COLOR);
            set.get('granite').strip(f, a, b, 0, CURB, e.value.y + 0.008, CURB_COLOR);
        });
    }
    for (const e of plan.steps) {
        const f = edgeFrame(e);
        along(chunks, f, 0, f.len, (set, a, b) => wall(set.get('granite'), f, a, b, -0.05, e.value.y, '#85817b'));
    }
}

function markings(chunks, plan) {
    const rng = makeRng(909);
    const line = (set, f, a, b, w, width = 0.12) => set.get('marking').strip(f, a, b, w - width / 2, w + width / 2, MARK, WHITE);
    for (const { road: r, a, b } of plan.spans) {
        if (r.cls === 'alley' || r.cls === 'gravel') continue;
        const f = roadFrame(r), urban = r.cls === 'main' || r.cls === 'local';
        const s0 = a + (urban ? 4 : 1), s1 = b - (urban ? 4 : 1);
        if (s1 - s0 < 3) continue;
        along(chunks, f, s0, s1, (set, p, q) => {
            const gap = urban ? 6 : 12;
            for (let s = s0 + Math.ceil((p - s0) / gap) * gap; s < q && s + 3 <= s1; s += gap) line(set, f, s, s + 3, 0);
            for (const side of [-1, 1]) {
                if (r.cls === 'main') {
                    // Angöringsfält längs huvudgatan.
                    for (let s = s0 + Math.ceil((p - s0) / 2) * 2; s < q && s + 1 <= s1; s += 2) line(set, f, s, s + 1, side * 3.5);
                } else if (!urban) line(set, f, p, q, side * (r.halfWidth - 0.3));
            }
            if (!urban) return;
            for (let s = p + 5 + rng() * 8; s < q - 1; s += 22 + rng() * 10) {
                const w = (rng() < 0.5 ? -1 : 1) * (r.halfWidth - 0.3);
                set.get('grate').strip(f, s, s + 0.7, w - 0.2, w + 0.2, MARK, '#ffffff', UV01);
                const m = (rng() - 0.5) * 4;
                if (s + 8 < q) set.get('manhole').strip(f, s + 7, s + 7.76, m - 0.38, m + 0.38, MARK, '#ffffff', UV01);
            }
        });
    }
    for (const c of plan.crossings) {
        // w pekar åt höger för den som kör ut från korsningen.
        const f = frame(c.x, c.z, c.dx, c.dz, c.dz, -c.dx), set = chunks.at(c.x, c.z);
        const n = Math.floor(c.half * 2 - 0.5);
        for (let i = 0; i < n; i++) set.get('marking').strip(f, -1.5, 1.5, i - n / 2 + 0.25, i - n / 2 + 0.75, MARK, WHITE);
        if (c.signal) set.get('marking').strip(f, 2.6, 3.0, -c.half + 0.3, -0.2, MARK, WHITE);
    }
    for (const bay of bays()) {
        const fx = Math.round(Math.sin(bay.heading)), fz = Math.round(Math.cos(bay.heading));
        const f = frame(bay.x, bay.z, fx, fz, fz, -fx), set = chunks.at(bay.x, bay.z);
        const L = bay.length / 2, W = bay.width / 2, y = MARK + 0.004;
        const pen = set.get('marking'), col = '#e0b040';
        pen.strip(f, -L, L, -W, -W + 0.12, y, col);
        pen.strip(f, -L, L, W - 0.12, W, y, col);
        pen.strip(f, -L, -L + 0.12, -W, W, y, col);
        pen.strip(f, L - 0.12, L, -W, W, y, col);
    }
}

function railing(set, f, a, b, y, w, h = 1.05) {
    const m = set.get('metal');
    m.obox(f, a, y + h - 0.06, w - 0.04, b, y + h, w + 0.04, IRON);
    set.get('railing').railing(f(a, y, w), f(b, y, w), 0.1, h - 0.05, IRON);
    const n = Math.max(1, Math.round((b - a) / 3));
    for (let i = 0; i <= n; i++) {
        const s = a + ((b - a) * i) / n;
        m.obox(f, s - 0.05, y, w - 0.05, s + 0.05, y + h, w + 0.05, IRON, { bottom: false });
    }
}

function quays(chunks, plan) {
    const bottom = LEVEL.water - 1.2;
    for (const e of plan.shore) {
        const f = edgeFrame(e), type = GROUND_TYPES[e.value.surface];
        const [mx, , mz] = f(f.len / 2, 0, 0.1);
        const top = Math.max(e.value.y, planHeight(mx, mz));
        along(chunks, f, 0, f.len, (set, a, b) => {
            if (type.quay) {
                wall(set.get('stone'), f, a, b, bottom, top, STONE, '#2a2927');
                set.get('granite').obox(f, a, top - 0.25, -0.08, b, top + 0.06, 0.7, '#8f8b85', { bottom: true });
            } else {
                wall(set.get('gravel'), f, a, b, bottom, top, '#8a8278');
                upQuad(set.get('gravel'), f(a, top, 0), f(b, top, 0), f(b, bottom, -4), f(a, bottom, -4), '#8a8278');
            }
        });
    }
    // Pollare och stegar längs kajerna i City och hamnen.
    for (const [x0, x1, z] of [[-104, 326, 4], [334, 496, 66]]) {
        for (let x = x0; x <= x1; x += 12) {
            if (Math.abs(x - 90) < 10) continue;
            const y = planHeight(x, z + 0.4), set = chunks.at(x, z);
            set.get('metal').cylinder(x, y, z + 0.4, 0.16, 0.13, 0.45, '#26292b', 8);
            set.get('metal').cylinder(x, y + 0.45, z + 0.4, 0.2, 0.18, 0.08, '#26292b', 8);
            if ((x - x0) % 60 === 6 || (x - x0) % 60 === 0) {
                for (const d of [5.8, 6.3]) set.get('metal').box(x + d, LEVEL.water - 0.5, z - 0.12, x + d + 0.04, y + 0.5, z - 0.08, '#8a8d8f');
                for (let k = LEVEL.water; k < y; k += 0.3) set.get('metal').box(x + 5.8, k, z - 0.12, x + 6.3, k + 0.03, z - 0.09, '#8a8d8f');
            }
        }
    }
}

function bridges(chunks, plan) {
    for (const d of plan.overWater) {
        const set = chunks.at((d.x0 + d.x1) / 2, (d.z0 + d.z1) / 2);
        set.get('concrete').box(d.x0, -0.9, d.z0, d.x1, LEVEL.road - 0.01, d.z1, '#8d8982', { top: false, bottom: true });
        const alongX = d.x1 - d.x0 > d.z1 - d.z0, len = alongX ? d.x1 - d.x0 : d.z1 - d.z0;
        const n = Math.max(1, Math.round(len / 22));
        for (let i = 1; i < n; i++) {
            const t = (alongX ? d.x0 : d.z0) + (len * i) / n;
            if (alongX) set.get('stone').box(t - 0.9, LEVEL.water - 1, d.z0 + 1, t + 0.9, -0.9, d.z1 - 1, STONE, { top: false });
            else set.get('stone').box(d.x0 + 1, LEVEL.water - 1, t - 0.9, d.x1 - 1, -0.9, t + 0.9, STONE, { top: false });
        }
    }
    // Spårbron: stålbågar över spårområdet.
    const x0 = RAILWAY.x0 - 2, x1 = RAILWAY.x1 + 2, set = chunks.at((x0 + x1) / 2, 165), steel = set.get('metal');
    for (const z of [165 - 6.2, 165 + 6.2]) {
        const N = 16, H = (i) => 1 + 9 * Math.sin((i / N) * Math.PI), X = (i) => x0 + ((x1 - x0) * i) / N;
        for (let i = 0; i < N; i++) {
            const beam = (ya, yb, t) => {
                const g = new THREE.BoxGeometry(Math.hypot(X(i + 1) - X(i), yb - ya) + 0.1, t, t);
                const m = new THREE.Matrix4().makeRotationZ(Math.atan2(yb - ya, X(i + 1) - X(i))).setPosition((X(i) + X(i + 1)) / 2, (ya + yb) / 2, z);
                steel.geometry(g, m, '#4d5a57');
                g.dispose();
            };
            beam(H(i), H(i + 1), 0.6);
            if (i) steel.box(X(i) - 0.06, 0, z - 0.06, X(i) + 0.06, H(i), z + 0.06, '#4d5a57');
            if (z < 165 && i > 3 && i < N - 3 && i % 2 === 0) steel.box(X(i) - 0.15, H(i) - 0.15, z, X(i) + 0.15, H(i) + 0.15, 165 + 6.2, '#4d5a57', { bottom: true });
        }
        steel.box(x0, -0.3, z - 0.3, x1, 1.1, z + 0.3, '#4d5a57');
    }
}

function fences(chunks) {
    for (const e of barriers()) {
        const f = edgeFrame(e);
        const [mx, , mz] = f(f.len / 2, 0, 0.5);
        const y = planHeight(mx, mz);
        along(chunks, f, 0, f.len, (set, a, b) => {
            if (e.kind === 'wall') {
                set.get('concrete').obox(f, a, -0.1, -0.4, b, 1.2, 0, '#8a867f', { bottom: false });
                set.get('fence').railing(f(a, 1.2, -0.2), f(b, 1.2, -0.2), 0, 1.2, '#4a4f4c');
            } else if (e.kind === 'bridge') {
                set.get('concrete').obox(f, a, -0.1, 0, b, y + 0.25, 0.3, '#948f87', { bottom: false });
                railing(set, f, a, b, y + 0.2, 0.15, 0.9);
            } else if (groundAt(mx, mz) === 'grass') {
                for (let s = a + 1; s < b; s += 4) set.get('wood').obox(f, s - 0.07, y - 0.1, 0.3, s + 0.07, y + 0.9, 0.44, '#6b5a48', { bottom: false });
                set.get('wood').obox(f, a, y + 0.7, 0.33, b, y + 0.82, 0.41, '#6b5a48');
            } else railing(set, f, a, b, y, 1.0);
        });
    }
}

function railway(chunks) {
    for (const x of RAILWAY.tracks) for (const [z0, z1] of [[RAILWAY.z0, 158.5], [171.5, RAILWAY.z1]]) {
        const f = frame(x, z0, 0, 1, 1, 0);
        along(chunks, f, 0, z1 - z0, (set, a, b) => {
            set.get('gravel').obox(f, a, -0.3, -1.8, b, 0.12, 1.8, '#8a847c', { bottom: false });
            for (const w of [-0.72, 0.72]) set.get('metal').obox(f, a, 0.12, w - 0.04, b, 0.28, w + 0.04, '#6a625c', { bottom: false });
            for (let s = a; s < b; s += 1.2) set.get('matte').strip(f, s, s + 0.25, -1.3, 1.3, 0.13, '#4a4540');
        }, 40);
    }
    // Järnvägsbro över vattnet.
    const set = chunks.at(-141, -100);
    set.get('concrete').box(RAILWAY.x0 + 6, -1, -212, RAILWAY.x1 - 6, -0.3, 4, '#7d7972', { bottom: true });
    for (let z = -190; z < 0; z += 30) set.get('stone').box(RAILWAY.x0 + 8, LEVEL.water - 1, z, RAILWAY.x1 - 8, -1, z + 2, STONE, { top: false });
}

/** Bygger hela gatunätet. Rutorna är stora så att ritanropen hålls nere. */
export function buildCityStreets(library, map) {
    const plan = streetPlan();
    const group = new THREE.Group();
    group.name = 'streets';
    const chunks = new ChunkedBuilder(CHUNK);
    surfaces(chunks, plan);
    markings(chunks, plan);
    quays(chunks, plan);
    bridges(chunks, plan);
    fences(chunks);
    railway(chunks);
    chunks.build(library.city, group, { castShadow: false, name: 'streets' });
    const feet = [...(map.buildings || []), ...(map.feet || [])];
    if (feet.length) group.add(buildContactShadows(feet));
    group.add(buildWater(library, BOUNDS));
    return group;
}
