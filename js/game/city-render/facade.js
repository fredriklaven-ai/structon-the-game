/**
 * Fasadernas mått och stilar i verklig skala. Ren logik utan Three.js.
 * Varje fasad har tre zoner: bottenvåning, bostadsvåningar och takfot.
 */

import { PALETTE, SCALE, makeRng, pick } from './core.js';

// pattern styr hur fönstren ritas i materialet: 0 klassiskt, 1 gamla stan, 2 modernt, 3 glasfasad, 4 tegel.
export const FACADE_STYLES = {
    classic: {
        pattern: 0, wall: 'plaster', base: 'stone', roof: 'mansard',
        colors: [PALETTE.ochre, PALETTE.lime, PALETTE.sage, '#B89A7E', '#C4B49A', '#A9A294', '#BFA27F'],
        bay: 2.7, win: [1.2, 1.8], sill: 0.85, trim: '#D8D1C2', balconies: 0.25
    },
    oldtown: {
        pattern: 1, wall: 'plaster', base: 'plaster', roof: 'gable',
        colors: [PALETTE.ochre, PALETTE.oxide, '#B98C55', '#A8724F', PALETTE.lime],
        bay: 2.3, win: [1.1, 1.7], sill: 0.9, trim: '#D8D1C2', balconies: 0, groundFloor: 3.6
    },
    brick: {
        pattern: 4, wall: 'brick', base: 'granite', roof: 'gable',
        colors: ['#E6DCD6', '#CDBFB8', '#B5ABA6', '#D9C8B8'],
        bay: 2.8, win: [1.3, 1.8], sill: 0.85, trim: '#BDB5A6', balconies: 0.4
    },
    modern: {
        pattern: 2, wall: 'concrete', base: 'granite', roof: 'flat',
        colors: ['#B9B5AD', '#A3A19C', '#C6BFB2', '#8F8E8B', '#AFA391'],
        bay: 3.0, win: [1.9, 1.7], sill: 0.9, trim: '#55585C', balconies: 0.6
    },
    glass: {
        pattern: 3, wall: 'concrete', base: 'granite', roof: 'flat',
        colors: ['#5D666C', '#6F7376', '#4E565E'],
        bay: 1.6, win: [1.5, 2.4], sill: 0.7, trim: '#55585C', balconies: 0
    },
    wood: {
        pattern: 1, wall: 'wood', base: 'wood', roof: 'gable',
        colors: [PALETTE.falu, PALETTE.falu, '#B49A62', '#8E9484'],
        bay: 2.8, win: [1.1, 1.5], sill: 0.9, trim: '#D8D3C8', balconies: 0, groundFloor: 3.2, shops: false
    }
};

export function buildingHeight(floors, style = 'classic', opts = {}) {
    const spec = FACADE_STYLES[style] || FACADE_STYLES.classic;
    const g = opts.groundFloor ?? spec.groundFloor ?? SCALE.groundFloor;
    const f = opts.floorHeight ?? SCALE.floor;
    return g + Math.max(0, floors - 1) * f;
}

/**
 * Delar en fasad i lika breda fack. Fönstren behåller sin verkliga storlek;
 * bara avståndet mellan dem anpassas efter fasadens bredd.
 */
export function facadeGrid(width, style = 'classic', opts = {}) {
    const spec = FACADE_STYLES[style] || FACADE_STYLES.classic;
    const [winW, winH] = opts.window || spec.win;
    const target = opts.bay || spec.bay;
    const margin = spec.pattern === 3 ? 0 : Math.min(0.5, width * 0.08);
    const usable = Math.max(0.1, width - margin * 2);
    const bays = opts.bays || Math.max(1, Math.round(usable / target));
    const bay = usable / bays;
    return {
        bays,
        bay,
        margin,
        winW: Math.min(winW, Math.max(0.4, bay - (spec.pattern === 3 ? 0.08 : 0.5))),
        winH,
        sill: opts.sill ?? spec.sill,
        floorHeight: opts.floorHeight ?? SCALE.floor
    };
}

/** Bottenvåningens indelning i butiker, entré och fönster. */
export function groundFloorPlan(width, style, { street = true, shops, seed = 1 } = {}) {
    const spec = FACADE_STYLES[style] || FACADE_STYLES.classic;
    const rng = makeRng(seed);
    const withShops = shops ?? (street && spec.shops !== false && (style !== 'oldtown' || rng() < 0.6));
    const target = withShops ? 4.2 : spec.bay;
    const count = Math.max(1, Math.round(width / target));
    const bay = width / count;
    const door = Math.floor(rng() * count);
    const cells = [];
    for (let i = 0; i < count; i++) {
        let kind = withShops ? 'shop' : 'window';
        if (i === door && (count > 1 || !withShops) && (street || !withShops)) kind = 'door';
        cells.push({ kind, u0: i * bay, u1: (i + 1) * bay });
    }
    return { cells, bay, shops: withShops };
}

/**
 * Fyller i en husbeskrivning. Indata: { x0, x1, z0, z1, floors, style, seed }
 * och valfritt y, color, roof, sides, groundFloor, floorHeight, window, bay, lit.
 * sides har ordningen norr, öster, söder, väster: { street, covered, blank }.
 */
export function describeBuilding(b) {
    const style = FACADE_STYLES[b.style] ? b.style : 'classic';
    const spec = FACADE_STYLES[style];
    const seed = b.seed ?? Math.round(b.x0 * 31 + b.z0 * 17);
    const rng = makeRng(seed);
    const floors = Math.max(1, Math.round(b.floors || 5));
    const groundFloor = b.groundFloor ?? spec.groundFloor ?? SCALE.groundFloor;
    const floorHeight = b.floorHeight ?? SCALE.floor;
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    const color = b.color || pick(rng, spec.colors);
    const roof = b.roof || (style === 'brick' && rng() < 0.4 ? 'flat' : spec.roof);
    const sides = (b.sides || [0, 1, 2, 3].map(() => ({ street: true }))).map((s, i) => ({
        nx: [0, 1, 0, -1][i], nz: [1, 0, -1, 0][i], street: false, covered: 0, ...s
    }));
    return {
        ...b, style, spec, seed, floors, groundFloor, floorHeight, w, d, color, roof, sides,
        x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, y: b.y || 0,
        height: buildingHeight(floors, style, { groundFloor, floorHeight })
    };
}
