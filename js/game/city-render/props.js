/**
 * Gatlyktor, signaler, skyltar, gatumöbler, träd, byggplatser och bakgrund.
 * Indata kommer från placement.js eller direkt från en karta.
 */

import * as THREE from 'three';
import { ChunkedBuilder, MeshBuilder, UV01, facing, shade } from './batch.js';
import { PALETTE, SCALE, makeRng, pick } from './core.js';
import { roadSignUv, siteSignUv } from './materials.js';

const POLE = '#3a403e';
const at = (p) => facing(p.x, p.z, p.nx ?? 0, p.nz ?? 1, p.y ?? SCALE.walkY);

/** Ritar en lykta och returnerar var ljuset sitter. */
export function addLamp(set, p) {
    const f = at(p);
    const m = set.get('metal');
    const glow = set.get('lamp');
    const warm = [1, 0.72, 0.42];
    if (p.span) {
        const y = 7;
        m.obox(f, -0.015, y + 0.6, -p.span, 0.015, y + 0.63, p.span, '#222222');
        const [x, yy, z] = f(0, y, 0);
        m.cylinder(x, yy + 0.3, z, 0.015, 0.015, 0.32, '#222222', 4, false);
        m.cylinder(x, yy, z, 0.35, 0.12, 0.3, POLE, 8);
        glow.cylinder(x, yy - 0.12, z, 0.12, 0.22, 0.12, warm, 8, false);
        glow.quad(f(-0.12, y - 0.12, -0.12), f(0.12, y - 0.12, -0.12), f(0.12, y - 0.12, 0.12), f(-0.12, y - 0.12, 0.12), warm);
        return [x, yy - 0.3, z];
    }
    const [x, y, z] = f(0, 0, 0);
    const h = p.height || 7;
    m.cylinder(x, y, z, 0.12, 0.1, 0.8, POLE, 8);
    m.cylinder(x, y + 0.8, z, 0.075, 0.05, h - 0.8, POLE, 6);
    m.obox(f, -0.04, h - 0.1, -0.05, 0.04, h - 0.02, 1.6, POLE);
    m.obox(f, -0.16, h - 0.14, 1.3, 0.16, h, 2.0, POLE);
    glow.obox(f, -0.12, h - 0.18, 1.38, 0.12, h - 0.14, 1.92, warm, { top: false });
    return f(0, h - 0.4, 1.65);
}

export function addSignal(set, p) {
    const f = at(p);
    const [x, y, z] = f(0, 0, 0);
    set.get('metal').cylinder(x, y, z, 0.07, 0.06, 3.6, POLE, 6);
    const paint = set.get('paint');
    paint.obox(f, -0.17, 2.5, 0.06, 0.17, 3.5, 0.3, '#1c1d1e');
    [[1, 0.08, 0.04], [1, 0.55, 0.05], [0.1, 1, 0.45]].forEach((c, i) => {
        const on = p.green ? i === 2 : i === 0;
        const cy = 3.32 - i * 0.32;
        (on ? set.get('glow') : paint).rect(f, -0.1, cy - 0.1, 0.1, cy + 0.1, 0.31, on ? c : shade(c, 0.08));
        paint.obox(f, -0.13, cy + 0.11, 0.3, 0.13, cy + 0.14, 0.48, '#1c1d1e', { back: false });
    });
}

/** Vägmärke på stolpe. name är en nyckel i ROAD_SIGNS. */
export function addRoadSign(set, p, name) {
    const f = at(p);
    const [x, y, z] = f(0, 0, 0);
    set.get('metal').cylinder(x, y, z, 0.035, 0.035, 2.8, '#7d8083', 5);
    const r = 0.35, cy = 2.6, w = 0.05;
    const uv = roadSignUv(name);
    const face = set.get('roadsign'), back = set.get('paint');
    if (name === 'crossing' || name === 'parking') {
        back.obox(f, -r, cy - r, w - 0.02, r, cy + r, w, '#6d7073');
        face.rect(f, -r, cy - r, r, cy + r, w + 0.005, '#ffffff', uv);
        return;
    }
    const [[u0, v0], , [u1, v1]] = uv;
    const seg = 14;
    const s = face.s, base = s.count;
    const n = [f.nx, 0, f.nz];
    face.vertex(f(0, cy, w), n, (u0 + u1) / 2, (v0 + v1) / 2, [1, 1, 1]);
    for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, cx = Math.cos(a), sy = Math.sin(a);
        face.vertex(f(cx * r, cy + sy * r, w), n, u0 + (cx * 0.5 + 0.5) * (u1 - u0), v0 + (sy * 0.5 + 0.5) * (v1 - v0), [1, 1, 1]);
        if (i < seg) {
            s.idx.push(base, base + i + 1, base + i + 2);
            const a1 = ((i + 1) / seg) * Math.PI * 2;
            back.tri(f(0, cy, w - 0.01), f(Math.cos(a1) * r, cy + Math.sin(a1) * r, w - 0.01), f(cx * r, cy + sy * r, w - 0.01), '#6d7073');
        }
    }
}

export function addProp(set, p) {
    const f = at(p);
    const [x, y, z] = f(0, 0, 0);
    const m = set.get('metal'), paint = set.get('paint');
    switch (p.kind) {
        case 'crossing': addRoadSign(set, p, 'crossing'); break;
        case 'sign': addRoadSign(set, p, p.sign || ['speed30', 'noParking', 'parking'][p.variant || 0]); break;
        case 'bin':
            m.cylinder(x, y, z, 0.24, 0.27, 0.9, '#34463b', 10);
            m.cylinder(x, y + 0.9, z, 0.29, 0.2, 0.1, '#2a372f', 10);
            break;
        case 'cabinet':
            paint.obox(f, -0.45, 0, -0.2, 0.45, 1.2, 0.2, '#767b75', { bottom: false });
            paint.obox(f, -0.48, 1.2, -0.23, 0.48, 1.26, 0.23, '#646863');
            break;
        case 'bollards':
            for (const u of [-1, 0, 1]) {
                const [bx, , bz] = f(u, 0, 0);
                m.cylinder(bx, y, bz, 0.07, 0.07, 0.85, '#2a2c2e', 6);
                paint.cylinder(bx, y + 0.65, bz, 0.075, 0.075, 0.08, '#c8c8c0', 6, false);
            }
            break;
        case 'bench':
            paint.obox(f, -0.9, 0.42, -0.22, 0.9, 0.47, 0.22, '#6a4e36');
            paint.obox(f, -0.9, 0.55, -0.26, 0.9, 0.85, -0.21, '#6a4e36');
            for (const u of [-0.7, 0.7]) m.obox(f, u - 0.03, 0, -0.22, u + 0.03, 0.42, 0.2, '#2a2c2e', { bottom: false });
            break;
        default: break;
    }
}

/** Structons byggskylt på två stolpar. */
export function addSiteSign(set, p, width = 3.2, height = 1.6) {
    const f = at({ y: 0, ...p });
    const m = set.get('metal');
    for (const u of [-width * 0.4, width * 0.4]) {
        const [x, y, z] = f(u, 0, -0.08);
        m.cylinder(x, y, z, 0.06, 0.06, height + width / 2, '#4a4f55', 6);
    }
    const w = width / 2, top = height + width / 2;
    set.get('paint').obox(f, -w, height, -0.04, w, top, 0.04, PALETTE.siteSign);
    const face = set.get('roadsign');
    face.rect(f, -w, height, w, top, 0.045, '#ffffff', siteSignUv());
    const back = facing(p.x, p.z, -(p.nx ?? 0), -(p.nz ?? 1), p.y ?? 0);
    face.rect(back, -w, height, w, top, 0.045, '#ffffff', siteSignUv());
}

/** Byggstängsel runt en rektangel. */
export function addSiteFence(set, { x0, x1, z0, z1 }, y = 0, h = 2) {
    const c = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
    for (let i = 0; i < 4; i++) {
        const a = c[i], b = c[(i + 1) % 4];
        set.get('fence').railing(a, b, 0.1, h, '#8c9094');
        const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const n = Math.max(1, Math.round(len / 3.5));
        for (let k = 0; k < n; k++) {
            const x = a[0] + ((b[0] - a[0]) * k) / n, z = a[2] + ((b[2] - a[2]) * k) / n;
            set.get('concrete').box(x - 0.25, y, z - 0.25, x + 0.25, y + 0.15, z + 0.25, '#77736e');
            set.get('metal').box(x - 0.025, y, z - 0.025, x + 0.025, y + h, z + 0.025, '#8c9094');
        }
    }
}

// ---- Träd ----
class CardStream {
    constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
    card(pts, normals, cols, half) {
        const base = this.pos.length / 3;
        const u0 = half * 0.5 + 0.005, u1 = u0 + 0.49;
        const uv = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
        pts.forEach((p, i) => {
            this.pos.push(p.x, p.y, p.z);
            this.nor.push(normals[i].x, normals[i].y, normals[i].z);
            this.uv.push(...uv[i]);
            this.col.push(cols[i], cols[i], cols[i]);
        });
        this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.setIndex(this.idx);
        return g;
    }
}

function limb(pen, from, to, r0, r1, color) {
    const dir = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(r1, r0, dir.length(), 5, 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    pen.geometry(g, new THREE.Matrix4().compose(from.clone().lerp(to, 0.5), q, new THREE.Vector3(1, 1, 1)), color);
    g.dispose();
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function treeModel(kind, seed) {
    const rng = makeRng(seed);
    const trunk = new MeshBuilder();
    const bark = trunk.get('bark');
    const cards = new CardStream();
    if (kind === 'pine') {
        const h = 11;
        bark.cylinder(0, -0.2, 0, 0.26, 0.06, h, '#5a4636', 6, false);
        for (let i = 0; i < 9; i++) {
            const k = i / 9, cy = 2.4 + k * (h - 2.8), r = 2.7 - k * 2.1;
            for (let j = 0; j < 3; j++) {
                const a = (j / 3) * Math.PI + rng();
                const dx = Math.cos(a) * r, dz = Math.sin(a) * r;
                const pts = [V(-dx, cy - 0.75, -dz), V(dx, cy - 0.75, dz), V(dx, cy + 1.5, dz), V(-dx, cy + 1.5, -dz)];
                cards.card(pts, pts.map((p) => V(p.x, r * 0.8, p.z).normalize()), [0.6, 0.6, 1.1, 1.1], 1);
            }
        }
    } else {
        const street = kind === 'street';
        const trunkH = street ? 3.4 : 2.6, R = street ? 2.2 : 3;
        bark.cylinder(0, -0.2, 0, 0.2, 0.13, trunkH + 0.8, '#5e5246', 7, false);
        const center = V(0, trunkH + R * 0.85, 0);
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + rng();
            const c = center.clone().add(i === 0 ? V(0, R * 0.5, 0) : V(Math.cos(a) * R * 0.6, (rng() - 0.4) * R * 0.6, Math.sin(a) * R * 0.6));
            if (i > 0 && i < 5) limb(bark, V(0, trunkH, 0), c, 0.1, 0.04, '#5e5246');
            for (let k = 0; k < 9; k++) {
                const p = c.clone().add(V(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(R * 0.7));
                const n = V(rng() - 0.5, (rng() - 0.3) * 0.8, rng() - 0.5).normalize();
                const t = new THREE.Vector3().crossVectors(n, V(0, 1, 0)).normalize();
                const u = new THREE.Vector3().crossVectors(t, n).normalize();
                const s = R * 0.58;
                const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i1, j1]) => p.clone().addScaledVector(t, i1 * s).addScaledVector(u, j1 * s));
                const ns = pts.map((q) => { const nn = q.clone().sub(center).normalize(); nn.y += 0.3; return nn.normalize(); });
                cards.card(pts, ns, ns.map((nn) => 0.5 + 0.65 * Math.max(0, Math.min(1, nn.y * 0.6 + 0.5))), 0);
            }
        }
    }
    const g = trunk.build();
    for (const a of ['aSurf', 'aGrid', 'aGrid2', 'uv']) g.deleteAttribute(a);
    return { trunk: g, leaves: cards.build() };
}

const AUTUMN = [PALETTE.autumn, PALETTE.autumn, '#A8742A', '#8F8A3A', '#6E7A3C', '#C09A3E'];

/** Instansierade träd. Varje sort kostar två ritanrop oavsett antal. */
export class TreeField {
    constructor(library, trees) {
        this.group = new THREE.Group();
        this.group.name = 'trees';
        this.sets = [];
        const groups = new Map();
        trees.forEach((t, i) => {
            const kind = t.kind === 'pine' || t.kind === 'street' ? t.kind : 'park';
            const key = kind === 'pine' ? kind : `${kind}:${i % 2}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(t);
        });
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), col = new THREE.Color();
        let seed = 3;
        for (const [key, list] of groups) {
            const kind = key.split(':')[0];
            const model = treeModel(kind, seed++);
            const order = makeRng(seed * 31);
            const shuffled = list.map((t) => [order(), t]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
            const trunk = new THREE.InstancedMesh(model.trunk, library.get('bark'), list.length);
            const leaves = new THREE.InstancedMesh(model.leaves, library.get('foliage'), list.length);
            shuffled.forEach((t, i) => {
                const rng = makeRng(t.seed ?? i + 1);
                const s = t.scale || 1;
                q.setFromAxisAngle(up, rng() * Math.PI * 2);
                m.compose(V(t.x, t.y ?? (kind === 'street' ? SCALE.walkY : SCALE.groundY), t.z), q, V(s, s * (0.9 + rng() * 0.25), s));
                trunk.setMatrixAt(i, m);
                leaves.setMatrixAt(i, m);
                if (kind === 'pine') col.set('#c8d4c0').multiplyScalar(0.8 + rng() * 0.4);
                else col.set(t.color || pick(rng, AUTUMN)).multiplyScalar(1.0 + rng() * 0.4);
                leaves.setColorAt(i, col);
            });
            for (const mesh of [trunk, leaves]) {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.computeBoundingSphere();
                this.group.add(mesh);
            }
            this.sets.push({ trunk, leaves, total: list.length });
        }
    }

    setDensity(d) {
        for (const s of this.sets) s.trunk.count = s.leaves.count = Math.ceil(s.total * d);
    }
}

/** Bygger gatumiljön. Returnerar gruppen och ljuspunkterna för lyktorna. */
export function buildProps(library, furniture = {}, { chunk = 200 } = {}) {
    const group = new THREE.Group();
    group.name = 'props';
    const main = new ChunkedBuilder(chunk), small = new ChunkedBuilder(chunk);
    const lights = [];
    for (const p of furniture.lamps || []) lights.push(addLamp(main.at(p.x, p.z), p));
    for (const p of furniture.signals || []) addSignal(main.at(p.x, p.z), p);
    for (const p of furniture.props || []) addProp(small.at(p.x, p.z), p);
    for (const t of furniture.trees || []) {
        if (t.kind !== 'street') continue;
        const y = t.y ?? SCALE.walkY;
        const set = small.at(t.x, t.z);
        set.get('matte').floor(t.x - 0.6, t.z - 0.6, t.x + 0.6, t.z + 0.6, y + 0.015, '#2a2622');
        const r = 2.6;
        set.get('leaves').quad([t.x - r, y + 0.025, t.z + r], [t.x + r, y + 0.025, t.z + r], [t.x + r, y + 0.025, t.z - r], [t.x - r, y + 0.025, t.z - r], '#ffffff', UV01);
    }
    main.build(library.city, group, { name: 'props' });
    const details = small.build(library.city, new THREE.Group(), { castShadow: false, name: 'details' });
    group.add(details);
    const trees = new TreeField(library, furniture.trees || []);
    group.add(trees.group);
    return { group, details, trees, lights };
}

/** Avlägsen strandlinje med skog och stadssilhuett runt { x, z, radius }. */
export function buildBackdrop(library, { x: cx = 0, z: cz = 0, radius: R = 430, seed = 2024 } = {}) {
    const set = new MeshBuilder();
    const rng = makeRng(seed);
    const k = R / 430;
    const N = 160;
    const heightAt = (a) => (6 + 10 * (0.5 + 0.5 * Math.sin(a * 3 + 1)) + 6 * (0.5 + 0.5 * Math.sin(a * 11)) + 2 * Math.sin(a * 37)) * k;
    const radiusAt = (a) => R + (60 * Math.sin(a * 4 + 0.5) + 25 * Math.sin(a * 9)) * k;
    const P = (a, r, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
    const land = set.get('matte');
    for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
        const r0 = radiusAt(a0), r1 = radiusAt(a1), h0 = heightAt(a0) * 0.5, h1 = heightAt(a1) * 0.5;
        land.quad(P(a0, r0, SCALE.waterY - 1), P(a1, r1, SCALE.waterY - 1), P(a1, r1 + 60 * k, h1 + 8), P(a0, r0 + 60 * k, h0 + 8), '#3a3d2c');
        land.quad(P(a0, r0 + 60 * k, h0 + 8), P(a1, r1 + 60 * k, h1 + 8), P(a1, r1 + 200 * k, h1 * 3 + 20), P(a0, r0 + 200 * k, h0 * 3 + 20), '#3c4030');
    }
    const far = set.get('far');
    const tones = [PALETTE.ochre, PALETTE.lime, PALETTE.sage, '#A39C92', PALETTE.oxide, '#8f9498'];
    for (let i = 0; i < 260; i++) {
        const a = rng() * Math.PI * 2;
        if (Math.sin(a * 2 + 0.8) + 0.4 * Math.sin(a * 5) < -0.1) continue;
        const off = 15 + rng() * 90;
        const [x, , z] = P(a, radiusAt(a) + off * k, 0);
        const w = 12 + rng() * 18, d = 12 + rng() * 14;
        const h = (rng() < 0.06 ? 45 + rng() * 35 : 16 + rng() * 14) + off * 0.15;
        far.box(x - w / 2, SCALE.waterY, z - d / 2, x + w / 2, h, z + d / 2, pick(rng, tones));
    }
    // Kyrktorn och spiror i silhuetten.
    for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + rng() * 0.5;
        const [x, , z] = P(a, radiusAt(a) + 50 * k, 0);
        const h = 40 + rng() * 20;
        land.box(x - 5, 0, z - 5, x + 5, h, z + 5, '#7a5e50');
        land.cylinder(x, h, z, 6, 0.3, 30 + rng() * 15, '#4a6458', 6, false);
    }
    return set.mesh(library.city, { castShadow: false, receiveShadow: false, name: 'backdrop' });
}
