/**
 * Lätta modeller för trafik och gående. Varje modell är en enda geometri
 * där aPart talar om för materialet vilken del hörnet hör till.
 * Fronten pekar mot +z och +x är höger i spelkoordinater.
 */

import * as THREE from 'three';
import { rgb } from '../../city-render/batch.js';

export const PART = { paint: 0, fixed: 1, glass: 2, head: 3, tail: 4, left: 5, right: 6, glow: 7, metal: 8, cabin: 9 };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export class Geo {
    constructor() { this.pos = []; this.nor = []; this.col = []; this.part = []; this.idx = []; this.p = [0, 0, 0, 0]; this.c = [1, 1, 1]; }
    get count() { return this.pos.length / 3; }
    use(part, color = '#ffffff', a = 0, b = 0, c = 0) { this.p = [part, a, b, c]; this.c = rgb(color); return this; }
    v(p, n, k = 1) {
        this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]);
        this.col.push(this.c[0] * k, this.c[1] * k, this.c[2] * k); this.part.push(...this.p);
        return this.count - 1;
    }
    /** Platt yta. Vänds så att den pekar bort från punkten `from`. */
    face(pts, from = [0, 0.8, 0], k = 1) {
        let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
        if (pts.length === 4) n = norm(cross(sub(pts[2], pts[0]), sub(pts[3], pts[1])));
        const out = sub(pts[0], from);
        if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) { pts = [...pts].reverse(); n = n.map((q) => -q); }
        const b = this.count;
        for (const p of pts) this.v(p, n, k);
        for (let i = 1; i < pts.length - 1; i++) this.idx.push(b, b + i, b + i + 1);
        return this;
    }
    box(cx, cy, cz, w, h, d, { bottom = false } = {}) {
        const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2, o = [cx, cy, cz];
        this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], o);
        this.face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], o);
        this.face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], o);
        this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], o);
        this.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], o);
        if (bottom) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], o);
        return this;
    }
    /**
     * Mjukt skuggad kropp genom en följd av ringar. Varje ring är en lista
     * punkter. shade(i, j) kan byta del per ruta; då delas hörnen.
     */
    loft(rings, { closed = true, caps = true, pick = null, shade = null } = {}) {
        const m = rings[0].length, n = rings.length;
        const mid = rings.map((r) => r.reduce((a, p) => [a[0] + p[0] / m, a[1] + p[1] / m, a[2] + p[2] / m], [0, 0, 0]));
        const at = (i, j) => rings[Math.max(0, Math.min(n - 1, i))][closed ? (j + m) % m : Math.max(0, Math.min(m - 1, j))];
        const N = rings.map((r, i) => r.map((p, j) => {
            let q = norm(cross(sub(at(i, j + 1), at(i, j - 1)), sub(at(i + 1, j), at(i - 1, j))));
            const o = sub(p, mid[i]);
            if (q[0] * o[0] + q[1] * o[1] + q[2] * o[2] < 0) q = q.map((c) => -c);
            return q;
        }));
        const keep = [this.p, this.c];
        const J = closed ? m : m - 1;
        for (let i = 0; i < n - 1; i++) for (let j = 0; j < J; j++) {
            const j1 = (j + 1) % m;
            [this.p, this.c] = keep;
            if (pick && pick(i, j) === false) continue;
            const q = [[i, j], [i, j1], [i + 1, j1], [i + 1, j]];
            const P = q.map(([a, b]) => rings[a][b]);
            const fn = cross(sub(P[2], P[0]), sub(P[3], P[1]));
            const nn = N[i][j];
            const flip = fn[0] * nn[0] + fn[1] * nn[1] + fn[2] * nn[2] < 0;
            const b = this.count;
            for (const [a, c] of q) this.v(rings[a][c], N[a][c], shade ? shade(rings[a][c]) : 1);
            if (flip) this.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
            else this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
        [this.p, this.c] = keep;
        if (caps) {
            if (pick) pick(-1, 0);
            this.face(rings[0], mid[1]);
            [this.p, this.c] = keep;
            if (pick) pick(n, 0);
            this.face(rings[n - 1], mid[n - 2]);
            [this.p, this.c] = keep;
        }
        return this;
    }
    /** Rör längs y genom [y, rx, rz, cx, cz]. */
    tube(rows, seg = 7, o = {}) {
        return this.loft(rows.map(([y, rx, rz = rx, cx = 0, cz = 0]) => Array.from({ length: seg }, (_, i) => {
            const a = (i / seg) * Math.PI * 2 + Math.PI / seg;
            return [cx + Math.cos(a) * rx, y, cz + Math.sin(a) * rz];
        })), o);
    }
    build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 4));
        g.setIndex(this.idx);
        g.computeBoundingSphere();
        g.computeBoundingBox();
        return g;
    }
}

// ---- Fordon ----
const TRIM = '#1b1c1e', GLASS = '#0c1014';

/** Tvärsnitt för en kaross: z, halv bredd, underkant, överkant, indragning upptill. */
function section(z, w, y0, y1, taper = 0.04, r = 0.1) {
    const h = y1 - y0, b = Math.min(r, h * 0.3);
    const half = [[0, y0], [w - b, y0], [w, y0 + b], [w - taper * 0.3, y0 + h * 0.6], [w - taper, y1 - b], [w - taper - b, y1], [0, y1 + 0.02]];
    const pts = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
    return pts.map(([x, y]) => [x, y, z]);
}

function wheel(g, x, z, r = 0.32, w = 0.22) {
    const s = Math.sign(x), seg = 10;
    const ring = (dx, rr) => Array.from({ length: seg }, (_, i) => { const a = (i / seg) * Math.PI * 2; return [x + dx * s, r + Math.sin(a) * rr, z + Math.cos(a) * rr]; });
    g.use(PART.fixed, '#141414').loft([ring(-w / 2, r), ring(w / 2, r)], { caps: false });
    g.face(ring(w / 2, r), [0, r, z]);
    g.use(PART.metal, '#9a9da0').face(ring(w / 2 + 0.01, r * 0.62), [0, r, z]);
    g.use(PART.fixed, '#2a2b2d').face(ring(w / 2 + 0.02, r * 0.3), [0, r, z]);
}

function lamps(g, { w, front, back, y, ty = y + 0.1, th = 0.14, tw = 0.3 }) {
    for (const s of [-1, 1]) {
        g.use(PART.head, '#e8e8e0').box(s * (w - 0.3), y, front, 0.36, 0.12, 0.08);
        g.use(PART.tail, '#5a0a08').box(s * (w - 0.1 - tw / 2), ty, back, tw, th, 0.08);
        g.use(s > 0 ? PART.right : PART.left, '#7a4a10');
        g.box(s * (w - 0.1), y - 0.01, front - 0.03, 0.1, 0.08, 0.1);
        g.box(s * (w - 0.1 - tw / 2), ty - th / 2 - 0.05, back, tw * 0.8, 0.06, 0.08);
    }
    g.use(PART.fixed, '#c9c8bf').box(0, y - 0.22, front + 0.03, 0.5, 0.11, 0.03).box(0, ty - 0.12, back - 0.03, 0.5, 0.11, 0.03);
}

/** Personbil. cab: [bakruta nere, tak bak, tak fram, vindruta nere]. */
function car({ L, W, belt, roof, cab, axles, pillars, taxi = false }) {
    const g = new Geo();
    const body = [[-L, W - 0.14, 0.36, belt - 0.12], [-L + 0.08, W - 0.05, 0.28, belt - 0.02], [-L + 0.4, W, 0.26, belt], [cab[3], W, 0.26, belt - 0.04],
        [L - 0.45, W - 0.02, 0.26, belt - 0.14], [L - 0.1, W - 0.08, 0.28, belt - 0.22], [L, W - 0.2, 0.34, belt - 0.34]];
    g.use(PART.paint).loft(body.map(([z, w, a, b]) => section(z, w, a, b)), { shade: (p) => 0.72 + 0.28 * Math.min(1, (p[1] - 0.25) / 0.4) });
    // Kupé: glas runt om och lackat tak.
    const cw = W - 0.1, top = 0.16;
    const rows = [[cab[0], belt + 0.02], [cab[1], roof - 0.04], [cab[1] + 0.25, roof], [cab[2] - 0.2, roof], [cab[2], roof - 0.04], [cab[3], belt]];
    g.use(PART.glass, GLASS).loft(rows.map(([z, y]) => section(z, cw, belt - 0.1, y, top * Math.min(1, (y - belt) / 0.4), 0.08)), {
        caps: false,
        pick: (i, j) => {
            if (j === 0 || j === 11) return false;
            if (i >= 1 && i <= 3 && j >= 4 && j <= 7) g.use(PART.paint);
            return true;
        }
    });
    for (const s of [-1, 1]) {
        const x = (y) => s * (cw - top * ((y - belt) / (roof - belt)) * 1.05 + 0.012);
        const post = (z0, z1, t, part = PART.paint, col) => g.use(part, col).face([[x(belt), belt - 0.03, z0 - t], [x(belt), belt - 0.03, z0 + t], [x(roof - 0.06), roof - 0.06, z1 + t * 0.7], [x(roof - 0.06), roof - 0.06, z1 - t * 0.7]]);
        post(cab[0] + 0.12, cab[1] + 0.1, 0.14);
        post(cab[3] - 0.06, cab[2] - 0.02, 0.06);
        for (const z of pillars) post(z, z, 0.06, PART.fixed, TRIM);
        g.use(PART.paint).box(s * (W + 0.06), belt + 0.06, cab[3] - 0.2, 0.16, 0.11, 0.12);
        g.use(PART.fixed, TRIM).box(s * (W - 0.005), 0.3, 0, 0.03, 0.08, axles[0] - axles[1] - 0.8);
        for (const z of axles) {
            // Mörkt hjulhus bakom hjulet.
            g.use(PART.fixed, '#0d0d0d').face(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI; return [s * (W + 0.004), 0.27 + Math.sin(a) * 0.43, z + Math.cos(a) * 0.39]; }), [0, 0.4, z]);
            wheel(g, s * (W - 0.09), z);
        }
    }
    g.use(PART.fixed, TRIM).box(0, 0.36, L - 0.04, W * 2 - 0.4, 0.12, 0.1).box(0, 0.38, -L + 0.03, W * 2 - 0.3, 0.14, 0.1).box(0, belt - 0.4, L + 0.005, 0.6, 0.1, 0.03);
    lamps(g, { w: W - 0.1, front: L - 0.06, back: -L + 0.02, y: belt - 0.36, ty: belt - 0.2 });
    if (taxi) {
        g.use(PART.glow, '#e8c040').box(0, roof + 0.1, cab[2] - 0.5, 0.5, 0.16, 0.2);
        for (const s of [-1, 1]) g.use(PART.fixed, '#d8b23a').box(s * (W + 0.004), belt - 0.3, -0.1, 0.01, 0.07, 2.2);
    }
    return g.build();
}

function van() {
    const g = new Geo(), L = 2.6, W = 1.0;
    const rows = [[-L, W - 0.06, 0.4, 2.3], [-L + 0.1, W, 0.34, 2.4], [0.9, W, 0.34, 2.4], [1.25, W, 0.34, 2.3], [1.95, W, 0.34, 1.3], [L - 0.12, W - 0.05, 0.36, 1.12], [L, W - 0.16, 0.42, 0.95]];
    g.use(PART.paint).loft(rows.map(([z, w, a, b]) => section(z, w, a, b, 0.08, 0.14)), {
        pick: (i, j) => { if (i === 3 && j >= 4 && j <= 7) g.use(PART.glass, GLASS); return true; },
        shade: (p) => 0.75 + 0.25 * Math.min(1, (p[1] - 0.3) / 0.5)
    });
    for (const s of [-1, 1]) {
        const x = s * (W - 0.01);
        g.use(PART.glass, GLASS).face([[x + s * 0.01, 1.3, 1.0], [x + s * 0.01, 1.3, 1.85], [x - s * 0.05, 2.05, 1.35], [x - s * 0.05, 2.05, 1.0]]);
        g.use(PART.fixed, TRIM).box(s * (W + 0.1), 1.4, 1.8, 0.14, 0.28, 0.1).box(s * W, 0.62, -0.2, 0.03, 0.14, 2.6);
        g.use(PART.fixed, '#3a3c3e').box(s * (W - 0.01), 1.35, -0.6, 0.04, 1.7, 0.02);
        for (const z of [1.75, -1.7]) {
            g.use(PART.fixed, '#0d0d0d').face(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI; return [s * (W + 0.005), 0.34 + Math.sin(a) * 0.42, z + Math.cos(a) * 0.42]; }), [0, 0.4, z]);
            wheel(g, s * (W - 0.09), z, 0.35);
        }
    }
    g.use(PART.fixed, '#3a3c3e').box(0, 1.4, -L - 0.005, 0.02, 1.7, 0.02);
    g.use(PART.glass, GLASS).box(0, 1.75, -L - 0.01, 1.5, 0.5, 0.03);
    g.use(PART.fixed, TRIM).box(0, 0.45, L - 0.03, 1.8, 0.22, 0.14).box(0, 0.45, -L, 1.9, 0.18, 0.12).box(0, 0.78, L + 0.01, 0.8, 0.16, 0.03);
    lamps(g, { w: W - 0.08, front: L - 0.05, back: -L + 0.01, y: 0.82, ty: 1.0, th: 0.4, tw: 0.16 });
    return g.build();
}

function bus() {
    const g = new Geo(), L = 6, W = 1.25;
    const rows = [[-L, W - 0.1, 0.4, 2.95], [-L + 0.15, W, 0.32, 3.05], [L - 0.3, W, 0.32, 3.05], [L - 0.08, W - 0.04, 0.34, 3.0], [L, W - 0.1, 0.4, 2.92]];
    g.use(PART.paint).loft(rows.map(([z, w, a, b]) => section(z, w, a, b, 0.06, 0.18)), { shade: (p) => 0.75 + 0.25 * Math.min(1, (p[1] - 0.3) / 0.6) });
    g.use(PART.fixed, '#b9b6ae').box(0, 3.15, -1, 1.6, 0.25, 3.2);
    for (const s of [-1, 1]) {
        const x = s * (W - 0.005);
        g.use(PART.fixed, TRIM).box(x, 1.95, 0, 0.05, 1.45, 11.3);
        for (let i = 0; i < 7; i++) g.use(PART.cabin, '#1a2024').box(x, 1.98, -4.8 + i * 1.6, 0.07, 1.25, 1.48);
        // Egen färgsättning: ljus rand och mörk kjol.
        g.use(PART.fixed, '#e3dccb').box(s * W, 1.08, 0, 0.03, 0.16, 11.6);
        g.use(PART.fixed, '#2b2d30').box(s * W, 0.45, 0, 0.03, 0.2, 11.6);
        for (const z of [3.4, -3.0]) {
            g.use(PART.fixed, '#0d0d0d').face(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI; return [s * (W + 0.02), 0.34 + Math.sin(a) * 0.72, z + Math.cos(a) * 0.6]; }), [0, 0.5, z]);
            wheel(g, s * (W - 0.08), z, 0.48, 0.26);
        }
        g.use(PART.fixed, TRIM).box(s * (W + 0.15), 2.2, L - 0.1, 0.1, 0.4, 0.12);
    }
    // Dörrar på höger sida.
    for (const z of [4.9, -0.4]) {
        g.use(PART.fixed, TRIM).box(W + 0.01, 1.5, z, 0.06, 2.3, 1.3);
        for (const d of [-0.31, 0.31]) g.use(PART.cabin, '#1a2024').box(W + 0.02, 1.55, z + d, 0.06, 2.0, 0.52);
    }
    g.use(PART.glass, GLASS).box(0, 1.75, L + 0.005, 2.2, 1.45, 0.04).box(0, 2.2, -L - 0.005, 2.0, 0.8, 0.04);
    g.use(PART.fixed, TRIM).box(0, 2.68, L + 0.01, 2.1, 0.3, 0.04);
    g.use(PART.glow, '#e09a2a').box(0.2, 2.68, L + 0.03, 1.2, 0.12, 0.03).box(-0.75, 2.68, L + 0.03, 0.3, 0.16, 0.03).box(0, 2.78, -L - 0.02, 0.4, 0.16, 0.03);
    g.use(PART.fixed, '#2b2d30').box(0, 0.45, L - 0.02, 2.3, 0.25, 0.12).box(0, 0.45, -L + 0.02, 2.3, 0.25, 0.12);
    lamps(g, { w: W - 0.1, front: L - 0.01, back: -L + 0.01, y: 0.78, ty: 1.1, th: 0.4, tw: 0.2 });
    return g.build();
}

export function vehicleModels() {
    const estate = { L: 2.3, W: 0.9, belt: 0.98, roof: 1.48, cab: [-2.22, -1.95, 0.35, 1.1], axles: [1.4, -1.4], pillars: [-0.15, -1.15] };
    return {
        estate: car(estate),
        taxi: car({ ...estate, taxi: true }),
        small: car({ L: 1.95, W: 0.86, belt: 0.98, roof: 1.5, cab: [-1.88, -1.5, 0.3, 1.05], axles: [1.25, -1.25], pillars: [-0.3] }),
        van: van(),
        bus: bus()
    };
}

// ---- Gående ----
// aPart: x = färgroll, y = led (0 fast, ±1 ben, ±2 arm), z = tillbehör (1 väska, 2 paraply, 3 kappa, 4 utan paraply), w = ledens höjd.
export const ROLE = { coat: 0, legs: 1, skin: 2, hair: 3, fixed: 4, extra: 5 };

export function personModel() {
    const g = new Geo();
    const limb = (rows, seg = 6) => g.tube(rows, seg);
    for (const s of [-1, 1]) {
        const x = s * 0.1;
        g.use(ROLE.legs, '#ffffff', s, 0, 0.92);
        limb([[0.08, 0.055, 0.06, x, 0], [0.5, 0.07, 0.075, x, 0.01], [0.95, 0.095, 0.1, x, 0]]);
        g.use(ROLE.fixed, '#1c1a19', s, 0, 0.92).box(x, 0.045, 0.04, 0.11, 0.09, 0.26);
        const ax = s * 0.25;
        const hide = s > 0 ? 4 : 0;
        g.use(ROLE.coat, '#e6e6e6', s * 2, hide, 1.4);
        limb([[0.86, 0.045, 0.05, ax + s * 0.02, 0.03], [1.15, 0.058, 0.062, ax + s * 0.01, 0], [1.44, 0.07, 0.075, ax - s * 0.03, 0]]);
        g.use(ROLE.skin, '#d8d8d8', s * 2, hide, 1.4).tube([[0.77, 0.025, 0.03, ax + s * 0.02, 0.04], [0.87, 0.035, 0.04, ax + s * 0.02, 0.03]], 5);
    }
    g.use(ROLE.legs).tube([[0.86, 0.17, 0.11], [1.0, 0.17, 0.11]], 8);
    g.use(ROLE.coat).tube([[0.84, 0.2, 0.135], [1.05, 0.18, 0.125], [1.3, 0.21, 0.135], [1.42, 0.22, 0.12], [1.49, 0.1, 0.08]], 8, { shade: (p) => 0.8 + 0.2 * Math.min(1, (p[1] - 0.8) / 0.5) });
    // Lång kappa på en del.
    g.use(ROLE.coat, '#e0e0e0', 0, 3).tube([[0.52, 0.24, 0.17], [0.9, 0.2, 0.135]], 8, { caps: false });
    g.use(ROLE.skin).tube([[1.46, 0.05], [1.56, 0.05]], 6, { caps: false });
    g.tube([[1.54, 0.05, 0.06, 0, 0.02], [1.6, 0.085, 0.1, 0, 0.015], [1.7, 0.092, 0.105, 0, 0.005], [1.77, 0.06, 0.07]], 8);
    g.use(ROLE.hair).tube([[1.58, 0.06, 0.05, 0, -0.05], [1.66, 0.098, 0.08, 0, -0.035], [1.72, 0.1, 0.114, 0, 0], [1.78, 0.075, 0.085, 0, -0.005], [1.805, 0.03, 0.03]], 8);
    // Böjd högerarm som håller paraplyet.
    g.use(ROLE.coat, '#e6e6e6', 0, 2);
    limb([[1.12, 0.055, 0.06, 0.25, 0.04], [1.44, 0.07, 0.075, 0.22, 0]]);
    g.loft([[0.25, 1.15, 0.03], [0.17, 1.2, 0.24]].map(([x, y, z]) => Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2; return [x + Math.cos(a) * 0.05, y + Math.sin(a) * 0.05, z]; })));
    g.use(ROLE.skin, '#d8d8d8', 0, 2).box(0.16, 1.21, 0.27, 0.07, 0.08, 0.08, { bottom: true });
    // Väska i vänster hand.
    g.use(ROLE.extra, '#ffffff', -2, 1, 1.4).box(-0.3, 0.64, 0.04, 0.1, 0.26, 0.32, { bottom: true });
    // Paraply över höger axel.
    g.use(ROLE.fixed, '#222222', 0, 2).box(0.16, 1.65, 0.27, 0.025, 1.0, 0.025);
    g.use(ROLE.extra, '#ffffff', 0, 2);
    const seg = 8, R = 0.58, cx = 0.16, cz = 0.27;
    const rim = (i, r, y) => { const a = (i / seg) * Math.PI * 2; return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]; };
    for (let i = 0; i < seg; i++) {
        const top = [cx, 2.2, cz];
        const a = rim(i, R * 0.6, 2.12), b = rim(i + 1, R * 0.6, 2.12), c = rim(i, R, 1.96), d = rim(i + 1, R, 1.96);
        const below = [cx, 1.5, cz], above = [cx, 3, cz];
        g.face([top, a, b], below).face([a, c, d, b], below, 0.9);
        g.face([top, a, b], above, 0.5).face([a, c, d, b], above, 0.5);
    }
    return g.build();
}
