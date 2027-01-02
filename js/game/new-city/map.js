/**
 * Frågor mot den nya kartan: vägnät, mark, platser och vägsökning.
 * Ren logik utan Three.js.
 */

import { BLOCKS, CLOCK_TOWER, LAND, MEASURE_ROUTE, NODES, OUTER_VOLUMES, PALACE, PLACES, RAILWAY, ROAD_CLASSES, SEGMENTS, START, STATION } from './map-data.js';

export * from './map-data.js';

export const inside = (r, x, z, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
export const center = (r) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });

/** Segment med upplösta ändpunkter och klassens mått. */
export const ROADS = SEGMENTS.map((s) => {
    const a = NODES[s.a], b = NODES[s.b];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const c = ROAD_CLASSES[s.cls];
    return {
        ...s, x1: a.x, z1: a.z, y1: a.y, x2: b.x, z2: b.z, y2: b.y, len,
        ux: (b.x - a.x) / len, uz: (b.z - a.z) / len,
        halfWidth: c.halfWidth, sidewalk: c.sidewalk, lane: c.lane, speed: c.speed, kind: c.render
    };
});

const links = new Map(Object.keys(NODES).map((id) => [id, []]));
for (const r of ROADS) {
    links.get(r.a).push({ to: r.b, road: r });
    links.get(r.b).push({ to: r.a, road: r });
}
export const linksAt = (id) => links.get(id) || [];

/** Slår ihop raka segment av samma gata till längre sträckor för bilden. */
export function mergedRoads() {
    const out = [];
    for (const r of ROADS) {
        const last = out[out.length - 1];
        if (last && last.name === r.name && last.cls === r.cls && last.x2 === r.x1 && last.z2 === r.z1 && last.ux === r.ux && last.uz === r.uz) {
            Object.assign(last, { x2: r.x2, z2: r.z2, b: r.b, len: last.len + r.len });
        } else out.push({ ...r });
    }
    return out;
}

/** Närmaste punkt på vägnätet. */
export function nearestRoad(x, z) {
    let best = null;
    for (const road of ROADS) {
        const t = Math.max(0, Math.min(road.len, (x - road.x1) * road.ux + (z - road.z1) * road.uz));
        const px = road.x1 + road.ux * t, pz = road.z1 + road.uz * t;
        const d = Math.hypot(x - px, z - pz);
        if (!best || d < best.distance) best = { road, along: t, x: px, z: pz, y: road.y1 + (road.y2 - road.y1) * (t / road.len), distance: d };
    }
    return best;
}

/** Vägbanans höjd. */
export const roadHeight = (x, z) => nearestRoad(x, z).y;

export function landAt(x, z) {
    for (let i = LAND.length - 1; i >= 0; i--) if (inside(LAND[i], x, z)) return LAND[i];
    return null;
}
export const groundAt = (x, z) => landAt(x, z)?.ground || null;

/** Plats för ett plotId, landmarkId eller en platspost ur manuset. */
export function placeFor(ref) {
    const id = typeof ref === 'string' ? ref : ref?.plotId || ref?.landmarkId;
    return id && Object.hasOwn(PLACES, id) ? { id, ...PLACES[id] } : null;
}
export const places = (kind) => Object.keys(PLACES).map(placeFor).filter((p) => !kind || p.kind === kind);

/** Gråmodellens volymer: kvarteren utanför tomterna, landmärken och ytterområden. */
export function greyVolumes() {
    const out = [];
    const lots = places('plot').map((p) => p.lot);
    for (const b of BLOCKS) {
        if (b.kind === 'park') continue;
        const lot = lots.find((l) => inside(b, center(l).x, center(l).z));
        const height = b.kind === 'office' ? 20 : 17;
        if (!lot) out.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, height, kind: b.kind });
        else {
            out.push({ x0: b.x0, z0: b.z0, x1: lot.x0, z1: b.z1, height, kind: b.kind });
            out.push({ x0: lot.x1, z0: b.z0, x1: b.x1, z1: b.z1, height, kind: b.kind });
            out.push({ x0: lot.x0, z0: b.z0, x1: lot.x1, z1: lot.z0, height, kind: b.kind });
        }
    }
    out.push({ ...STATION, kind: 'station' }, { ...CLOCK_TOWER, kind: 'tower' }, { ...PALACE, kind: 'palace' });
    for (const v of OUTER_VOLUMES) out.push({ ...v, kind: 'outer' });
    return out;
}

export const onRailway = (x, z) => inside(RAILWAY, x, z);

/** Körbar yta: körbanan med marginal, eller vägrenen. */
export function drivable(x, z, margin = 0) {
    for (const r of ROADS) {
        const rx = x - r.x1, rz = z - r.z1;
        const t = Math.max(0, Math.min(r.len, rx * r.ux + rz * r.uz));
        const dx = rx - r.ux * t, dz = rz - r.uz * t, lim = r.halfWidth + margin;
        if (dx * dx + dz * dz <= lim * lim) return true;
    }
    return false;
}

/** Kortaste väg längs vägnätet mellan två punkter. */
export function findPath(from, to) {
    const s = nearestRoad(from.x, from.z), g = nearestRoad(to.x, to.z);
    const start = { x: s.x, z: s.z }, goal = { x: g.x, z: g.z };
    let best = s.road === g.road ? { length: Math.abs(s.along - g.along), via: [] } : null;
    const dist = new Map(), prev = new Map(), open = new Set();
    const push = (id, d, p) => {
        if (d < (dist.get(id) ?? Infinity)) { dist.set(id, d); prev.set(id, p); open.add(id); }
    };
    push(s.road.a, s.along, null);
    push(s.road.b, s.road.len - s.along, null);
    while (open.size) {
        let u = null;
        for (const id of open) if (u === null || dist.get(id) < dist.get(u)) u = id;
        open.delete(u);
        for (const { to: v, road } of linksAt(u)) push(v, dist.get(u) + road.len, u);
    }
    for (const [id, tail] of [[g.road.a, g.along], [g.road.b, g.road.len - g.along]]) {
        const length = (dist.get(id) ?? Infinity) + tail;
        if (length < (best?.length ?? Infinity)) {
            const via = [];
            for (let at = id; at; at = prev.get(at)) via.unshift({ x: NODES[at].x, z: NODES[at].z });
            best = { length, via };
        }
    }
    if (!best) return null;
    const points = [];
    for (const p of [start, ...best.via, goal]) {
        const last = points[points.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.01) points.push(p);
    }
    return { points, length: best.length };
}

/** Hela mätsträckan som en punktlista. */
export function measureRoute() {
    const points = [];
    let from = START, length = 0;
    for (const id of MEASURE_ROUTE) {
        const leg = findPath(from, PLACES[id].bay);
        points.push(...(points.length ? leg.points.slice(1) : leg.points));
        length += leg.length;
        from = PLACES[id].bay;
    }
    return { points, length };
}

/** Läge och kurs s meter in på en punktlista. */
export function pointOnPath(points, s) {
    let left = Math.max(0, s);
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (left <= len || i === points.length - 1) {
            const t = len ? Math.min(1, left / len) : 0;
            return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: Math.atan2(b.x - a.x, b.z - a.z) };
        }
        left -= len;
    }
    return { ...points[0], heading: 0 };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Enkel förare som följer en punktlista. Används i tester och vid mätning.
 * Returnerar { throttle, steer, brake } och håller reda på läget i `driver`.
 */
export function createDriver(points, cruise = 12) {
    const cum = [0];
    for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    const length = cum[cum.length - 1];
    const at = (s) => {
        const d = Math.max(0, Math.min(length, s));
        let i = 1;
        while (i < points.length - 1 && cum[i] < d) i++;
        const a = points[i - 1], b = points[i] || a;
        const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };
    const corners = [];
    for (let i = 1; i < points.length - 1; i++) {
        const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
        if (Math.abs(wrap(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z))) > 0.4) corners.push(cum[i]);
    }
    return {
        along: 0,
        length,
        get done() { return this.along >= length - 3; },
        input(car) {
            // Sök framåt efter närmaste punkt på sträckan.
            let best = Infinity, found = this.along;
            for (let s = this.along; s <= Math.min(length, this.along + 25); s += 0.5) {
                const p = at(s), d = Math.hypot(p.x - car.x, p.z - car.z);
                if (d < best) { best = d; found = s; }
            }
            this.along = found;
            const speed = car.speed || 0;
            const target = at(this.along + 5 + Math.max(0, speed) * 0.5);
            const diff = wrap(Math.atan2(target.x - car.x, target.z - car.z) - (car.heading || 0));
            const next = corners.find((c) => c > this.along - 3) ?? Infinity;
            let limit = Math.min(cruise, Math.sqrt(25 + 6 * Math.max(0, next - this.along - 4)), Math.sqrt(4 + 6 * Math.max(0, length - this.along - 2)));
            if (Math.abs(diff) > 0.6) limit = Math.min(limit, 4);
            if (this.done) return { throttle: speed > 0.3 ? -1 : 0, steer: 0, brake: false };
            return { throttle: speed < limit ? 1 : speed > limit + 1.5 ? -1 : 0, steer: Math.max(-1, Math.min(1, diff * 2.5)), brake: false };
        }
    };
}

/** Markhöjd under ett hjul: körbana, upphöjd trottoar eller mark. */
export function surfaceHeight(x, z) {
    let walk = false;
    for (const r of ROADS) {
        const rx = x - r.x1, rz = z - r.z1;
        const along = rx * r.ux + rz * r.uz, across = Math.abs(rx * r.uz - rz * r.ux);
        if (across > r.halfWidth + r.sidewalk) continue;
        const out = Math.max(-along, along - r.len, 0);
        if (out <= r.halfWidth && across <= r.halfWidth) return r.y1 + (r.y2 - r.y1) * Math.max(0, Math.min(1, along / r.len)) + 0.04;
        if (r.kind !== 'rural' && out <= r.halfWidth + r.sidewalk) walk = true;
    }
    return walk ? 0.16 : 0;
}
