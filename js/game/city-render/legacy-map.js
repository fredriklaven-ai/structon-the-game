/**
 * Översätter den nuvarande, kompakta staden i city.js till den kartdata
 * som renderingen läser. Det här är den enda modulen i city-render som
 * känner till city.js. Spelreglerna påverkas inte.
 */

import { CITY_PLOTS, LANDMASSES, RAIL_BRIDGE, ROADS, plotBuildingPoint } from '../city.js';
import { makeRng, overlaps, insideRect } from './core.js';
import { buildingHeight } from './facade.js';
import { asphaltDistance, createNetwork, isUrbanStreet, roadPoint } from './network.js';
import { placeStreetFurniture } from './placement.js';

// Körbanan ritas något smalare än den körbara ytan så att husen får plats.
const HALF = 4.8;
const WALK = 1.5;
const SETBACK = HALF + WALK + 0.15;
const URBAN = ['kungsholmen', 'norrmalm', 'centralplan', 'gamla-stan', 'sodermalm'];

const RESERVED = [
    { id: 'station', x0: -11, x1: 16.5, z0: 54, z1: 68 },
    { id: 'palace', x0: 15.5, x1: 40, z0: 12.5, z1: 22.5 },
    { id: 'rail', x0: RAIL_BRIDGE.x - 3, x1: RAIL_BRIDGE.x + 3, z0: RAIL_BRIDGE.z0 - 3, z1: RAIL_BRIDGE.z1 + 3 },
    ...Object.entries(CITY_PLOTS).map(([id, site]) => {
        const p = plotBuildingPoint(site);
        const city = site.site === 'demolished';
        const rx = city ? 6 : 17, rz = city ? 6 : 14;
        return { id, x0: Math.min(site.x, p.x) - rx, x1: Math.max(site.x, p.x) + rx, z0: site.z - rz, z1: site.z + rz };
    })
];
const isReserved = (r, gap = 0) => RESERVED.some((o) => overlaps(r, o, gap));

function landAt(x, z) {
    return LANDMASSES.find((l) => ((x - l.x) / l.rx) ** 2 + ((z - l.z) / l.rz) ** 2 <= 1) || null;
}

function classify(road) {
    const len = Math.hypot(road.x2 - road.x1, road.z2 - road.z1);
    const n = Math.max(4, Math.ceil(len / 2));
    let wet = 0;
    for (let i = 0; i <= n; i++) if (!landAt(road.x1 + ((road.x2 - road.x1) * i) / n, road.z1 + ((road.z2 - road.z1) * i) / n)) wet++;
    const a = landAt(road.x1, road.z1), b = landAt(road.x2, road.z2);
    const mid = landAt((road.x1 + road.x2) / 2, (road.z1 + road.z2) / 2);
    const land = (mid || a || b)?.id || 'norrmalm';
    const bridge = wet / (n + 1) > 0.3 || (a && b && a.id !== b.id && !mid);
    const leaves = a && b && URBAN.includes(a.id) !== URBAN.includes(b.id);
    let kind = 'street';
    if (bridge) kind = 'bridge';
    else if (leaves || !URBAN.includes(land)) kind = 'rural';
    else if (land === 'gamla-stan') kind = 'alley';
    return { ...road, kind, land, halfWidth: HALF, sidewalk: kind === 'rural' ? 1.2 : WALK };
}

const BLOCK_MARGIN = { norrmalm: 11, kungsholmen: 10, sodermalm: 10 };
const CHANNELS = [
    { x0: -60, x1: -30, z0: -200, z1: 200 },
    { x0: -60, x1: 200, z0: -17, z1: 56 },
    { x0: -60, x1: -22, z0: 56, z1: 200 },
    { x0: -200, x1: 200, z0: -17, z1: 20 }
];

const DISTRICTS = {
    norrmalm: { floors: [4, 5], width: [9, 14], depth: [7, 11], styles: ['classic', 'modern', 'classic', 'glass', 'brick', 'classic', 'modern'] },
    kungsholmen: { floors: [4, 5], width: [9, 14], depth: [6, 10], styles: ['brick', 'classic', 'modern', 'classic'] },
    sodermalm: { floors: [4, 5], width: [9, 14], depth: [6, 10], styles: ['classic', 'brick', 'classic', 'modern', 'classic'] },
    'gamla-stan': { floors: [3, 4], width: [4, 5.5], depth: [4, 7], styles: ['oldtown'] }
};

export function createLegacyMap() {
    const network = createNetwork(ROADS.map(classify));

    const computeLand = (x, z) => {
        const l = landAt(x, z);
        if (l) return l.id;
        const channel = CHANNELS.some((c) => insideRect(c, x, z));
        for (const road of network.roadsNear(x, z)) {
            if (road.kind === 'bridge') continue;
            const d = asphaltDistance(x, z, road);
            if (d <= 2.6) return road.land;
            // Rutnätet når utanför öarna. Marken byggs ut så att en husrad ryms.
            if (!channel && road.kind === 'street' && road.len > 15 && d <= (BLOCK_MARGIN[road.land] || 0)) return road.land;
        }
        return null;
    };
    const cache = new Map();
    const land = (x, z) => {
        const ix = Math.round(x * 2), iz = Math.round(z * 2);
        const key = (ix + 2000) * 8192 + iz + 2000;
        let id = cache.get(key);
        if (id === undefined) cache.set(key, (id = computeLand(ix / 2, iz / 2)));
        return id;
    };

    const sites = Object.values(CITY_PLOTS).filter((s) => s.site === 'demolished');
    const groundAt = (x, z) => {
        const id = land(x, z);
        if (!id) return null;
        if (id === 'gamla-stan') return 'cobble';
        if (id === 'hamnlaget') return 'concrete';
        if (!URBAN.includes(id)) return 'grass';
        if (sites.some((s) => Math.abs(s.x - x) < 5 && Math.abs(s.z - z) < 5)) return 'gravel';
        if (id !== 'centralplan' && network.distance(x, z) > 9 && !isReserved({ x0: x, x1: x, z0: z, z1: z })) return 'park';
        return 'pavement';
    };

    const buildings = layoutBuildings(network, land);
    const furniture = placeStreetFurniture(network, { lampSpacing: 20, treeChance: 0.22 });

    const rng = makeRng(12);
    for (const l of LANDMASSES) {
        if (l.id === 'centralplan' || l.id === 'gamla-stan' || l.id === 'hamnlaget') continue;
        const urban = URBAN.includes(l.id);
        const attempts = Math.round((l.rx * l.rz) / (urban ? 9 : 4));
        for (let i = 0; i < attempts; i++) {
            const ang = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.95;
            const x = l.x + Math.cos(ang) * l.rx * r, z = l.z + Math.sin(ang) * l.rz * r;
            if (isReserved({ x0: x - 1, x1: x + 1, z0: z - 1, z1: z + 1 }, 1)) continue;
            if (buildings.some((b) => insideRect(b, x, z, 2.5))) continue;
            if (network.distance(x, z) < (urban ? 4 : 5)) continue;
            if (furniture.trees.some((t) => Math.hypot(t.x - x, t.z - z) < (urban ? 5 : 3.8))) continue;
            furniture.trees.push({ x, z, scale: 1 + rng() * 0.5, kind: !urban && rng() < 0.6 ? 'pine' : 'park', seed: Math.floor(rng() * 1e5) });
        }
    }

    return {
        network,
        bounds: { x0: -200, x1: 192, z0: -112, z1: 188 },
        groundAt,
        buildings,
        furniture,
        blockers: [
            { x0: -9.5, x1: 0.2, z0: 57, z1: 65.5, height: 15 },
            { x0: 16, x1: 37.5, z0: 13.5, z1: 21.5, height: 8 }
        ],
        backdrop: { x: -10, z: 40, radius: 430 },
        railBridge: RAIL_BRIDGE
    };
}

function samples(r, step = 2) {
    const pts = [];
    const nx = Math.max(1, Math.ceil((r.x1 - r.x0) / step)), nz = Math.max(1, Math.ceil((r.z1 - r.z0) / step));
    for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) pts.push([r.x0 + ((r.x1 - r.x0) * i) / nx, r.z0 + ((r.z1 - r.z0) * k) / nz]);
    return pts;
}

function layoutBuildings(net, land) {
    const rng = makeRng(1907);
    const lots = [];
    const lerp = ([a, b]) => a + (b - a) * rng();
    const clearance = SETBACK - HALF - 0.02;
    const fits = (r) => {
        if (isReserved(r) || lots.some((l) => overlaps(r, l, -0.01))) return false;
        const m = 0.6;
        for (const [x, z] of [[r.x0 - m, r.z0 - m], [r.x1 + m, r.z0 - m], [r.x0 - m, r.z1 + m], [r.x1 + m, r.z1 + m]]) if (!land(x, z)) return false;
        return samples(r).every(([x, z]) => net.distance(x, z) >= clearance && URBAN.includes(land(x, z)));
    };
    const add = (r, district) => {
        const spec = DISTRICTS[district];
        const i = lots.length;
        const cx = (r.x0 + r.x1) / 2;
        const styles = district === 'norrmalm' && cx > 62 ? DISTRICTS.sodermalm.styles : spec.styles;
        const style = styles[(i + Math.floor(rng() * 2)) % styles.length];
        let floors = spec.floors[0] + Math.floor(rng() * (spec.floors[1] - spec.floors[0] + 1));
        if (style === 'glass') floors += 1;
        if (style !== 'oldtown' && Math.min(r.x1 - r.x0, r.z1 - r.z0) < 6) floors = Math.min(floors, 3);
        lots.push({ ...r, district, style, floors, height: buildingHeight(floors, style), seed: i * 7 + 3, office: district === 'norrmalm' && cx < 62 });
    };

    for (const road of net.roads) {
        const spec = DISTRICTS[road.land];
        if (!spec || !isUrbanStreet(road) || road.kind === 'alley') continue;
        if (Math.abs(road.ux) < 0.99 && Math.abs(road.uz) < 0.99) continue;
        for (const side of [-1, 1]) {
            let s = -road.ext0 - 6;
            const end = road.len + road.ext1 + 6;
            let width = lerp(spec.width), depth = lerp(spec.depth);
            while (s < end - 4.5) {
                let placed = null;
                search: for (const w of [width, width * 0.75, 6.5, 4.6]) {
                    if (s + w > end) continue;
                    for (const d of [depth, depth * 0.75, 5.5, 4.4]) {
                        const a = roadPoint(road, s, side * SETBACK), b = roadPoint(road, s + w, side * (SETBACK + d));
                        const r = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
                        if (fits(r)) { placed = { r, w }; break search; }
                    }
                }
                if (placed) {
                    add(placed.r, road.land);
                    s += placed.w;
                    width = lerp(spec.width);
                    depth = lerp(spec.depth);
                } else s += 0.5;
            }
        }
    }

    // Gamla stans trånga husrader väster om gatan.
    for (const [x0, x1, z0, z1] of [[-1.2, 3.4, 14.6, 20.4], [-5.6, -1.2, 14.6, 20.4], [-10, -5.6, 13, 20.4], [-14, -10, 12, 18.5], [-5.6, -1.2, 8.5, 14.6], [-10, -5.6, 7.5, 13]]) {
        const r = { x0, x1, z0, z1 };
        if (isReserved(r) || lots.some((l) => overlaps(r, l, -0.01))) continue;
        if (samples(r).some(([x, z]) => net.distance(x, z) < 1.2)) continue;
        add(r, 'gamla-stan');
    }

    for (const l of LANDMASSES) {
        const spec = DISTRICTS[l.id];
        if (!spec || l.id === 'gamla-stan') continue;
        for (let x = l.x - l.rx; x < l.x + l.rx; x += 3) {
            for (let z = l.z - l.rz; z < l.z + l.rz; z += 3) {
                const r = { x0: x, x1: x + lerp(spec.width), z0: z, z1: z + lerp(spec.depth) };
                if (lots.some((o) => overlaps(r, o, 1.5)) || rng() < 0.35) continue;
                if (fits(r)) add(r, l.id);
            }
        }
    }

    for (const lot of lots) {
        const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
        lot.sides = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([nx, nz]) => {
            const fx = cx + (nx * (lot.x1 - lot.x0)) / 2, fz = cz + (nz * (lot.z1 - lot.z0)) / 2;
            const probe = { x0: fx + nx * 0.3 - 0.05, x1: fx + nx * 0.3 + 0.05, z0: fz + nz * 0.3 - 0.05, z1: fz + nz * 0.3 + 0.05 };
            // Sidan räknas som täckt bara om grannen täcker hela bredden.
            const n = lots.find((o) => o !== lot && overlaps(probe, o) && (nx ? o.z0 <= lot.z0 + 0.05 && o.z1 >= lot.z1 - 0.05 : o.x0 <= lot.x0 + 0.05 && o.x1 >= lot.x1 - 0.05));
            return { street: net.distance(fx, fz) < 3, covered: n ? n.height : 0 };
        });
    }
    return lots;
}
