/**
 * Procedurella stadshus i verklig skala. Bottenvåningen har riktig geometri;
 * våningarna ovanför får indragna fönster i materialet. Tre detaljnivåer.
 */

import * as THREE from 'three';
import { MeshBuilder, frame, shade } from './batch.js';
import { PALETTE, SCALE, chunkKey, makeRng, pick } from './core.js';
import { describeBuilding, facadeGrid, groundFloorPlan } from './facade.js';
import { SHOP_NAMES, signUv } from './materials.js';
import { lodLevel } from './quality.js';

const SHOP_FRONTS = ['#2a3a31', '#2e3238', '#4a2a26', '#27324a', '#54463a', '#33322e'];
const AWNINGS = ['#6e3430', '#3a5044', '#34425a', '#7d6640', '#3e3e3e'];
const ROOFS = [PALETTE.roof, '#44474a', PALETTE.roof, PALETTE.copper, '#33363a'];

export function faceFrame(b, side) {
    const { nx, nz } = side;
    // u pekar åt höger sett utifrån.
    const ux = nz, uz = -nx;
    const width = nx ? b.d : b.w;
    const f = frame(b.x + (nx * b.w) / 2 - (ux * width) / 2, b.z + (nz * b.d) / 2 - (uz * width) / 2, ux, uz, nx, nz, b.y);
    f.width = width;
    return f;
}

const ledge = (pen, f, u0, y0, u1, y1, depth, color) => pen.obox(f, u0, y0, 0, u1, y1, depth, color, { back: false });

/** Väggfält med ett hål och nisch in till djupet d. */
function opening(pen, f, cu0, cy0, cu1, cy1, u0, y0, u1, y1, d, color) {
    const rc = shade(color, 0.8);
    pen.rect(f, cu0, cy0, cu1, y0, 0, color);
    pen.rect(f, cu0, y1, cu1, cy1, 0, color);
    pen.rect(f, cu0, y0, u0, y1, 0, color);
    pen.rect(f, u1, y0, cu1, y1, 0, color);
    pen.quad(f(u0, y0, 0), f(u0, y0, -d), f(u0, y1, -d), f(u0, y1, 0), rc);
    pen.quad(f(u1, y0, -d), f(u1, y0, 0), f(u1, y1, 0), f(u1, y1, -d), rc);
    pen.quad(f(u0, y1, 0), f(u0, y1, -d), f(u1, y1, -d), f(u1, y1, 0), shade(rc, 0.7));
    pen.quad(f(u0, y0, -d), f(u0, y0, 0), f(u1, y0, 0), f(u1, y0, -d), rc);
}

function context(b) {
    const rng = makeRng(b.seed + 101);
    const { style, color, spec } = b;
    const modern = style === 'modern' || style === 'glass';
    const office = style === 'glass' || (style === 'modern' && !!b.office);
    const darkFrame = modern || (style !== 'wood' && rng() < 0.3);
    const tile = style === 'oldtown' || style === 'wood' || (style === 'brick' && rng() < 0.5);
    return {
        b, style, color, spec, modern, office, darkFrame,
        wall: style === 'glass' ? 'metal' : spec.wall,
        trim: spec.trim,
        frameColor: darkFrame ? (modern ? '#33363a' : pick(rng, ['#3e3329', '#36423a'])) : '#d6d2c8',
        doorColor: pick(rng, ['#4a2e1e', '#2c3a30', '#52302a', '#2a2e36']),
        baseColor: { classic: shade(color, 0.9), oldtown: shade(color, 0.72), brick: '#77736e', modern: '#6e6d6a', glass: '#4a4c4f', wood: color }[style],
        balconies: !office && rng() < spec.balconies,
        stagger: rng() < 0.5,
        fancy: rng() < 0.5,
        striped: rng() < 0.4,
        awning: rng() < 0.45 ? pick(rng, AWNINGS) : null,
        roofKey: tile ? 'rooftile' : 'roofmetal',
        roofColor: tile ? pick(rng, ['#8a5440', '#74493a', '#4f4642']) : pick(rng, ROOFS),
        lit: b.lit || 0,
        clean: !!b.clean
    };
}

function groundFloor(set, c, f, side, si, lod) {
    const { b, style } = c;
    const W = f.width, H = b.groundFloor;
    const base = set.get(c.spec.base);
    const bc = c.baseColor;
    if (side.covered) {
        base.rect(f, 0, -0.2, W, H, 0, bc);
        return;
    }
    const rng = makeRng(b.seed * 13 + si);
    const plan = groundFloorPlan(W, style, { street: side.street, shops: side.shops ?? (side.street ? b.shops : false), seed: b.seed + si });
    const front = pick(rng, SHOP_FRONTS);
    const shop = Math.floor(rng() * SHOP_NAMES.length);
    const top = Math.min(H - 1.0, 3.1);
    const paint = set.get('paint');
    const bars = c.modern ? 1 : style === 'oldtown' || style === 'wood' ? 3 : 2;

    if (lod > 0) {
        base.rect(f, 0, -0.2, W, H, 0, bc);
        if (lod === 2 && !side.street) return;
        for (const cell of plan.cells) {
            const r = rng();
            if (cell.kind === 'shop') set.glass(f, cell.u0 + 0.3, 0.6, cell.u1 - 0.3, top, 0.03, { seed: r, room: 1, threshold: r < 0.8 ? -1 : 0.3, bars: 4, frame: front });
            else {
                const m = (cell.u0 + cell.u1) / 2, hw = Math.min(0.6, (cell.u1 - cell.u0) / 2 - 0.3);
                if (cell.kind === 'door') paint.rect(f, m - hw, 0.1, m + hw, 2.5, 0.03, c.doorColor);
                else set.glass(f, m - hw, 1.1, m + hw, 2.8, 0.03, { seed: r, threshold: r - c.lit, bars, frame: c.frameColor });
            }
        }
        return;
    }

    let signed = 0;
    plan.cells.forEach((cell, i) => {
        const { u0: cu0, u1: cu1 } = cell;
        const bw = cu1 - cu0, m = (cu0 + cu1) / 2;
        const r = rng();
        if (cell.kind === 'shop') {
            const u0 = cu0 + 0.3, u1 = cu1 - 0.3, y0 = 0.6, y1 = top, d = 0.28;
            opening(base, f, cu0, -0.2, cu1, H, u0, y0, u1, y1, d, bc);
            set.glass(f, u0, y0, u1, y1, -d, { seed: r, room: 1, threshold: r < 0.8 ? -1 : 0.3, bars: 4, frame: front });
            ledge(set.get('granite'), f, u0 - 0.05, y0 - 0.08, u1 + 0.05, y0, 0.06, PALETTE.granite);
            // Skyltband.
            const sy = y1 + 0.1, sh = Math.min(0.75, H - sy - 0.18);
            ledge(paint, f, cu0 + 0.15, sy, cu1 - 0.15, sy + sh, 0.08, front);
            const sw = Math.min(sh * 4 - 0.1, bw - 0.5);
            if (signed === 0 || (i % 2 === 0 && rng() < 0.7)) {
                set.get('sign').rect(f, m - sw / 2, sy + sh / 2 - sw / 8, m + sw / 2, sy + sh / 2 + sw / 8, 0.09, '#ffffff', signUv(shop + signed));
                signed++;
            }
            if (c.awning && style !== 'glass') {
                const a = set.get('matte');
                const stripes = c.striped ? Math.max(2, Math.round((u1 - u0) / 0.45)) : 1;
                for (let k = 0; k < stripes; k++) {
                    const s0 = u0 + ((u1 - u0) * k) / stripes, s1 = u0 + ((u1 - u0) * (k + 1)) / stripes;
                    const col = k % 2 ? '#cfc8ba' : c.awning;
                    a.sheet(f(s0, y1 - 0.5, 1.1), f(s1, y1 - 0.5, 1.1), f(s1, y1 + 0.05, 0.05), f(s0, y1 + 0.05, 0.05), col);
                    a.sheet(f(s0, y1 - 0.7, 1.1), f(s1, y1 - 0.7, 1.1), f(s1, y1 - 0.5, 1.1), f(s0, y1 - 0.5, 1.1), col);
                }
            }
        } else if (cell.kind === 'door') {
            const dw = Math.min(style === 'wood' ? 1.1 : 1.5, bw - 0.6);
            const u0 = m - dw / 2, u1 = m + dw / 2, y0 = 0.16, y1 = Math.min(2.8, H - 0.7), d = 0.4;
            opening(base, f, cu0, -0.2, cu1, H, u0, y0, u1, y1, d, bc);
            paint.rect(f, u0, y0, u1, y1, -d, c.doorColor);
            const g = { seed: r, room: 0, threshold: -1, bars: -1 };
            set.glass(f, u0 + 0.18, 1.2, m - 0.08, y1 - 0.25, -d + 0.02, g);
            set.glass(f, m + 0.08, 1.2, u1 - 0.18, y1 - 0.25, -d + 0.02, g);
            paint.rect(f, m - 0.06, 1.0, m + 0.06, 1.15, -d + 0.05, '#a08a58');
            set.get('granite').obox(f, u0 - 0.15, -0.1, -d, u1 + 0.15, 0.2, 0.3, PALETTE.granite, { back: false, bottom: false });
            if (style === 'classic' || style === 'oldtown') {
                const t = set.get('plaster');
                ledge(t, f, u0 - 0.28, y1, u1 + 0.28, y1 + 0.28, 0.16, c.trim);
                ledge(t, f, u0 - 0.2, 0.16, u0, y1, 0.08, c.trim);
                ledge(t, f, u1, 0.16, u1 + 0.2, y1, 0.08, c.trim);
            } else if (side.street) {
                ledge(set.get('metal'), f, u0 - 0.3, y1 + 0.15, u1 + 0.3, y1 + 0.25, 0.8, PALETTE.roof);
            }
            if (side.street && cu1 - u1 > 0.5) ledge(set.get('lamp'), f, u1 + 0.3, 2.2, u1 + 0.42, 2.45, 0.12, [0.5, 0.36, 0.2]);
        } else {
            const ww = Math.min(c.spec.win[0] > 1.5 ? 1.5 : c.spec.win[0], bw - 0.7);
            const u0 = m - ww / 2, u1 = m + ww / 2, y0 = 1.1, y1 = Math.min(1.1 + c.spec.win[1], H - 0.4), d = 0.22;
            opening(base, f, cu0, -0.2, cu1, H, u0, y0, u1, y1, d, bc);
            set.glass(f, u0, y0, u1, y1, -d, { seed: r, room: c.office ? 2 : 0, threshold: r - c.lit, bars, frame: c.frameColor });
            ledge(paint, f, u0 - 0.06, y0 - 0.07, u1 + 0.06, y0, 0.07, c.trim);
        }
    });
    // Sockel i granit.
    if (style !== 'glass' && style !== 'modern') {
        for (const cell of plan.cells) {
            if (cell.kind !== 'door') ledge(set.get('granite'), f, cell.u0, -0.2, cell.u1, 0.45, 0.04, PALETTE.granite);
        }
    }
    if (b.floors > 1 && style !== 'oldtown' && style !== 'wood') ledge(set.get(style === 'classic' ? 'plaster' : 'concrete'), f, -0.08, H - 0.12, W + 0.08, H + 0.12, 0.14, c.trim);
    if (side.street && style !== 'glass') {
        const [x, y, z] = f(W - 0.12, 0, 0.08);
        set.get('metal').cylinder(x, y + 0.1, z, 0.05, 0.05, b.height - 0.3, '#45474a', 5, false);
    }
}

function balcony(set, f, u0, u1, y, lod) {
    const d = 1.1;
    set.get('concrete').obox(f, u0, y - 0.15, 0, u1, y, d, '#9a968f', { back: false });
    const col = '#2a2c2e';
    if (lod > 0) {
        set.get('matte').rect(f, u0, y, u1, y + 1, d, '#4a4c4e');
        return;
    }
    const r = set.get('railing');
    r.railing(f(u0, y, d), f(u1, y, d), 0, 1, col);
    r.railing(f(u0, y, 0), f(u0, y, d), 0, 1, col);
    r.railing(f(u1, y, d), f(u1, y, 0), 0, 1, col);
}

function upperFloors(set, c, f, side, si, lod) {
    const { b, style } = c;
    const W = f.width, G = b.groundFloor, F = b.floorHeight;
    if (b.floors < 2) return;
    const grid = facadeGrid(W, style, { window: b.window, bay: b.bay, bays: b.bays, floorHeight: F });
    const start = side.covered ? Math.max(0, Math.ceil((side.covered - G) / F)) : 0;
    const y0 = Math.min(b.height, G + start * F);
    set.get(c.wall).rect(f, 0, G, W, y0, 0, c.color);
    if (y0 >= b.height - 0.01) return;
    set.facade(f, 0, y0, W, b.height, c.color, {
        wall: c.spec.wall, grid, origin: G, seed: b.seed + si * 7, pattern: c.spec.pattern,
        lit: c.lit, office: c.office, clean: c.clean, darkFrame: c.darkFrame
    });
    if (lod > 1 || !side.street) return;

    if (c.balconies && grid.bay > 2) {
        for (let fl = 1; fl < b.floors - 1; fl++) {
            for (let i = 0; i < grid.bays; i++) {
                if ((i + (c.stagger ? fl : 0)) % 2) continue;
                const m = grid.margin + (i + 0.5) * grid.bay, hw = Math.min(grid.bay / 2 - 0.1, grid.winW / 2 + 0.45);
                balcony(set, f, m - hw, m + hw, G + fl * F + 0.1, lod);
            }
        }
    }
    if (lod > 0) return;
    if (style === 'classic') {
        const t = set.get('plaster');
        if (b.floors > 3) ledge(t, f, -0.05, G + F - 0.08, W + 0.05, G + F + 0.08, 0.1, c.trim);
        for (let fl = 0; fl < b.floors - 1; fl++) {
            if (fl !== 1 && !c.fancy) continue;
            for (let i = 0; i < grid.bays; i++) {
                const m = grid.margin + (i + 0.5) * grid.bay, y = G + fl * F + grid.sill + grid.winH + 0.16;
                ledge(t, f, m - grid.winW / 2 - 0.22, y, m + grid.winW / 2 + 0.22, y + 0.13, 0.14, c.trim);
            }
        }
        if (c.fancy && grid.margin >= 0.45) {
            for (let y = G + 0.3; y < b.height - 0.8; y += 0.6) {
                const w = Math.round(y / 0.6) % 2 ? 0.5 : 0.32;
                t.rect(f, 0, y, w, y + 0.5, 0.02, c.trim);
                t.rect(f, W - w, y, W, y + 0.5, 0.02, c.trim);
            }
        }
    } else if (style === 'modern') {
        for (let fl = 1; fl < b.floors - 1; fl++) ledge(set.get('concrete'), f, 0, G + fl * F - 0.1, W, G + fl * F + 0.1, 0.08, shade(c.color, 0.85));
    } else if (style === 'glass') {
        for (let i = 0; i <= grid.bays; i++) {
            const u = Math.min(W - 0.05, Math.max(0.05, i * grid.bay));
            set.get('metal').obox(f, u - 0.04, G, 0, u + 0.04, b.height, 0.15, '#7d8286', { back: false, top: false, bottom: false });
        }
    }
}

function hipRoof(pen, x0, z0, x1, z1, y, h, inset, color) {
    const ix = Math.min(inset, (x1 - x0) / 2), iz = Math.min(inset, (z1 - z0) / 2);
    const A = [x0, y, z1], B = [x1, y, z1], C = [x1, y, z0], D = [x0, y, z0];
    const a = [x0 + ix, y + h, z1 - iz], bb = [x1 - ix, y + h, z1 - iz], c = [x1 - ix, y + h, z0 + iz], d = [x0 + ix, y + h, z0 + iz];
    pen.quad(A, B, bb, a, color);
    pen.quad(B, C, c, bb, color);
    pen.quad(C, D, d, c, color);
    pen.quad(D, A, a, d, color);
    pen.floor(x0 + ix, z0 + iz, x1 - ix, z1 - iz, y + h, color);
}

function gableRoof(set, c, y, h, lod) {
    const { b } = c;
    const o = 0.3;
    const alongX = b.w >= b.d;
    const f = alongX ? frame(b.x0, b.z, 1, 0, 0, 1) : frame(b.x, b.z1, 0, -1, 1, 0);
    const L = alongX ? b.w : b.d, hw = (alongX ? b.d : b.w) / 2;
    const r = set.get(c.roofKey), e = hw + o, ey = y - (o * h) / hw;
    r.quad(f(-o, ey, e), f(L + o, ey, e), f(L + o, y + h, 0), f(-o, y + h, 0), c.roofColor);
    r.quad(f(L + o, ey, -e), f(-o, ey, -e), f(-o, y + h, 0), f(L + o, y + h, 0), c.roofColor);
    if (lod === 0) {
        const u = set.get('matte');
        u.quad(f(-o, ey, e), f(-o, y + h, 0), f(L + o, y + h, 0), f(L + o, ey, e), '#3a3430');
        u.quad(f(L + o, ey, -e), f(L + o, y + h, 0), f(-o, y + h, 0), f(-o, ey, -e), '#3a3430');
    }
    const g = set.get(c.wall);
    g.tri(f(L, y, hw), f(L, y, -hw), f(L, y + h, 0), c.color);
    g.tri(f(0, y, -hw), f(0, y, hw), f(0, y + h, 0), c.color);
}

function roof(set, c, lod) {
    const { b } = c;
    const { x0, x1, z0, z1 } = b;
    const y = b.y + b.height;
    const rng = makeRng(b.seed + 7);
    const cornice = (out, hgt, key, col) => set.get(key).box(x0 - out, y - hgt, z0 - out, x1 + out, y + 0.05, z1 + out, col, { bottom: lod === 0 });
    const chimneys = (cy, n) => {
        for (let i = 0; i < n; i++) {
            const x = b.x + (rng() - 0.5) * b.w * 0.5, z = b.z + (rng() - 0.5) * b.d * 0.5;
            if (lod > 1) continue;
            set.get('brick').box(x - 0.4, cy - 1.5, z - 0.3, x + 0.4, cy + 2, z + 0.3, '#b0a098');
            if (lod === 0) set.get('metal').box(x - 0.47, cy + 2, z - 0.37, x + 0.47, cy + 2.1, z + 0.37, '#333333');
        }
    };
    const span = Math.min(b.w, b.d);

    if (b.roof === 'mansard') {
        if (lod === 0) cornice(0.18, 0.55, 'plaster', c.trim);
        if (lod < 2) cornice(0.4, 0.24, 'plaster', c.trim);
        const r = set.get('roofmetal');
        hipRoof(r, x0 - 0.2, z0 - 0.2, x1 + 0.2, z1 + 0.2, y + 0.05, 2.6, 1.2, c.roofColor);
        if (lod < 2) {
            b.sides.forEach((side) => {
                if (!side.street) return;
                const f = faceFrame(b, side);
                const n = Math.floor(f.width / 3.4);
                for (let i = 0; i < n; i++) {
                    const m = ((i + 0.5) / n) * f.width, h = b.height;
                    r.obox(f, m - 0.6, h + 0.3, -1.3, m + 0.6, h + 2.0, -0.15, c.roofColor, { back: false, bottom: false });
                    const s = rng();
                    set.glass(f, m - 0.4, h + 0.7, m + 0.4, h + 1.8, -0.13, { seed: s, threshold: s - c.lit, bars: 1 });
                }
            });
        }
        chimneys(y + 1.8, Math.max(1, Math.round(Math.max(b.w, b.d) / 8)));
    } else if (b.roof === 'gable') {
        if (lod < 2) cornice(0.15, 0.25, 'plaster', c.trim);
        const h = Math.min(5, span * 0.4);
        gableRoof(set, c, y + 0.05, h, lod);
        chimneys(y + h * 0.5, 1);
    } else {
        const pen = set.get(c.wall);
        const col = c.style === 'glass' ? c.color : shade(c.color, 0.9);
        set.get('roofdeck').floor(x0, z0, x1, z1, y + 0.02, '#77736e');
        if (lod === 2) return;
        const t = 0.25, ph = 0.7;
        pen.box(x0, y, z1 - t, x1, y + ph, z1, col);
        pen.box(x0, y, z0, x1, y + ph, z0 + t, col);
        pen.box(x0, y, z0 + t, x0 + t, y + ph, z1 - t, col);
        pen.box(x1 - t, y, z0 + t, x1, y + ph, z1 - t, col);
        if (c.style === 'brick') cornice(0.15, 0.3, 'concrete', c.trim);
        if (span > 5) {
            const px = b.x + (rng() - 0.5) * b.w * 0.3, pz = b.z + (rng() - 0.5) * b.d * 0.3;
            set.get('concrete').box(px - 1.4, y, pz - 1.2, px + 1.4, y + 2.4, pz + 1.2, '#85837e');
            if (lod === 0 && px + 2.6 < x1) set.get('metal').box(px + 1.6, y, pz - 0.6, px + 2.5, y + 1.0, pz + 0.6, '#8e9296');
        }
    }
}

/** Lägger ett hus i en MeshBuilder. lod 0 full, 1 förenklad, 2 låda. */
export function addBuilding(set, desc, lod = 0) {
    const b = desc.spec ? desc : describeBuilding(desc);
    const c = context(b);
    b.sides.forEach((side, i) => {
        if (side.covered >= b.height || side.hidden) return;
        const f = faceFrame(b, side);
        if (side.blank) {
            // Brandgavel mot en riven granntomt, med spår av det gamla huset.
            set.get(c.wall === 'metal' ? 'concrete' : 'brick').rect(f, 0, -0.2, f.width, b.height, 0, '#b8aa9c');
            if (lod < 2) {
                const rng = makeRng(b.seed * 7 + i), ghost = Math.min(b.height - 2, 13.8);
                const n = Math.max(1, Math.round(f.width / 5)), w = f.width / n;
                const tones = ['#8f8676', '#857c6e', '#948a78', '#7f7a70', '#8c7d6c'];
                for (let k = 0; k < n; k++) {
                    const u0 = k * w + 0.15, u1 = (k + 1) * w - 0.15;
                    for (let y = 0; y < ghost - 0.5; y += y ? 3.2 : 4.2) {
                        const top = Math.min(ghost, y + (y ? 3.2 : 4.2));
                        if (top >= ghost - 0.5 && rng() < 0.35) break;
                        set.get('plaster').rect(f, u0, y + 0.15, u1, top - 0.15, 0.03, pick(rng, tones));
                        if (rng() < 0.3) set.get('brick').rect(f, (u0 + u1) / 2 - 0.6, y + 0.15, (u0 + u1) / 2 + 0.6, y + 2.2, 0.05, '#9a8c80');
                    }
                }
            }
            return;
        }
        groundFloor(set, c, f, side, i, lod);
        upperFloors(set, c, f, side, i, lod);
    });
    roof(set, c, lod);
    return b;
}

/** Ett fristående hus, till exempel spelarens färdiga bygge. */
export function buildBuilding(library, desc, lod = 0) {
    const set = new MeshBuilder();
    const b = addBuilding(set, desc, lod);
    const mesh = set.mesh(library.city, { name: 'building' });
    mesh.userData.building = b;
    return mesh;
}

/**
 * Hus samlade per ruta om cirka 100 m. Varje ruta byter detaljnivå efter
 * avståndet till kameran. Nivåerna byggs först när de behövs.
 */
export class BuildingField {
    constructor(library, list, { chunk = SCALE.chunk } = {}) {
        this.library = library;
        this.group = new THREE.Group();
        this.group.name = 'buildings';
        this.buildings = list.map((b) => (b.spec ? b : describeBuilding(b)));
        const map = new Map();
        for (const b of this.buildings) {
            const key = chunkKey(b.x, b.z, chunk);
            let ch = map.get(key);
            if (!ch) map.set(key, (ch = { key, list: [], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, levels: [], level: -1 }));
            ch.list.push(b);
            ch.x0 = Math.min(ch.x0, b.x0); ch.x1 = Math.max(ch.x1, b.x1);
            ch.z0 = Math.min(ch.z0, b.z0); ch.z1 = Math.max(ch.z1, b.z1);
        }
        this.chunks = [...map.values()];
    }

    level(ch, lod) {
        if (!ch.levels[lod]) {
            const set = new MeshBuilder();
            for (const b of ch.list) addBuilding(set, b, lod);
            const mesh = set.mesh(this.library.city, { name: `buildings:${ch.key}:${lod}`, castShadow: lod < 2 });
            ch.levels[lod] = mesh;
            this.group.add(mesh);
        }
        return ch.levels[lod];
    }

    /** maxDistance döljer rutor längre bort. */
    update(x, z, q, maxDistance = Infinity) {
        for (const ch of this.chunks) {
            const dx = Math.max(ch.x0 - x, 0, x - ch.x1), dz = Math.max(ch.z0 - z, 0, z - ch.z1);
            const d = Math.hypot(dx, dz);
            const lod = d > maxDistance ? 3 : lodLevel(d, q);
            if (lod === ch.level) continue;
            if (ch.levels[ch.level]) ch.levels[ch.level].visible = false;
            if (lod < 3) this.level(ch, lod).visible = true;
            ch.level = lod;
        }
    }

    dispose() {
        for (const ch of this.chunks) for (const m of ch.levels) m?.geometry.dispose();
        this.group.clear();
    }
}
