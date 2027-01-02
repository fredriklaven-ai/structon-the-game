/**
 * Kvartersgenerator för City. Delar kvarteren i fastigheter och ger varje
 * hus en beskrivning som fasaderna i city-render kan bygga.
 * Ren logik utan Three.js.
 */

import { makeRng, overlaps, pick } from '../city-render/core.js';
import { FACADE_STYLES, buildingHeight } from '../city-render/facade.js';
import { createNetwork } from '../city-render/network.js';
import { placeStreetFurniture } from '../city-render/placement.js';
import { BLOCKS, CLOCK_TOWER, OUTER_VOLUMES, PALACE, ROADS, STATION, center, groundAt, inside, mergedRoads, places } from './map.js';
import { LEVEL, planHeight, streetPlan } from './street-plan.js';

/** Karaktär per kvarterstyp. */
export const BLOCK_KINDS = {
    hotel: { styles: ['classic', 'classic', 'classic', 'brick'], floors: [5, 5, 6], width: 30, depth: 16 },
    station: { styles: ['classic', 'classic', 'brick'], floors: [5, 5, 6], width: 30, depth: 16 },
    stone: { styles: ['classic', 'classic', 'classic', 'brick'], floors: [5, 5, 5, 6], width: 30, depth: 15 },
    office: { styles: ['modern', 'modern', 'modern', 'glass', 'brick'], floors: [5, 6, 6, 7], width: 32, depth: 17, office: true },
    housing: { styles: ['brick', 'classic', 'modern', 'classic'], floors: [5, 5, 6], width: 30, depth: 15 }
};

/**
 * Delar en längd i fastigheter om ungefär `target` meter. För att City ska
 * landa på 50–60 huskroppar får en del fastigheter bli bredare än 24 m.
 */
export function splitRow(length, target, rng) {
    let n = Math.max(1, Math.round(length / target));
    while (length / n > target * 1.45) n++;
    while (n > 1 && length / n < 14) n--;
    const w = Array.from({ length: n }, () => 0.9 + rng() * 0.2);
    const sum = w.reduce((a, b) => a + b, 0);
    const out = [];
    let at = 0;
    w.forEach((k, i) => {
        const next = i === n - 1 ? length : at + (k / sum) * length;
        out.push([at, next]);
        at = next;
    });
    return out;
}

function row(out, r, alongX, target, rng) {
    const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
    if (len < 6 || r.x1 - r.x0 < 6 || r.z1 - r.z0 < 6) return;
    for (const [a, b] of splitRow(len, target, rng)) {
        out.push(alongX ? { x0: r.x0 + a, x1: r.x0 + b, z0: r.z0, z1: r.z1 } : { x0: r.x0, x1: r.x1, z0: r.z0 + a, z1: r.z0 + b });
    }
}

/** Fastigheternas fotavtryck i ett kvarter. */
export function blockLots(b, rng, lots = []) {
    const K = BLOCK_KINDS[b.kind];
    const out = [];
    if (!K) return out;
    const d = K.depth, w = K.width;
    const hole = lots.find((l) => overlaps(l, b));
    if (hole) {
        // Grannhusen ramar in tomten med gavlar.
        row(out, { x0: b.x0, x1: hole.x0, z0: b.z0, z1: b.z1 }, false, 32, rng);
        row(out, { x0: hole.x1, x1: b.x1, z0: b.z0, z1: b.z1 }, false, 32, rng);
        row(out, { x0: hole.x0, x1: hole.x1, z0: b.z0, z1: hole.z0 }, true, 26, rng);
    } else if (b.edge === 'south') row(out, b, true, w + 14, rng);
    else if (b.edge === 'west') row(out, b, false, w + 14, rng);
    else if (b.edge === 'south-east') {
        row(out, { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z0 + d }, true, w + 14, rng);
        row(out, { x0: b.x1 - d, x1: b.x1, z0: b.z0 + d, z1: b.z1 }, false, w + 14, rng);
    } else {
        row(out, { x0: b.x0, x1: b.x1, z0: b.z1 - d, z1: b.z1 }, true, w, rng);
        row(out, { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z0 + d }, true, w, rng);
        row(out, { x0: b.x0, x1: b.x0 + d, z0: b.z0 + d, z1: b.z1 - d }, false, w, rng);
        row(out, { x0: b.x1 - d, x1: b.x1, z0: b.z0 + d, z1: b.z1 - d }, false, w, rng);
    }
    return out;
}

const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]];

function facesStreet(x, z, nx, nz) {
    for (const dist of [2, 6, 10]) {
        const px = x + nx * dist, pz = z + nz * dist;
        for (const r of ROADS) {
            const rx = px - r.x1, rz = pz - r.z1, t = rx * r.ux + rz * r.uz;
            if (t > -4 && t < r.len + 4 && Math.abs(rx * r.uz - rz * r.ux) < r.halfWidth + r.sidewalk + 1) return true;
        }
    }
    return false;
}

/** Fyller i vilka sidor som vetter mot gata, granne eller en tom tomt. */
function assignSides(list, lots) {
    for (const b of list) {
        const c = center(b), hw = (b.x1 - b.x0) / 2, hd = (b.z1 - b.z0) / 2;
        b.sides = SIDES.map(([nx, nz]) => {
            const fx = c.x + nx * hw, fz = c.z + nz * hd;
            const len = nx ? hd : hw;
            const probes = [-0.8, 0, 0.8].map((k) => [fx + nx * 0.5 + Math.abs(nz) * len * k, fz + nz * 0.5 + Math.abs(nx) * len * k]);
            const hits = probes.map(([x, z]) => list.find((o) => o !== b && inside(o, x, z)));
            if (hits.every(Boolean)) return { covered: Math.min(...hits.map((o) => o.height)) };
            if (lots.some((l) => probes.some(([x, z]) => inside(l, x, z, 0.5)))) return { blank: true };
            return { street: facesStreet(fx, fz, nx, nz) };
        });
    }
    return list;
}

function describe(r, K, rng, prev, extra) {
    const style = pick(rng, K.styles);
    const colors = FACADE_STYLES[style].colors.filter((c) => c !== prev?.color);
    const floors = pick(rng, K.floors);
    const b = { ...r, style, floors, color: pick(rng, colors), seed: Math.floor(rng() * 1e6), ...extra };
    if (K.office) {
        b.office = true;
        b.roof = 'flat';
        if (style === 'modern') Object.assign(b, { window: [2.4, 1.6], bay: 3.2 });
    }
    if (b.kind === 'hotel' && style === 'classic') b.groundFloor = 4.5;
    b.height = buildingHeight(floors, style, b);
    return b;
}

/** Alla hus i City. */
export function generateCity(seed = 1890) {
    const rng = makeRng(seed);
    const lots = places('plot').map((p) => p.lot);
    const out = [];
    for (const block of BLOCKS) {
        let prev = null;
        for (const r of blockLots(block, rng, lots)) {
            prev = describe(r, BLOCK_KINDS[block.kind], rng, prev, { block: block.id, kind: block.kind, y: LEVEL.walk });
            out.push(prev);
        }
    }
    return assignSides(out, lots);
}

/** Enkel bebyggelse utanför City, uppdelad i hus. */
export function generateOuter(seed = 77) {
    const rng = makeRng(seed), out = [];
    for (const v of OUTER_VOLUMES) {
        const w = v.x1 - v.x0, d = v.z1 - v.z0, parts = [];
        const target = v.style === 'oldtown' ? 14 : v.z1 > 80 && v.x0 > 300 ? 45 : 26;
        if (v.style === 'wood') parts.push({ x0: v.x0, x1: v.x1, z0: v.z0, z1: v.z1 });
        else row(parts, v, w >= d, target, rng);
        for (const r of parts) {
            const floors = v.style === 'wood' ? 2 : Math.max(2, Math.round((v.height - 4) / 3.2) + 1);
            const b = { ...r, style: v.style, floors, seed: Math.floor(rng() * 1e6), kind: 'outer', id: v.id };
            if (v.x0 > 300) Object.assign(b, { shops: false, roof: 'gable' });
            b.height = buildingHeight(floors, v.style);
            b.y = planHeight((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
            out.push(b);
        }
    }
    return assignSides(out, []);
}

let cache = null;
export function cityBuildings() {
    return (cache ||= { city: generateCity(), outer: generateOuter() });
}

/** Fasta volymer för kollision och kamera. */
export function solidVolumes() {
    const { city, outer } = cityBuildings();
    return [...city, ...outer, { ...STATION, kind: 'station' }, { ...CLOCK_TOWER, kind: 'tower' }, { ...PALACE, kind: 'palace' }];
}

export function createStreetNetwork() {
    return createNetwork(mergedRoads().map((r) => ({ x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, halfWidth: r.halfWidth, sidewalk: r.sidewalk, kind: r.kind, cls: r.cls, name: r.name })));
}

/**
 * Grundläggande gatumiljö: lyktor, signaler vid kartans två signalkorsningar
 * och träd i parken, längs huvudgatorna och i skogen. Möbleringen kommer senare.
 */
export function cityFurniture(network = createStreetNetwork()) {
    const plan = streetPlan();
    const solid = solidVolumes(), lots = places('plot').map((p) => p.lot), stops = places().map((p) => p.bay);
    const inCity = (x, z) => x > -110 && x < 250 && z > 4 && z < 270;
    const built = (x, z) => solid.some((b) => inside(b, x, z));
    const onWalk = (x, z) => plan.grid.valueAt(x, z)?.type === 'walk';
    const free = (x, z) => onWalk(x, z) && !stops.some((s) => Math.hypot(s.x - x, s.z - z) < 7)
        && !plan.crossings.some((c) => Math.hypot(c.x - x, c.z - z) < c.half + 3);

    const signals = [], props = [];
    for (const c of plan.crossings) {
        // Till höger för trafiken in mot korsningen, med framsidan mot den.
        const rx = -c.dz, rz = c.dx, along = c.signal ? 2.8 : 2.2, off = c.half + 0.5;
        const p = { x: c.x + c.dx * along + rx * off, z: c.z + c.dz * along + rz * off, nx: c.dx, nz: c.dz, y: LEVEL.walk };
        if (c.signal) signals.push({ ...p, green: c.dx !== 0 });
        else props.push({ ...p, kind: 'crossing' });
    }

    const f = placeStreetFurniture({ ...network, crossings: () => [] }, { treeChance: 0, free });
    const lamps = f.lamps.filter((l, i) => inCity(l.x, l.z) || i % 2 === 0).map((l) => ({ ...l, y: planHeight(l.x, l.z) }));

    const rng = makeRng(31), trees = [];
    const seed = () => Math.floor(rng() * 1e5);
    // Gatuträd längs huvudgatorna i City.
    for (const { road: r, a, b } of plan.spans) {
        if (r.cls !== 'main') continue;
        for (let s = a + 10; s < b - 8; s += 16) {
            for (const side of [-1, 1]) {
                const off = side * (r.halfWidth + 1);
                const x = r.x1 + r.ux * s - r.uz * off, z = r.z1 + r.uz * s + r.ux * off;
                if (!inCity(x, z) || z < 20 || !free(x, z) || lamps.some((l) => Math.hypot(l.x - x, l.z - z) < 3)) continue;
                // Fri sikt mot Cityläget och stationens entré.
                if ((x > 62 && x < 118 && z > 150 && z < 165) || (x < -40 && z > 88 && z < 160)) continue;
                trees.push({ x, z, kind: 'street', scale: 0.9 + rng() * 0.25, y: LEVEL.walk, seed: seed() });
            }
        }
    }
    const tree = (x, z, kind, scale) => {
        if (!groundAt(x, z) || groundAt(x, z) === 'gravel' || network.distance(x, z) < 7) return;
        if (built(x, z) || solid.some((o) => inside(o, x, z, 4)) || lots.some((l) => inside(l, x, z, 5))) return;
        trees.push({ x, z, kind, scale, y: planHeight(x, z), seed: seed() });
    };
    // Parken lämnar siktlinjen mot vattnet öppen.
    for (let i = 0; i < 60 && trees.filter((t) => t.kind === 'park').length < 24; i++) {
        const x = 56 + rng() * 65, z = 34 + rng() * 40;
        if (Math.abs(x - 90) > 7 && Math.abs(z - 54) > 5 && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < 6)) tree(x, z, 'park', 1.1 + rng() * 0.5);
    }
    for (let z = 36; z < 86; z += 12) tree(-62, z, 'park', 1.2);
    for (let i = 0; i < 220; i++) tree(50 + rng() * 180, 306 + rng() * 180, 'pine', 0.9 + rng() * 0.6);
    for (let i = 0; i < 40; i++) tree(-790 + rng() * 190, 80 + rng() * 190, 'pine', 0.8 + rng() * 0.5);
    return { lamps, trees, props, signals };
}
