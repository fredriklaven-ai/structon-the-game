/**
 * Centralstationen med klocktorn, Centralplan, slottet, parken och Cityläget.
 */

import * as THREE from 'three';
import { MeshBuilder, facing, shade } from '../city-render/batch.js';
import { faceFrame } from '../city-render/buildings.js';
import { PALETTE, makeRng } from '../city-render/core.js';
import { describeBuilding, facadeGrid } from '../city-render/facade.js';
import { patchMaterial } from '../city-render/materials.js';
import { addProp, addSiteFence, addSiteSign } from '../city-render/props.js';
import { CLOCK_TOWER, PALACE, STATION } from './map.js';
import { LEVEL } from './street-plan.js';

const Y = LEVEL.walk;
const WALL = '#c4ad8a', TRIM = '#ddd3bf', COPPER = PALETTE.copper, IRON = '#2e3533';

const faces = (r, y = Y) => {
    const b = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, w: r.x1 - r.x0, d: r.z1 - r.z0, y };
    return [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([nx, nz]) => faceFrame(b, { nx, nz }));
};
const box = (pen, r, y0, y1, color, out = 0, o) => pen.box(r.x0 - out, Y + y0, r.z0 - out, r.x1 + out, Y + y1, r.z1 + out, color, o);
const ledge = (pen, f, u0, y0, u1, y1, d, color) => pen.obox(f, u0, y0, 0, u1, y1, d, color, { back: false });

function hip(pen, r, y, h, inset, color, out = 0.3) {
    const x0 = r.x0 - out, x1 = r.x1 + out, z0 = r.z0 - out, z1 = r.z1 + out;
    const ix = Math.min(inset, (x1 - x0) / 2), iz = Math.min(inset, (z1 - z0) / 2);
    y += Y;
    const A = [x0, y, z1], B = [x1, y, z1], C = [x1, y, z0], D = [x0, y, z0];
    const a = [x0 + ix, y + h, z1 - iz], b = [x1 - ix, y + h, z1 - iz], c = [x1 - ix, y + h, z0 + iz], d = [x0 + ix, y + h, z0 + iz];
    pen.quad(A, B, b, a, color); pen.quad(B, C, c, b, color); pen.quad(C, D, d, c, color); pen.quad(D, A, a, d, color);
    if (x1 - ix > x0 + ix + 0.01 && z1 - iz > z0 + iz + 0.01) pen.floor(x0 + ix, z0 + iz, x1 - ix, z1 - iz, y + h, color);
}

/** Halvcirkel eller cirkel i fasadens plan. */
function disc(pen, f, u, y, r, w, color, from = 0, to = Math.PI * 2, n = 20) {
    for (let i = 0; i < n; i++) {
        const a = from + ((to - from) * i) / n, b = from + ((to - from) * (i + 1)) / n;
        pen.tri(f(u, y, w), f(u + Math.cos(a) * r, y + Math.sin(a) * r, w), f(u + Math.cos(b) * r, y + Math.sin(b) * r, w), color);
    }
}

/** Högt fönster med rundbåge. */
function archWindow(set, f, u, y, w, h, seed, lit = -1) {
    const r = w / 2, top = y + h - r;
    const t = set.get('plaster');
    t.rect(f, u - r - 0.3, y - 0.3, u + r + 0.3, top, 0.04, TRIM);
    disc(t, f, u, top, r + 0.3, 0.04, TRIM, 0, Math.PI, 10);
    const big = w > 5;
    set.glass(f, u - r, y, u + r, top, 0.07, { seed, room: 2, threshold: lit, bars: big ? 4 : 3, frame: '#3a322a' });
    disc(set.get('darkglass'), f, u, top, r, 0.07, '#3a4044', 0, Math.PI, 10);
    if (big) {
        const bars = set.get('paint');
        for (let i = 1; i < 8; i++) {
            const a = (i / 8) * Math.PI, dx = Math.cos(a), dy = Math.sin(a), px = dy * 0.07, py = -dx * 0.07;
            bars.quad(f(u - px, top - py, 0.1), f(u + px, top + py, 0.1), f(u + dx * r + px, top + dy * r + py, 0.1), f(u + dx * r - px, top + dy * r - py, 0.1), '#3a322a');
        }
        bars.rect(f, u - r, (y + top) / 2 - 0.06, u + r, (y + top) / 2 + 0.06, 0.1, '#3a322a');
    }
    ledge(t, f, u - 0.25, top + r - 0.2, u + 0.25, top + r + 0.5, 0.2, TRIM);
    ledge(t, f, u - r - 0.4, y - 0.45, u + r + 0.4, y - 0.2, 0.25, TRIM);
}

function clock(set, f, u, y, r) {
    disc(set.get('metal'), f, u, y, r + 0.35, 0.1, '#6b5a36');
    disc(set.get('glow'), f, u, y, r, 0.14, [0.42, 0.38, 0.3]);
    const ink = set.get('matte');
    const hand = (a, r0, r1, t) => {
        const dx = Math.sin(a), dy = Math.cos(a), px = dy * t, py = -dx * t;
        ink.quad(f(u + dx * r0 - px, y + dy * r0 - py, 0.18), f(u + dx * r0 + px, y + dy * r0 + py, 0.18), f(u + dx * r1 + px, y + dy * r1 + py, 0.18), f(u + dx * r1 - px, y + dy * r1 - py, 0.18), '#1a1a1a');
    };
    for (let i = 0; i < 12; i++) hand((i / 12) * Math.PI * 2, r * 0.78, r * 0.94, r * 0.035);
    hand(-1.1, 0, r * 0.55, r * 0.06);
    hand(0.9, 0, r * 0.8, r * 0.04);
}

function stationWing(set, r, h, rng, skip = []) {
    box(set.get('plaster'), r, -0.3, h, WALL);
    box(set.get('granite'), r, -0.3, 1.0, PALETTE.granite, 0.12);
    box(set.get('plaster'), r, h - 0.7, h, TRIM, 0.5, { bottom: true });
    box(set.get('plaster'), r, 8.6, 9.0, TRIM, 0.2, { bottom: true });
    faces(r).forEach((f, i) => {
        if (skip.includes(i)) return;
        const n = Math.max(1, Math.floor(f.width / 5)), step = f.width / n;
        for (let k = 0; k < n; k++) {
            const u = (k + 0.5) * step;
            archWindow(set, f, u, 1.6, 2.6, 6.2, rng(), rng() < 0.7 ? -1 : 0.4);
            for (const d of [-1, 1]) set.glass(f, u + d - 0.6, 10.2, u + d + 0.6, Math.min(h - 1.4, 12.6), 0.05, { seed: rng(), threshold: rng() * 0.8, bars: 2, frame: TRIM });
            ledge(set.get('plaster'), f, k * step - 0.35 < 0 ? 0 : k * step - 0.35, 1, k * step + 0.35, h - 0.7, 0.25, shade(WALL, 1.08));
        }
    });
}

function station(set) {
    const rng = makeRng(1871);
    const S = STATION, mid = 120;
    const front = { x0: -90, x1: S.x1 - 2, z0: S.z0, z1: S.z1 };
    const hall = { x0: S.x0, x1: -90, z0: S.z0 + 4, z1: S.z1 - 4 };
    const pav = { x0: -92, x1: S.x1, z0: mid - 11, z1: mid + 11 };
    stationWing(set, front, 14, rng, [3]);
    hip(set.get('roofmetal'), front, 14, 5, 4, COPPER);

    // Banhallen med välvt tak.
    box(set.get('brick'), hall, -0.3, 12, '#c9b8aa');
    const N = 10, span = hall.x1 - hall.x0;
    const arc = (i, z) => { const a = (i / N) * Math.PI; return [hall.x1 - (span / 2) * (1 - Math.cos(a)), Y + 12 + Math.sin(a) * 9, z]; };
    for (let i = 0; i < N; i++) {
        const pen = set.get(i > 2 && i < 7 ? 'darkglass' : 'roofmetal');
        pen.quad(arc(i, hall.z1), arc(i, hall.z0), arc(i + 1, hall.z0), arc(i + 1, hall.z1), i > 2 && i < 7 ? '#59636a' : '#55595c');
        const c = (z) => [(hall.x0 + hall.x1) / 2, Y + 12, z];
        set.get('darkglass').tri(c(hall.z1), arc(i, hall.z1), arc(i + 1, hall.z1), '#3a4044');
        set.get('darkglass').tri(c(hall.z0), arc(i + 1, hall.z0), arc(i, hall.z0), '#3a4044');
    }
    const west = faces(hall)[3];
    for (let u = 4; u < west.width - 2; u += 6) archWindow(set, west, u, 2, 3.4, 8, rng());

    // Mittrisaliten med entré och stort bågfönster.
    box(set.get('plaster'), pav, -0.3, 19, shade(WALL, 1.05));
    box(set.get('granite'), pav, -0.3, 1.0, PALETTE.granite, 0.12);
    box(set.get('plaster'), pav, 18.2, 19.2, TRIM, 0.6, { bottom: true });
    hip(set.get('roofmetal'), pav, 19.2, 7, 5, COPPER);
    const f = faces(pav)[1], m = f.width / 2;
    archWindow(set, f, m, 6.5, 9, 10.5, 0.3);
    for (const d of [-8, 8]) archWindow(set, f, m + d, 7, 2.4, 8, rng());
    for (const d of [-10.4, -5.8, 5.8, 10.4]) {
        const [x, y, z] = f(m + d, 0, 0.5);
        set.get('plaster').cylinder(x, y + 5.5, z, 0.5, 0.42, 12.7, TRIM, 10);
    }
    for (const d of [-6, -2, 2, 6]) {
        set.get('paint').rect(f, m + d - 1.6, 0, m + d + 1.6, 4.2, 0.14, '#3a2a20');
        set.glass(f, m + d - 1.3, 0.3, m + d + 1.3, 3.9, 0.16, { seed: rng(), room: 2, threshold: -1, bars: 1, frame: '#3a2a20' });
    }
    // Skärmtak över entrén.
    set.get('metal').obox(f, 1, 4.8, 0, f.width - 1, 5.3, 6, IRON);
    set.get('metal').obox(f, m - 7.1, 5.3, 5.8, m + 7.1, 6.9, 6, IRON);
    for (let u = 2; u < f.width - 1; u += 4.5) {
        const [x, y, z] = f(u, 0, 5.5);
        set.get('metal').cylinder(x, y, z, 0.14, 0.12, 4.8, IRON, 8);
        set.get('lamp').obox(f, u - 0.6, 4.72, 2.5, u + 0.6, 4.8, 3.3, [0.6, 0.45, 0.28], { top: false });
    }
    // Fronton.
    const t = set.get('plaster');
    t.tri(f(m - 8, 19.2, 0.62), f(m + 8, 19.2, 0.62), f(m, 23, 0.62), TRIM);
    set.get('roofmetal').quad(f(m + 8, 19.2, 0.62), f(m + 8, 19.2, -5), f(m, 23, -5), f(m, 23, 0.62), COPPER);
    set.get('roofmetal').quad(f(m - 8, 19.2, -5), f(m - 8, 19.2, 0.62), f(m, 23, 0.62), f(m, 23, -5), COPPER);
    t.tri(f(m - 6.5, 19.6, 0.66), f(m + 6.5, 19.6, 0.66), f(m, 22.4, 0.66), shade(WALL, 0.85));

    clockTower(set, rng);

    // Perrongtak längs spåren.
    for (const x of [-155, -127]) {
        set.get('concrete').box(x - 2.2, 0, 60, x + 2.2, 0.7, 155, '#8a867f');
        set.get('roofmetal').box(x - 3, 4.6, 80, x + 3, 4.9, 150, '#4a4e50', { bottom: true });
        for (let z = 82; z < 150; z += 10) {
            set.get('metal').box(x - 0.12, 0.7, z - 0.12, x + 0.12, 4.6, z + 0.12, IRON);
            set.get('lamp').box(x - 0.8, 4.5, z + 4, x + 0.8, 4.6, z + 6, [0.5, 0.45, 0.35], { bottom: true, top: false });
        }
    }
}

function clockTower(set, rng) {
    const T = CLOCK_TOWER, cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2;
    const shaft = 30;
    box(set.get('plaster'), T, -0.3, shaft, WALL);
    box(set.get('granite'), T, -0.3, 1.2, PALETTE.granite, 0.15);
    for (const y of [9, 19, 22.5]) box(set.get('plaster'), T, y, y + 0.5, TRIM, 0.3, { bottom: true });
    box(set.get('plaster'), T, shaft - 0.8, shaft + 0.3, TRIM, 0.8, { bottom: true });
    for (const f of faces(T)) {
        for (const u of [0, f.width - 0.9]) ledge(set.get('plaster'), f, u, 1.2, u + 0.9, shaft - 0.8, 0.2, TRIM);
        archWindow(set, f, f.width / 2, 2, 2.6, 6, rng());
        archWindow(set, f, f.width / 2, 11, 2.2, 6.5, rng(), 0.3);
        clock(set, f, f.width / 2, 26.2, 2.7);
    }
    // Kopparhuv, lanternin och spira.
    const roof = set.get('roofmetal');
    hip(roof, T, shaft + 0.3, 5, 2.6, COPPER, 0.4);
    const L = { x0: cx - 2.2, x1: cx + 2.2, z0: cz - 2.2, z1: cz + 2.2 };
    box(roof, L, shaft + 5, shaft + 9, COPPER);
    for (const f of faces(L)) set.get('glow').rect(f, 1.2, shaft + 5.8, f.width - 1.2, shaft + 8.4, 0.05, [0.5, 0.36, 0.2]);
    roof.cylinder(cx, Y + shaft + 9, cz, 3.3, 1.2, 3, COPPER, 8);
    roof.cylinder(cx, Y + shaft + 12, cz, 1.2, 0.08, T.height - shaft - 12, COPPER, 8);
    set.get('metal').cylinder(cx, Y + T.height - 3, cz, 0.35, 0.35, 0.5, '#b08d3c', 8);
}

/** Skylt med egen text. Texten speglas eftersom scenen är vänd. */
function textSign(text, w, h, x, y, z, nx, nz) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = Math.round((1024 * h) / w);
    const g = c.getContext('2d');
    g.translate(c.width, 0); g.scale(-1, 1);
    g.fillStyle = '#23282b'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#e9dcc0'; g.font = `bold ${Math.round(c.height * 0.62)}px serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2 + 4, c.width - 40);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), patchMaterial(new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.35, roughness: 0.6 }), 'city-sign'));
    mesh.position.set(x, y, z);
    mesh.rotation.y = Math.atan2(nx, nz);
    return mesh;
}

/** Centralplan: busskur, taxistolpar, bänkar och flaggstänger. */
function centralplan(set) {
    // Busskur.
    const f = facing(-53.5, 106, 1, 0, Y);
    const m = set.get('metal');
    m.obox(f, -3, 2.6, -1, 3, 2.75, 1.1, IRON);
    for (const u of [-2.9, 0, 2.9]) m.obox(f, u - 0.05, 0, -0.95, u + 0.05, 2.6, -0.85, IRON);
    set.get('darkglass').obox(f, -2.9, 0.3, -0.92, 2.9, 2.5, -0.88, '#4a5458');
    set.get('darkglass').obox(f, -2.92, 0.3, -0.9, -2.88, 2.5, 0.6, '#4a5458');
    set.get('glow').obox(f, 2.8, 0.4, -0.8, 2.95, 2.3, 0.5, [0.35, 0.33, 0.3]);
    set.get('paint').obox(f, -2.2, 0.45, -0.8, 2.2, 0.52, -0.4, '#6a4e36');
    m.cylinder(-51, Y, 110.5, 0.05, 0.05, 3.2, '#7d8083', 6);
    set.get('paint').box(-51.05, Y + 2.7, 110.2, -50.95, Y + 3.3, 110.8, '#c9a227');
    // Taxistolpar.
    for (let z = 128; z <= 146; z += 6) {
        m.cylinder(-51, Y, z, 0.05, 0.05, 2.8, '#7d8083', 6);
        set.get('glow').box(-51.3, Y + 2.8, z - 0.3, -50.7, Y + 3.15, z + 0.3, [0.6, 0.45, 0.08], { bottom: true });
    }
    for (const z of [100, 140]) addProp(set, { x: -60, z, nx: 1, nz: 0, kind: 'bench' });
    addProp(set, { x: -56, z: 112, nx: 1, nz: 0, kind: 'bin' });
    // Planteringar och flaggstänger.
    for (const z of [97, 147]) {
        set.get('granite').box(-66, Y, z - 2, -62, Y + 0.6, z + 2, PALETTE.granite);
        set.get('matte').box(-65.7, Y + 0.6, z - 1.7, -62.3, Y + 1.1, z + 1.7, '#5d6a3a');
    }
    for (const z of [104, 136]) {
        m.cylinder(-60, Y, z, 0.1, 0.06, 12, '#d8d6d0', 6);
        // Flaggdukarna ritas av gatulivet, utom när det är avstängt.
        if (new URLSearchParams(globalThis.location?.search || '').get('liv') !== 'av') continue;
        const cloth = (a, b, c, d, col, o = 0) => set.get('matte').sheet([-60 + o, Y + a, z + b], [-60 + o, Y + a, z + d], [-60 + o, Y + c, z + d], [-60 + o, Y + c, z + b], col);
        cloth(10.2, 0, 11.8, 2.6, '#3d5a80');
        for (const o of [-0.02, 0.02]) { cloth(10.85, 0, 11.15, 2.6, '#c9a640', o); cloth(10.2, 0.8, 11.8, 1.1, '#c9a640', o * 1.5); }
    }
}

function palace(set) {
    const P = PALACE, col = '#b99a78', h = P.height;
    box(set.get('plaster'), P, -0.3, h, col);
    box(set.get('stone'), P, -0.3, 6, '#8d857a', 0.3);
    box(set.get('plaster'), P, h - 1, h, TRIM, 0.6, { bottom: true });
    box(set.get('plaster'), P, h, h + 1.2, shade(col, 1.1), 0.1);
    hip(set.get('roofmetal'), { x0: P.x0 + 1, x1: P.x1 - 1, z0: P.z0 + 1, z1: P.z1 - 1 }, h + 1, 2.5, 5, COPPER, 0);
    faces(P).forEach((f, i) => {
        const grid = facadeGrid(f.width, 'classic', { bay: 4, window: [1.6, 3], floorHeight: 5, sill: 1 });
        set.facade(f, 0, 6.5, f.width, h - 1.5, col, { wall: 'plaster', grid, seed: 11 + i, pattern: 0, lit: 0.1, w: 0.05 });
        const m = f.width / 2;
        set.get('plaster').obox(f, m - 9, 0, 0, m + 9, h + 2, 1.2, shade(col, 1.08), { back: false, bottom: false });
        for (let u = m - 8; u <= m + 8; u += 4) {
            const [x, y, z] = f(u, 0, 1.6);
            set.get('plaster').cylinder(x, y + 6, z, 0.55, 0.5, h - 7, TRIM, 8, false);
        }
        set.get('plaster').obox(f, m - 9.5, h - 1, 0, m + 9.5, h + 0.2, 2.3, TRIM, { back: false });
        set.get('paint').rect(f, m - 2, 0, m + 2, 5, 1.25, '#2e2620');
        for (const d of [-6, -2, 2, 6]) for (const y of [8, 14]) set.glass(f, m + d - 0.8, y, m + d + 0.8, y + 3.2, 1.25, { seed: u01(d + y + i), threshold: 0.3, bars: 2, frame: TRIM });
    });
}
const u01 = (v) => Math.abs(Math.sin(v * 12.9898) * 43758.5453) % 1;

function park(set) {
    const g = set.get('gravel'), y = Y + 0.02;
    g.floor(88.5, 30, 91.5, 78, y, '#d8ccb8');
    g.floor(52, 52.5, 125, 55.5, y + 0.005, '#d8ccb8');
    set.get('granite').cylinder(90, Y, 54, 5, 5, 0.6, PALETTE.granite, 20);
    set.get('darkglass').cylinder(90, Y + 0.6, 54, 4.5, 4.5, 0.02, '#2c3a3e', 20);
    set.get('granite').cylinder(90, Y + 0.6, 54, 0.8, 0.5, 2.4, PALETTE.granite, 10);
    set.get('metal').cylinder(90, Y + 3, 54, 0.5, 0.2, 2.2, '#4f6b5e', 8);
    for (const [x, z, nx, nz] of [[70, 57, 0, -1], [110, 57, 0, -1], [70, 51, 0, 1], [110, 51, 0, 1], [93, 40, -1, 0], [87, 68, 1, 0]]) addProp(set, { x, z, nx, nz, kind: 'bench' });
}

/** Vinterkronas isblå vepa på ett bygge i staden. */
function rivalBanner(set, b) {
    const d = describeBuilding(b), side = d.sides.find((s) => s.street && s.nz === 1) || d.sides.find((s) => s.street);
    if (!side) return;
    const f = faceFrame(d, side), m = f.width / 2, y0 = 6, y1 = Math.min(d.height - 1, 16);
    set.get('matte').rect(f, m - 5, y0, m + 5, y1, 0.4, '#a9c6d6');
    const w = set.get('matte'), cy = (y0 + y1) / 2;
    w.rect(f, m - 2.5, cy - 2, m + 2.5, cy - 1.2, 0.43, '#f2f5f7');
    for (const u of [-2.5, -0.8, 0.9]) w.tri(f(m + u, cy - 1.2, 0.43), f(m + u + 1.6, cy - 1.2, 0.43), f(m + u + 0.8, cy + (u === -0.8 ? 2 : 1), 0.43), '#f2f5f7');
    for (let u = m - 6; u <= m + 6; u += 3) set.get('metal').obox(f, u - 0.04, 0, 0.3, u + 0.04, y1 + 0.5, 0.38, '#7d8083');
}

/** Enkel bebyggelse bakom husraderna på Södermalm och Kungsholmen. */
function hinterland(set) {
    const rng = makeRng(55);
    const tones = [PALETTE.ochre, PALETTE.lime, PALETTE.sage, '#A39C92', '#8f9498'];
    const put = (x0, z0, x1, z1) => {
        const r = { x0, z0, x1, z1 }, h = 3.2 * (5 + Math.floor(rng() * 2)) + 1, col = tones[Math.floor(rng() * tones.length)];
        for (const f of faces(r, 0)) set.facade(f, 0, 0, f.width, h, col, { wall: 'plaster', grid: facadeGrid(f.width, 'classic'), origin: 0.5, seed: Math.floor(rng() * 90) });
        hip(set.get('roofmetal'), r, h - Y, 3.5, 3.5, PALETTE.roof, 0.2);
    };
    for (let x = -100; x < 220; x += 50) put(x, -400, x + 36, -330);
    for (let x = -500; x < -330; x += 50) { put(x, 215, x + 36, 245); put(x, 100, x + 36, 125); }
}

export function buildLandmarks(library, buildings) {
    const group = new THREE.Group();
    group.name = 'landmarks';
    const add = (name, fn, cast = true) => {
        const set = new MeshBuilder();
        fn(set);
        group.add(set.mesh(library.city, { name, castShadow: cast }));
    };
    add('station', (s) => { station(s); centralplan(s); });
    add('palace', palace);
    add('park', (s) => {
        park(s);
        const rival = buildings.find((b) => b.block === 'ostrakontoren' && b.style === 'modern' && b.x1 - b.x0 > 16);
        if (rival) rivalBanner(s, rival);
    });
    add('hinterland', hinterland, false);
    if (typeof document !== 'undefined') group.add(textSign('CENTRALSTATION', 14, 1.5, STATION.x1 + 6.05, Y + 6.05, 120, 1, 0));
    return group;
}

/** Cityläget: jämn grusyta, stängsel och resterna av en entrétrappa i granit. */
export function addCitylaget(set, lot) {
    const { x0, z0, x1, z1 } = lot, cx = (x0 + x1) / 2;
    set.get('gravel').floor(x0, z0, x1, z1, Y + 0.02, '#d6cfc4');
    set.get('pavement').floor(x0, z1, x1, 155, Y + 0.015, '#a8a49c');
    addSiteFence(set, { x0: x0 + 0.4, x1: x1 - 0.4, z0: z0 + 0.4, z1 }, Y, 2);
    // Vepor i Structons färg på stängslet.
    for (const x of [cx - 16, cx + 12]) set.get('matte').box(x, Y + 0.5, z1 + 0.03, x + 5, Y + 1.7, z1 + 0.06, PALETTE.siteSign);
    // Entrétrappan.
    const g = set.get('granite'), sx = cx - 4, sz = z1 - 2.5;
    for (let i = 0; i < 4; i++) g.box(sx - 3 + i * 0.1, Y, sz - 3, sx + 3 - i * 0.1, Y + 0.18 * (i + 1), sz - i * 0.4, '#8a857e');
    for (const d of [-3.6, 3]) g.box(sx + d, Y, sz - 3, sx + d + 0.6, Y + 1.1, sz - 0.2, PALETTE.granite);
    g.box(sx - 3, Y, sz - 3.6, sx - 1.2, Y + 2.2, sz - 3, '#7d786f');
    g.box(sx + 1.2, Y, sz - 3.6, sx + 3, Y + 1.5, sz - 3, '#7d786f');
    // Rester av grundmurar.
    const rng = makeRng(8);
    for (let i = 0; i < 9; i++) {
        const x = x0 + 4 + rng() * (x1 - x0 - 12), z = z0 + 3 + rng() * 20;
        set.get('concrete').box(x, Y, z, x + 3 + rng() * 5, Y + 0.12 + rng() * 0.2, z + 0.4, '#85817a');
    }
    addSiteSign(set, { x: cx + 6, z: z1 + 0.5, nx: 0, nz: 1, y: Y }, 4.4, 1.8);
}
