/**
 * Bygger gatumöblerna ur layout.js och spåren av framsteg vid färdiga hus.
 */

import * as THREE from 'three';
import { ChunkedBuilder, MeshBuilder, facing } from '../../city-render/batch.js';
import { makeRng, pick } from '../../city-render/core.js';
import { addProp, addRoadSign } from '../../city-render/props.js';
import { KIND } from '../../city-render/surfaces.js';
import { center } from '../map.js';
import { planHeight } from '../street-plan.js';
import { TRAIN } from './ambient.js';

const IRON = '#2e3533', STEEL = '#7d8083';
const BIKES = ['#2f3b4a', '#6a2e2a', '#3d4a3c', '#b8b4a8', '#232527', '#7a6a4a'];

/** Stång mellan två punkter i ett lokalt system, som ett fyrkantigt rör. */
function bar(pen, f, a, b, t, color) {
    const A = f(...a), B = f(...b);
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = Math.hypot(...d) || 1;
    const n = d.map((v) => v / l);
    let s = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [-n[2], 0, n[0]];
    const sl = Math.hypot(...s); s = s.map((v) => (v / sl) * t);
    const u = [n[1] * s[2] - n[2] * s[1], n[2] * s[0] - n[0] * s[2], n[0] * s[1] - n[1] * s[0]];
    const c = (P, i, j) => [P[0] + s[0] * i + u[0] * j, P[1] + s[1] * i + u[1] * j, P[2] + s[2] * i + u[2] * j];
    const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let k = 0; k < 4; k++) {
        const [i0, j0] = ring[k], [i1, j1] = ring[(k + 1) % 4];
        const q = [c(A, i0, j0), c(A, i1, j1), c(B, i1, j1), c(B, i0, j0)];
        // Vänd ytan utåt.
        const e1 = q[1].map((v, m) => v - q[0][m]), e2 = q[2].map((v, m) => v - q[0][m]);
        const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const out = nn[0] * (q[0][0] - A[0]) + nn[1] * (q[0][1] - A[1]) + nn[2] * (q[0][2] - A[2]);
        if (out < 0) q.reverse();
        pen.quad(q[0], q[1], q[2], q[3], color);
    }
}

/** Cykel längs u i systemet f. */
export function addBike(set, f, color, k = 1, o = [0, 0]) {
    const P = (u, y, w = 0) => [o[0] + u * k, y * k, o[1] + w * k];
    const tyre = set.get('matte'), m = set.get('paint');
    const R = 0.33;
    for (const cu of [-0.52, 0.52]) {
        const N = 10;
        for (let i = 0; i < N; i++) {
            const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
            const at = (t, r) => f(...P(cu + Math.cos(t) * r, R + Math.sin(t) * r));
            tyre.sheet(at(a, R), at(b, R), at(b, R - 0.06), at(a, R - 0.06), '#1a1a1a');
        }
        bar(m, f, P(cu - R + 0.05, R), P(cu + R - 0.05, R), 0.008 * k, STEEL);
        bar(m, f, P(cu, 0.05), P(cu, R * 2 - 0.05), 0.008 * k, STEEL);
    }
    const t = 0.022 * k;
    bar(m, f, P(-0.52, R), P(-0.05, 0.3), t, color);
    bar(m, f, P(-0.52, R), P(-0.18, 0.78), t, color);
    bar(m, f, P(-0.05, 0.3), P(-0.2, 0.85), t, color);
    bar(m, f, P(-0.18, 0.78), P(0.36, 0.8), t, color);
    bar(m, f, P(-0.05, 0.3), P(0.38, 0.72), t, color);
    bar(m, f, P(0.52, R), P(0.32, 1.0), t, color);
    bar(m, f, P(0.3, 1.0, -0.26), P(0.3, 1.0, 0.26), t, '#2a2a2a');
    m.obox(f, o[0] - 0.34 * k, 0.86 * k, o[1] - 0.07 * k, o[0] - 0.1 * k, 0.92 * k, o[1] + 0.07 * k, '#1e1c1a');
}

function addRack(set, p, rng) {
    const f = facing(p.x, p.z, p.nx, p.nz, p.y), n = Math.max(3, p.count || 3), m = set.get('metal');
    const w = n * 0.7;
    m.obox(f, -w / 2, 0, -0.03, w / 2, 0.05, 0.03, STEEL, { bottom: false });
    for (let i = 0; i < n; i++) {
        const u = -w / 2 + 0.35 + i * 0.7;
        bar(m, f, [u, 0, -0.3], [u, 0.7, -0.3], 0.02, STEEL);
        bar(m, f, [u, 0.7, -0.3], [u, 0.7, 0.3], 0.02, STEEL);
        bar(m, f, [u, 0.7, 0.3], [u, 0, 0.3], 0.02, STEEL);
        if (i < (p.count || 3)) {
            const [x, , z] = f(u + 0.12, 0, 0);
            const dir = rng() < 0.5 ? 1 : -1;
            addBike(set, facing(x, z, f.ux * dir, f.uz * dir, p.y), pick(rng, BIKES));
        }
    }
}

function addPot(set, x, y, z, r = 0.3, color = '#8a5a44') {
    set.get('matte').cylinder(x, y, z, r * 0.75, r, r * 1.3, color, 8, false);
    set.get('matte').cylinder(x, y + r * 1.2, z, r * 0.95, r * 1.1, r * 0.7, '#55663a', 7, false);
    set.get('matte').cylinder(x, y + r * 1.9, z, r * 1.1, r * 0.4, r * 0.7, '#6a7a40', 7);
}

export function addShelter(set, s) {
    const f = facing(s.x, s.z, s.nx, s.nz, s.y), m = set.get('metal'), g = set.get('darkglass');
    m.obox(f, -2.2, 2.45, -0.8, 2.2, 2.58, 0.8, IRON);
    for (const u of [-2.1, 0, 2.1]) m.obox(f, u - 0.04, 0, -0.72, u + 0.04, 2.45, -0.64, IRON);
    g.obox(f, -2.1, 0.25, -0.7, 2.1, 2.35, -0.66, '#4a5458');
    g.obox(f, -2.12, 0.25, -0.68, -2.08, 2.35, 0.4, '#4a5458');
    set.get('glow').obox(f, 2.02, 0.4, -0.6, 2.16, 2.2, 0.5, [0.22, 0.2, 0.17]);
    set.get('paint').obox(f, -1.5, 0.45, -0.6, 1.5, 0.5, -0.25, '#6a4e36');
    set.get('lamp').obox(f, -1.2, 2.42, -0.1, 1.2, 2.45, 0.1, [0.6, 0.5, 0.36], { top: false });
    const { x, z } = s.pole;
    m.cylinder(x, s.y, z, 0.04, 0.04, 3.1, STEEL, 6);
    const q = facing(x, z, f.ux, f.uz, s.y);
    set.get('paint').obox(q, -0.28, 2.55, -0.03, 0.28, 3.1, 0.03, '#c9a227');
    set.get('paint').obox(q, -0.16, 2.7, -0.04, 0.16, 2.95, 0.04, '#2f5a3c');
    set.get('paint').obox(q, -0.2, 1.3, -0.05, 0.2, 1.9, 0.05, '#d8d6cc');
}

/** All fast möblering i några få sammanslagna meshar. */
export function buildFurniture(library, layout) {
    const chunks = new ChunkedBuilder(260), rng = makeRng(404);
    for (const p of layout.signs) addRoadSign(chunks.at(p.x, p.z), p, p.sign);
    for (const s of layout.shelters) addShelter(chunks.at(s.x, s.z), s);
    for (const p of layout.furniture) {
        const set = chunks.at(p.x, p.z);
        if (p.kind === 'bikes') addRack(set, p, rng);
        else if (p.kind === 'bike') addBike(set, facing(p.x, p.z, p.nx, p.nz, p.y), pick(rng, BIKES));
        else if (p.kind === 'planter') addPot(set, p.x, p.y, p.z, 0.5, '#6f6c66');
        else addProp(set, p);
    }
    for (const fl of layout.flags) {
        if (!fl.pole) continue;
        const y0 = fl.base ?? planHeight(fl.x, fl.z);
        chunks.at(fl.x, fl.z).get('paint').cylinder(fl.x, y0, fl.z, 0.09, 0.05, fl.y - y0 + 0.2, '#d8d6d0', 6);
    }
    // Tunnelmynning i söder där tåget kommer ut.
    const z = TRAIN.portal, x = TRAIN.x, t = chunks.at(x, z), rock = t.get('concrete');
    rock.box(x - 8, -0.5, z - 1, x - 2.4, 7, z, '#8a867f');
    rock.box(x + 2.4, -0.5, z - 1, x + 8, 7, z, '#8a867f');
    rock.box(x - 2.4, 5.2, z - 1, x + 2.4, 7, z, '#8a867f', { bottom: true });
    t.get('matte').box(x - 2.4, -0.5, z - 1.2, x + 2.4, 5.2, z - 1, '#0c0c0c');
    t.get('matte').box(x - 9, -0.5, z - 150, x + 9, 6.8, z - 1.2, '#4a4a3c');
    const group = chunks.build(library.city, new THREE.Group(), { castShadow: false, name: 'furniture' });
    group.name = 'furniture';
    return group;
}

/** Vad som tillkommer vid ett färdigt hus. */
export function homeItems(p, done) {
    const villa = done.useId === 'villa';
    return { bikes: villa ? 1 : 3, mailbox: true, pots: villa ? 2 : 4, kidsBike: p.id === 'solbacken' };
}

/** Cyklar, brevlåda och krukor framför ett färdigt hus. spec ger husets mått. */
export function buildHome(library, p, done, spec) {
    const set = new MeshBuilder(), rng = makeRng(p.id.length * 31);
    const { x0, z0, x1, z1 } = p.lot, c = center(p.lot), [nx, nz] = p.front, y = planHeight(c.x, c.z);
    const half = nx ? (x1 - x0) / 2 : (z1 - z0) / 2, wide = nx ? (z1 - z0) / 2 : (x1 - x0) / 2;
    const deep = Math.min((spec?.depth || 6) / 2, half - 1), along = Math.min((spec?.width || 8) / 2, wide - 1);
    const items = homeItems(p, done);
    // w pekar ut från husets framsida.
    const f = facing(c.x + nx * deep, c.z + nz * deep, nx, nz, y);
    const yard = Math.max(0.8, half - deep);
    const out = Math.min(1.2, yard * 0.5);
    for (let i = 0; i < items.pots; i++) {
        const u = (i % 2 ? 1 : -1) * (1.6 + Math.floor(i / 2) * 1.1);
        const [x, , z] = f(Math.max(-along, Math.min(along, u)), 0, 0.5);
        addPot(set, x, y, z, 0.28);
    }
    const edge = Math.min(yard - 0.3, 6);
    const [mx, , mz] = f(-2.5, 0, edge);
    set.get('wood').box(mx - 0.05, y, mz - 0.05, mx + 0.05, y + 1, mz + 0.05, '#6a5440');
    set.get('paint').obox(f, -2.72, 1, edge - 0.15, -2.28, 1.35, edge + 0.15, items.bikes > 1 ? '#3c4a44' : '#8a2f28');
    const bu = Math.min(along - 0.5, wide - 2);
    for (let i = 0; i < items.bikes; i++) {
        const [x, , z] = f(bu - i * 0.7, 0, out);
        addBike(set, facing(x, z, f.ux, f.uz, y), pick(rng, BIKES));
    }
    if (items.kidsBike) {
        addBike(set, f, '#c23b2e', 0.62, [-bu + 0.6, Math.min(yard - 0.5, 2.5)]);
        // Stödhjul.
        for (const w of [-0.12, 0.12]) set.get('matte').obox(f, -bu + 0.6 - 0.37, 0, Math.min(yard - 0.5, 2.5) + w - 0.015, -bu + 0.6 - 0.27, 0.1, Math.min(yard - 0.5, 2.5) + w + 0.015, '#8a867e');
    }
    // Varm lampa vid entrén.
    set.get('glow').obox(f, 1.0, 2.2, 0.02, 1.2, 2.5, 0.2, [1, 0.7, 0.38]);
    return set.mesh(library.city, { castShadow: false, name: `home:${p.id}` });
}

/** Tänder fler fönster i ett färdigt hus genom att sänka trösklarna i dess geometri. */
export function lightWindows(root, share = 0.35) {
    let n = 0;
    root?.traverse((node) => {
        const A = node.geometry?.attributes;
        if (!A?.aSurf || !A.aGrid || node.userData.lit) return;
        node.userData.lit = true;
        for (let i = 0; i < A.aSurf.count; i++) {
            const kind = A.aSurf.getX(i);
            if (kind === KIND.GLASS && A.aGrid.getZ(i) >= 0) { A.aGrid.setZ(i, A.aGrid.getZ(i) - share); n++; }
            else if (kind === KIND.FACADE) { A.aSurf.setZ(i, A.aSurf.getZ(i) + share); n++; }
        }
        A.aSurf.needsUpdate = A.aGrid.needsUpdate = true;
    });
    return n / 4;
}
