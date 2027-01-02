/**
 * Placering av gatumiljön: fler gatuträd, möbler vid entréer, skyltar,
 * busskurer, parkerade bilar och flaggor. Ren logik utan Three.js.
 */

import { makeRng, pick } from '../../city-render/core.js';
import { describeBuilding, groundFloorPlan } from '../../city-render/facade.js';
import { cityBuildings, cityFurniture, solidVolumes } from '../blocks.js';
import { createCollider } from '../collision.js';
import { PALACE, START, groundAt, inside, nearestRoad, places } from '../map.js';
import { LEVEL, planHeight, streetPlan } from '../street-plan.js';
import { laneNetwork } from './lanes.js';
import { PAINTS, TAXI_PAINT, VEHICLES } from './traffic.js';

export const STREET_TREES = 80;
export const PARKED = 40;

const inCity = (x, z) => x > -110 && x < 250 && z > 4 && z < 270;
const dist = (a, x, z) => Math.hypot(a.x - x, a.z - z);

/** Entréer mot gatan: punkt på fasaden och normal ut mot gatan. */
export function entrances(buildings = cityBuildings().city) {
    const out = [];
    for (const raw of buildings) {
        const b = describeBuilding(raw);
        b.sides.forEach((s, i) => {
            if (!s.street) return;
            const width = s.nx ? b.d : b.w, ux = s.nz, uz = -s.nx;
            const door = groundFloorPlan(width, b.style, { street: true, shops: s.shops ?? b.shops, seed: b.seed + i }).cells.find((c) => c.kind === 'door');
            if (!door) return;
            const u = (door.u0 + door.u1) / 2 - width / 2;
            out.push({ x: b.x + (s.nx * b.w) / 2 + ux * u, z: b.z + (s.nz * b.d) / 2 + uz * u, nx: s.nx, nz: s.nz, kind: raw.kind });
        });
    }
    return out;
}

let cached = null;

export function streetLayout() {
    if (cached) return cached;
    const plan = streetPlan(), base = cityFurniture(), net = laneNetwork(), rng = makeRng(1818);
    const solid = solidVolumes(), lots = places('plot').map((p) => p.lot), bays = places().map((p) => p.bay);
    const taken = [...base.lamps, ...base.trees.filter((t) => t.kind === 'street'), ...base.props, ...base.signals].map((p) => ({ x: p.x, z: p.z, r: 1.2 }));
    const onWalk = (x, z) => plan.grid.valueAt(x, z)?.type === 'walk';
    const clear = (x, z, r = 1) => !taken.some((t) => dist(t, x, z) < t.r + r);
    const nearCross = (x, z, pad) => plan.crossings.some((c) => Math.abs((x - c.x) * c.dx + (z - c.z) * c.dz) < pad && Math.abs((x - c.x) * c.dz - (z - c.z) * c.dx) < c.half + 5);
    const claim = (x, z, r) => taken.push({ x, z, r });

    // Busskurer. Kuren på Centralplan finns redan.
    const shelters = [];
    // Kuren står nära kantstenen och de gående passerar bakom den.
    const shelter = (id, cx, cz, fx, fz) => {
        const rx = fz, rz = -fx;
        shelters.push({ id, x: cx + rx * 1.9, z: cz + rz * 1.9, nx: -rx, nz: -rz, y: LEVEL.walk, pole: { x: cx + rx * 0.6 + fx * 4.2, z: cz + rz * 0.6 + fz * 4.2 },
            detour: { x: cx + rx * 2.9, z: cz + rz * 2.9, fx, fz, len: 4, shift: 0.9 } });
        for (const u of [-3, 0, 3]) claim(cx + rx * 2 + fx * u, cz + rz * 2 + fz * u, 3);
    };
    for (const s of net.stops) {
        if (s.built) { claim(s.curb.x + s.rx * 7, s.curb.z + s.rz * 7, 5); continue; }
        shelter(s.id, s.curb.x, s.curb.z, s.fx, s.fz);
    }
    // Kärrtomtens hållplats, utan buss än så länge.
    shelter('karrtomten', 46, -245.5, 1, 0);

    // Skyltar strax efter korsningarna.
    const signs = [];
    for (const l of net.lanes) {
        const r = l.road;
        if (l.from.degree < 3 || !(r.cls === 'main' || r.cls === 'local' || r.cls === 'link')) continue;
        const s = l.from.setback + 3, off = r.halfWidth + 0.5;
        const x = l.from.x + l.fx * s + l.fz * off, z = l.from.z + l.fz * s - l.fx * off;
        if (!onWalk(x, z) || !clear(x, z, 0.8) || bays.some((b) => dist(b, x, z) < 6)) continue;
        if (rng() < 0.35) continue;
        const sign = r.cls === 'local' ? pick(rng, ['speed30', 'speed30', 'noParking']) : r.cls === 'link' ? 'speed50' : pick(rng, ['parking', 'noParking']);
        signs.push({ x, z, nx: -l.fx, nz: -l.fz, y: planHeight(x, z), kind: 'sign', sign });
        claim(x, z, 0.8);
    }

    // Fler gatuträd: längs kajen, Södergatan och i luckor på huvudgatorna.
    const trees = [];
    const lost = base.trees.filter((t) => t.kind === 'street' && shelters.some((s) => dist(s, t.x, t.z) < 4.5)).length;
    const have = base.trees.filter((t) => t.kind === 'street').length;
    const tree = (x, z, y = planHeight(x, z)) => {
        if (have + trees.length >= STREET_TREES + lost || !clear(x, z, 2.5) || nearCross(x, z, 6)) return;
        if (bays.some((b) => dist(b, x, z) < 7) || solid.some((b) => inside(b, x, z, 2.5)) || lots.some((b) => inside(b, x, z, 3))) return;
        if (plan.grid.valueAt(x, z)?.type === 'road' || !groundAt(x, z)) return;
        trees.push({ x, z, kind: 'street', scale: 0.85 + rng() * 0.25, y, seed: Math.floor(rng() * 1e5) });
        claim(x, z, 1.5);
    };
    for (let x = -90; x < 320; x += 20) if (Math.abs(x - 90) > 30) tree(x, 7.2);
    for (let x = -30; x < 100; x += 18) tree(x, -240 + 6.5);

    // Möbler samlade vid entréerna.
    const furniture = [];
    const add = (kind, x, z, nx, nz, r, extra) => {
        if (!onWalk(x, z) || !clear(x, z, r) || nearCross(x, z, 5) || bays.some((b) => dist(b, x, z) < 5)) return false;
        furniture.push({ kind, x, z, nx, nz, y: planHeight(x, z), ...extra });
        claim(x, z, r);
        return true;
    };
    for (const e of entrances()) {
        const hit = nearestRoad(e.x + e.nx * 2, e.z + e.nz * 2), r = hit.road;
        if (hit.distance > r.halfWidth + r.sidewalk + 2) continue;
        const ux = e.nz, uz = -e.nx;
        const depth = hit.distance + 2 - r.halfWidth;
        const side = rng() < 0.5 ? 1 : -1;
        const at = (u, fromCurb) => [e.x + ux * u * side + e.nx * (depth - fromCurb), e.z + uz * u * side + e.nz * (depth - fromCurb)];
        if (r.sidewalk >= 4) {
            const bikes = rng() < 0.55;
            const tries = [3.5, -3.5, 6, -6, 9];
            const placed = tries.find((u) => (bikes ? add('bikes', ...at(u, 1.0), e.nx, e.nz, 1.6, { count: 2 + Math.floor(rng() * 3) }) : add('bench', ...at(u, 1.1), -e.nx, -e.nz, 1.2)));
            if (placed) add('bin', ...at(placed + Math.sign(placed) * 2.8, 0.8), e.nx, e.nz, 0.4) || add('bin', ...at(-placed, 0.8), e.nx, e.nz, 0.4);
            if (rng() < 0.25) add('planter', ...at(-4.5, 1.0), e.nx, e.nz, 0.9);
        } else {
            // Smala trottoarer: smått intill fasaden.
            if (rng() < 0.3) add('bin', ...at(2.4, 0.55), e.nx, e.nz, 0.5);
            if (rng() < 0.3) add('cabinet', ...at(-5, r.sidewalk - 0.3), e.nx, e.nz, 0.7);
            else if (rng() < 0.35) add('bike', ...at(4, r.sidewalk - 0.35), e.nx, e.nz, 1);
        }
    }
    // Cykelparkering och bänkar vid stationen och kajen.
    const put = (kind, x, z, nx, nz, extra) => furniture.push({ kind, x, z, nx, nz, y: planHeight(x, z), ...extra });
    put('bikes', -64, 92.5, 0, 1, { count: 5 });
    put('bikes', -64, 152, 0, -1, { count: 5 });
    put('bin', -53, 150, 1, 0);
    for (let x = -79; x < 310; x += 44) if (Math.abs(x - 90) > 15 && clear(x, 7, 1.5)) { put('bench', x, 7, 0, -1); put('bin', x + 2, 7, 0, -1); }

    // Parkerade bilar längs huvudgatorna och väntande taxi vid stationen.
    const parked = [];
    const park = (x, z, heading, type, extra) => {
        const spec = VEHICLES[type];
        parked.push({ x, z, y: planHeight(x, z), heading, fx: Math.sin(heading), fz: Math.cos(heading), type, v: 0, parked: true, halfLength: spec.halfLength, halfWidth: spec.halfWidth,
            color: type === 'taxi' ? TAXI_PAINT : type === 'van' ? '#c4c4be' : pick(rng, PAINTS), ...extra });
    };
    park(-44.45, 131, Math.PI, 'taxi');
    for (const z of [112, 118.5, 125]) park(-35.55, z, 0, 'taxi');
    const slots = [];
    for (const l of net.lanes) {
        if (l.road.cls !== 'main') continue;
        const off = l.road.halfWidth - 1.05;
        for (let s = l.from.setback + 6; s < l.len + l.from.setback - 5; s += 6.5) {
            const x = l.from.x + l.fx * s + l.fz * off, z = l.from.z + l.fz * s - l.fx * off;
            if (bays.some((b) => dist(b, x, z) < 14) || dist(START, x, z) < 20) continue;
            if (net.stops.some((b) => b.lane === l && Math.abs(s - l.from.setback - b.s) < 26)) continue;
            if (shelters.some((b) => dist(b, x, z) < 16) || parked.some((p) => dist(p, x, z) < 8)) continue;
            if (x > 60 && x < 120 && z > 155 && z < 165) continue;
            if (x < -40 && z > 90 && z < 160) continue;
            slots.push({ x, z, heading: Math.atan2(l.fx, l.fz), k: rng() + (inCity(x, z) ? 0 : 0.6) });
        }
    }
    // Några arbetsbilar i hamnen.
    for (const [x, z] of [[385, 154], [392, 154], [412, 154]]) park(x, z, Math.PI / 2, 'van');
    slots.sort((a, b) => a.k - b.k);
    for (const s of slots) {
        if (parked.length >= PARKED) break;
        const r = rng();
        park(s.x, s.z, s.heading, r < 0.5 ? 'estate' : r < 0.85 ? 'small' : 'van');
    }

    // Flaggor: de två på Centralplan, vid kajen, slottet och i hamnen.
    const top = LEVEL.walk + PALACE.height + 2;
    const flags = [
        { x: -60, y: LEVEL.walk + 11.8, z: 104, kind: 0, pole: 0 }, { x: -60, y: LEVEL.walk + 11.8, z: 136, kind: 0, pole: 0 },
        { x: 78, y: 10, z: 7, kind: 0, pole: 1 }, { x: 102, y: 10, z: 7, kind: 1, pole: 1 },
        { x: 68, y: top + 8, z: -80, kind: 0, pole: 1, base: top },
        { x: 440, y: 10, z: 70, kind: 1, pole: 1 }, { x: 446, y: 10, z: 70, kind: 2, pole: 1 },
        { x: -20, y: 10, z: 7, kind: 2, pole: 1 }
    ];

    cached = { trees, furniture, signs, shelters, parked, flags };
    return cached;
}

/** Lägger till de extra gatuträden i stadens gatumiljö och gör plats för busskurerna. */
export function withStreetTrees(f) {
    const { trees, shelters } = streetLayout();
    const free = (p) => !shelters.some((s) => dist(s, p.x, p.z) < 4.5);
    return { ...f, trees: [...f.trees.filter(free), ...trees], lamps: f.lamps.filter(free) };
}

/** Fasta hinder för spelaren: parkerade bilar och busskurer. */
export function streetObstacles(layout = streetLayout()) {
    const box = (x, z, fx, fz, hl, hw, height, kind) => {
        const ex = Math.abs(fx) * hl + Math.abs(fz) * hw, ez = Math.abs(fz) * hl + Math.abs(fx) * hw;
        return { x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez, height, kind };
    };
    return [
        ...layout.parked.map((p) => box(p.x, p.z, p.fx, p.fz, p.halfLength - 0.1, p.halfWidth - 0.05, 1, 'parked')),
        ...layout.shelters.map((s) => box(s.x - s.nx * 0.3, s.z - s.nz * 0.3, s.nz, -s.nx, 2.1, 0.4, 1, 'shelter'))
    ];
}

/** Lägger till hinder i en befintlig kollisionsvärld, en gång. */
export function addObstacles(collider, boxes = streetObstacles()) {
    if (collider.street) return collider;
    const extra = createCollider(boxes), near = collider.near;
    collider.street = boxes;
    collider.near = (x, z, r) => {
        const more = extra.near(x, z, r);
        return more.length ? near(x, z, r).concat(more) : near(x, z, r);
    };
    return collider;
}
