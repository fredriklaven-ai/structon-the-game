/**
 * Extra detaljer på de befintliga landmärkena: fönster på stationens alla sidor,
 * fler fönsterrader och tak på slottet samt pelare under järnvägsbron.
 */

import { MeshBuilder, frame } from './batch.js';
import { SCALE, makeRng } from './core.js';

function pane(set, f, u, y, w, h, rng, trim) {
    const t = set.get('plaster');
    t.obox(f, u - w / 2 - 0.1, y - 0.1, -0.05, u + w / 2 + 0.1, y + h + 0.1, 0.04, trim, { back: false });
    t.obox(f, u - w / 2 - 0.16, y + h + 0.1, -0.05, u + w / 2 + 0.16, y + h + 0.22, 0.12, trim, { back: false });
    set.glass(f, u - w / 2, y, u + w / 2, y + h, 0.05, { seed: rng(), threshold: rng() + 0.1, bars: 2, frame: trim });
}

function station(set, rng) {
    const ox = -3.6, oz = 61.2;
    const trim = '#d8cfba';
    // Södra och norra gaveln.
    const south = frame(ox, oz - 4.05, -1, 0, 0, -1);
    const north = frame(ox, oz + 4.05, 1, 0, 0, 1);
    for (const [f, sgn] of [[south, -1], [north, 1]]) {
        for (let i = 0; i < 5; i++) {
            const u = sgn * (-2.3 + i * 1.25);
            pane(set, f, u, 1.4, 0.7, 1.5, rng, trim);
            pane(set, f, u, 4.2, 0.65, 1.4, rng, trim);
            pane(set, f, u, 6.6, 0.65, 1.3, rng, trim);
        }
    }
    const east = frame(ox + 3.5, oz, 0, -1, 1, 0);
    for (const u of [-3.4, -2.6, 2.6, 3.4]) {
        pane(set, east, u, 4.2, 0.55, 1.4, rng, trim);
        pane(set, east, u, 6.6, 0.55, 1.3, rng, trim);
    }
    const mid = frame(ox + 3.6, oz, 0, -1, 1, 0);
    for (const u of [-0.7, 0.7]) for (const y of [4.2, 6.6]) pane(set, mid, u, y, 0.7, 1.4, rng, trim);
    // Tak över hallen.
    const roof = set.get('roofmetal');
    roof.box(ox - 3.15, 9.2, oz - 4.1, ox + 3.55, 9.4, oz + 4.1, '#5f8474');
    const x0 = ox - 2.9, x1 = ox + 3.3, z0 = oz - 3.9, z1 = oz + 3.9, y = 9.4, h = 1.6, i = 1.4;
    const c = '#5f8474';
    roof.quad([x0, y, z1], [x1, y, z1], [x1 - i, y + h, z1 - i], [x0 + i, y + h, z1 - i], c);
    roof.quad([x1, y, z1], [x1, y, z0], [x1 - i, y + h, z0 + i], [x1 - i, y + h, z1 - i], c);
    roof.quad([x1, y, z0], [x0, y, z0], [x0 + i, y + h, z0 + i], [x1 - i, y + h, z0 + i], c);
    roof.quad([x0, y, z0], [x0, y, z1], [x0 + i, y + h, z1 - i], [x0 + i, y + h, z0 + i], c);
    roof.floor(x0 + i, z0 + i, x1 - i, z1 - i, y + h, c);
}

function palace(set, rng) {
    const ox = 27.6, oz = 17.45;
    const trim = '#d8cfba';
    const south = frame(ox, oz - 3.5, -1, 0, 0, -1);
    const north = frame(ox, oz + 3.5, 1, 0, 0, 1);
    for (let i = 0; i < 11; i++) {
        const x = 0.4 - 6.2 + (12.4 * i) / 10;
        if (Math.abs(x - 0.4) < 1.6) continue;
        pane(set, south, -x, 1.9, 0.55, 1.1, rng, trim);
        pane(set, north, x, 1.0, 0.55, 1.0, rng, trim);
    }
    const west = frame(ox - 7.0, oz, 0, 1, -1, 0);
    const east = frame(ox + 7.8, oz, 0, -1, 1, 0);
    for (let i = -2; i <= 2; i++) {
        for (const y of [2.0, 5.8]) {
            pane(set, west, i * 1.2, y, 0.55, 0.95, rng, trim);
            pane(set, east, i * 1.2, y, 0.55, 0.95, rng, trim);
        }
    }
    // Gesims och sockel runt huvudkroppen.
    const t = set.get('plaster');
    t.box(ox - 7.15, 7.25, oz - 3.65, ox + 7.95, 7.4, oz - 3.45, trim, { bottom: true });
    t.box(ox - 7.15, 7.25, oz + 3.45, ox + 7.95, 7.4, oz + 3.65, trim, { bottom: true });
    const s = set.get('granite');
    s.box(ox - 7.08, -0.1, oz - 3.58, ox + 7.88, 0.8, oz + 3.58, '#6a665f', { top: false });
    // Flaggstång.
    set.get('metal').cylinder(ox + 0.4, 7.7, oz + 2.55, 0.05, 0.03, 4, '#dddddd', 6);
    const fl = set.get('matte');
    const fx = ox + 0.4, fy = 10.6, fz = oz + 2.55;
    const q = (a, b, c, d, col, o = 0) => fl.sheet([fx + a, fy + b, fz + o], [fx + c, fy + b, fz + o], [fx + c, fy + d, fz + o], [fx + a, fy + d, fz + o], col);
    q(0, 0, 1.6, 1, '#2a5a94');
    for (const o of [0.01, -0.01]) {
        q(0.5, 0, 0.7, 1, '#d8ae38', o);
        q(0, 0.4, 1.6, 0.6, '#d8ae38', o);
    }
}

function railBridge(set, { x, z0, z1, halfWidth }, net) {
    for (let z = z0 + 4; z < z1; z += 9) {
        if (net.onAsphalt(x, z)) continue;
        set.get('stone').box(x - halfWidth, SCALE.waterY - 1, z - 0.5, x + halfWidth, 0.35, z + 0.5, '#6a665f');
    }
}

export function buildLandmarkDetails(library, map) {
    const set = new MeshBuilder();
    const rng = makeRng(55);
    station(set, rng);
    palace(set, rng);
    railBridge(set, map.railBridge, map.network);
    return set.mesh(library.city, { name: 'landmarks' });
}
