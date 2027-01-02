/**
 * Stad, vägar och bilkörning mellan fastigheterna.
 * Kartan är en förenklad Stockholms innerstad med vatten kring öarna.
 * Innersta delen kring Centralstationen och Kungliga slottet följer det
 * kända läget: station, spår, Vasagatan, Centralplan, vatten, broar,
 * Gamla stan och slottets massa. Den är inte en inmätningsriktig karta
 * och bygger inte på kartbilder. Inga vapen, ingen strid och ingen
 * brottslighet: bilen används för att ta sig mellan rivningstomter
 * i staden och exploateringsområden utanför.
 */

import { NEW_CITY, canDriveNew, createNewCar, installNewCity } from './new-city/adapter.js';
import { groundAt as newGroundAt } from './new-city/map.js';

export const ROAD_HALF_WIDTH = 5.2;
export const PLOT_REACH = 16;
export const PLOT_GUIDE_REACH = 220;

export const CITY_PLOTS = {
    karrtomten: { x: -17, z: -43, zone: 'city', site: 'demolished', label: 'Rivningstomt', district: 'Södermalm' },
    tegelkanten: { x: -71, z: 69, zone: 'city', site: 'demolished', label: 'Rivningstomt', district: 'Kungsholmen' },
    citylaget: { x: 39, z: 83, zone: 'city', site: 'demolished', label: 'Rivningstomt', district: 'Norrmalm' },
    solbacken: { x: 28, z: 158, zone: 'development', site: 'exploatering', label: 'Exploateringsområde', district: 'Norr om innerstaden', buildOffset: { x: -14, z: 0 } },
    flygstraket: { x: -168, z: 70, zone: 'development', site: 'exploatering', label: 'Exploateringsområde', district: 'Väster om Kungsholmen', buildOffset: { x: 14, z: 0 } },
    hamnlaget: { x: 150, z: 36, zone: 'development', site: 'exploatering', label: 'Exploateringsområde', district: 'Hamnen', buildOffset: { x: -14, z: 0 } }
};

function gridRoads(xs, zs) {
    const roads = [];
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const z0 = Math.min(...zs);
    const z1 = Math.max(...zs);
    for (const z of zs) roads.push({ x1: x0, z1: z, x2: x1, z2: z });
    for (const x of xs) roads.push({ x1: x, z1: z0, x2: x, z2: z1 });
    return roads;
}

export const ROADS = [
    // Norrmalm norr om stationen. x = 6 slutar vid Klaraberg så stationskvarteret blir bredare.
    ...gridRoads([-16, 6, 28, 50, 72, 94], [72, 94]),
    { x1: 28, z1: 50, x2: 28, z2: 72 },
    { x1: 50, z1: 50, x2: 50, z2: 72 },
    { x1: 72, z1: 50, x2: 72, z2: 72 },
    { x1: 94, z1: 50, x2: 94, z2: 72 },
    // Vasagatan väster om Centralstationen, ner mot Centralplan.
    { x1: -16, z1: 44, x2: -16, z2: 72 },
    // Stationsgatan längs stationens södra sida.
    { x1: -16, z1: 50, x2: 94, z2: 50 },
    // Gata öster om stationsplattformarna. Centralbron ligger kvar på x = 10.
    { x1: 22, z1: 44, x2: 22, z2: 72 },
    // Centralplan mot vattnet, fram till bron och plattformsgatan.
    { x1: -16, z1: 44, x2: 22, z2: 44 },
    // Kungsholmen väster om vattnet.
    ...gridRoads([-104, -82, -60], [36, 58, 80]),
    // Gamla stan: kajgata mot slottet och en sydlig gränd. Broarna landar i kajgatan.
    { x1: 10, z1: 6, x2: 10, z2: 27 },
    { x1: -4, z1: 27, x2: 30, z2: 27 },
    { x1: 2, z1: 8, x2: 22, z2: 8 },
    // Södermalm söder om Söderström.
    ...gridRoads([-28, -6, 16, 38], [-32, -54, -76]),
    // Broar mellan öarna.
    { x1: -60, z1: 58, x2: -16, z2: 58 },
    { x1: 10, z1: 44, x2: 10, z2: 27 },
    { x1: -4, z1: 44, x2: -4, z2: 27 },
    { x1: 10, z1: 6, x2: 10, z2: -32 },
    { x1: -82, z1: 36, x2: -38, z2: -32 },
    { x1: -38, z1: -32, x2: -28, z2: -32 },
    // Ytterområden.
    { x1: 28, z1: 94, x2: 28, z2: 158 },
    { x1: -104, z1: 58, x2: -168, z2: 58 },
    { x1: -168, z1: 58, x2: -168, z2: 70 },
    { x1: 94, z1: 72, x2: 150, z2: 72 },
    { x1: 150, z1: 72, x2: 150, z2: 36 }
];

export const LANDMASSES = [
    { id: 'kungsholmen', name: 'Kungsholmen', x: -84, z: 58, rx: 38, rz: 36 },
    { id: 'norrmalm', name: 'Norrmalm–Östermalm', x: 44, z: 74, rx: 80, rz: 40 },
    { id: 'centralplan', name: 'Centralplan', x: -2, z: 48, rx: 26, rz: 11 },
    { id: 'gamla-stan', name: 'Gamla stan', x: 12, z: 15, rx: 30, rz: 16 },
    { id: 'sodermalm', name: 'Södermalm', x: 12, z: -55, rx: 60, rz: 42 },
    { id: 'solbacken', name: 'Solbacken', x: 24, z: 150, rx: 30, rz: 26 },
    { id: 'flygstraket', name: 'Flygstråket', x: -160, z: 56, rx: 28, rz: 24 },
    { id: 'hamnlaget', name: 'Hamnen', x: 148, z: 42, rx: 32, rz: 34 }
];

/** Landmärken i den innersta staden. Läget är ungefärligt, inte inmätt. */
export const LANDMARKS = [
    { id: 'centralstationen', name: 'Centralstationen', x: -3, z: 61, reach: 16 },
    { id: 'vasagatan', name: 'Vasagatan', x: -16, z: 58, reach: 11 },
    { id: 'centralplan', name: 'Centralplan', x: -3, z: 44, reach: 16 },
    { id: 'kungliga-slottet', name: 'Kungliga slottet', x: 29, z: 17.6, reach: 16 },
    { id: 'gamla-stan', name: 'Gamla stan', x: 6, z: 16, reach: 14 }
];

export const CAR_START = { x: 6, z: 72, heading: Math.PI / 2, speed: 0 };

/** Järnvägsbron väster om Vasagatan. Ändarna ligger på land, däcket går över vatten. */
export const RAIL_BRIDGE = { x: -26, z0: -23.5, z1: 48, halfWidth: 1.6 };

// ?stad=ny byter till kartan i verklig skala innan vägnätet byggs.
if (NEW_CITY) installNewCity({ CITY_PLOTS, ROADS, LANDMASSES, LANDMARKS, CAR_START });

export function distToSegment(px, pz, road) {
    const point = nearestPointOnRoad(px, pz, road);
    return Math.hypot(px - point.x, pz - point.z);
}

export function nearestPointOnRoad(px, pz, road) {
    const dx = road.x2 - road.x1;
    const dz = road.z2 - road.z1;
    const len2 = dx * dx + dz * dz || 1;
    let t = ((px - road.x1) * dx + (pz - road.z1) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    return { x: road.x1 + dx * t, z: road.z1 + dz * t, t };
}

export function onRoad(x, z, roads = ROADS) {
    return roads.some((road) => distToSegment(x, z, road) <= ROAD_HALF_WIDTH);
}

export function isLand(x, z) {
    if (NEW_CITY) return !!newGroundAt(x, z);
    return LANDMASSES.some((land) => {
        const nx = (x - land.x) / land.rx;
        const nz = (z - land.z) / land.rz;
        return nx * nx + nz * nz <= 1;
    });
}

export function isWater(x, z) {
    return !isLand(x, z);
}

/** Markhöjd i staden. Gator, broar och tomter ligger plant så vägen inte begravs. */
export function cityGroundHeight(x, z) {
    const hill = Math.sin(x * 0.03) * 1.2 + Math.cos(z * 0.025) * 1.0;
    const raw = isLand(x, z) ? 0.18 + hill * 0.05 : -0.62;
    let nearest = Infinity;
    for (const road of ROADS) nearest = Math.min(nearest, distToSegment(x, z, road));
    for (const site of Object.values(CITY_PLOTS)) {
        nearest = Math.min(nearest, Math.hypot(x - site.x, z - site.z) - 16);
    }
    if (isLand(x, z)) {
        for (const landmark of LANDMARKS) {
            nearest = Math.min(nearest, Math.hypot(x - landmark.x, z - landmark.z) - 10);
        }
    }
    if (nearest <= 8) return 0;
    if (nearest >= 20) return raw;
    return raw * ((nearest - 8) / 12);
}

export function plotSite(plotId) {
    return CITY_PLOTS[plotId] || null;
}

export function onPlotApron(x, z, plotId) {
    const site = plotSite(plotId);
    if (!site) return false;
    return Math.hypot(x - site.x, z - site.z) <= PLOT_REACH;
}

export function canDriveTo(x, z) {
    if (NEW_CITY) return canDriveNew(x, z);
    if (onRoad(x, z)) return true;
    return Object.keys(CITY_PLOTS).some((id) => onPlotApron(x, z, id));
}

export function nearestLandmark(x, z, maxDistance = 16) {
    let best = null;
    let bestDist = maxDistance;
    for (const landmark of LANDMARKS) {
        const dist = Math.hypot(x - landmark.x, z - landmark.z);
        const reach = Math.min(maxDistance, landmark.reach);
        if (dist <= reach && dist <= bestDist) {
            best = { ...landmark, distance: dist };
            bestDist = dist;
        }
    }
    return best;
}

export function plotBuildingPoint(site) {
    if (!site) return null;
    return {
        x: site.x + (site.buildOffset?.x || 0),
        z: site.z + (site.buildOffset?.z || 0)
    };
}

export function nearestPlot(x, z, maxDistance = PLOT_REACH) {
    let best = null;
    let bestDist = maxDistance;
    for (const [id, site] of Object.entries(CITY_PLOTS)) {
        const dist = Math.hypot(x - site.x, z - site.z);
        if (dist <= bestDist) {
            best = { id, ...site, distance: dist };
            bestDist = dist;
        }
    }
    return best;
}

function wrapAngle(angle) {
    let value = angle;
    while (value > Math.PI) value -= Math.PI * 2;
    while (value < -Math.PI) value += Math.PI * 2;
    return value;
}

export function compassName(dx, dz) {
    const bearing = Math.atan2(dx, dz);
    const names = ['norr', 'nordost', 'öster', 'sydost', 'söder', 'sydväst', 'väster', 'nordväst'];
    const index = Math.round(bearing / (Math.PI / 4));
    return names[(index + 8) % 8];
}

export function steerHint(heading, dx, dz) {
    const delta = wrapAngle(Math.atan2(dx, dz) - (heading || 0));
    if (Math.abs(delta) < 0.45) return 'rakt fram';
    if (Math.abs(delta) > 2.45) return 'bakom dig';
    return delta > 0 ? 'åt höger' : 'åt vänster';
}

export function plotGuide(x, z, heading = 0, maxDistance = PLOT_GUIDE_REACH) {
    const plot = nearestPlot(x, z, maxDistance);
    if (!plot) return null;
    const dx = plot.x - x;
    const dz = plot.z - z;
    return {
        ...plot,
        compass: compassName(dx, dz),
        steer: steerHint(heading, dx, dz),
        close: plot.distance <= PLOT_REACH
    };
}

export function createCar(saved) {
    if (NEW_CITY) return createNewCar(saved);
    const start = { ...CAR_START };
    if (!saved) return start;
    const x = Number(saved.x);
    const z = Number(saved.z);
    const heading = Number(saved.heading);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !canDriveTo(x, z)) return start;
    return {
        x,
        z,
        heading: Number.isFinite(heading) ? heading : start.heading,
        speed: 0
    };
}

export function stepCar(car, input, dt) {
    if (NEW_CITY) return { ...stepLegacyCar(car, input, dt), map: 'ny' };
    return stepLegacyCar(car, input, dt);
}

function stepLegacyCar(car, input, dt) {
    const throttle = input?.throttle || 0;
    const steer = input?.steer || 0;
    const brake = !!input?.brake;
    const step = Math.max(0, Math.min(0.05, dt || 0));
    let speed = car.speed || 0;
    speed += throttle * 18 * step;
    if (brake) speed *= Math.max(0, 1 - 4.5 * step);
    speed *= Math.max(0, 1 - 1.1 * step);
    speed = Math.max(-8, Math.min(22, speed));
    if (Math.abs(speed) < 0.04 && !throttle) speed = 0;

    const turn = steer * 1.7 * step * Math.max(0.25, Math.min(1, Math.abs(speed) / 8));
    const heading = (car.heading || 0) + turn * (speed >= 0 ? 1 : -1);
    const nextX = car.x + Math.sin(heading) * speed * step;
    const nextZ = car.z + Math.cos(heading) * speed * step;

    if (canDriveTo(nextX, nextZ)) {
        return { x: nextX, z: nextZ, heading, speed };
    }
    if (canDriveTo(nextX, car.z)) {
        return { x: nextX, z: car.z, heading, speed: speed * 0.4 };
    }
    if (canDriveTo(car.x, nextZ)) {
        return { x: car.x, z: nextZ, heading, speed: speed * 0.4 };
    }
    return { x: car.x, z: car.z, heading, speed: 0 };
}

export function driveInputFromKeys(keys) {
    const throttle = (keys.forward ? 1 : 0) + (keys.back ? -1 : 0);
    const steer = (keys.right ? 1 : 0) + (keys.left ? -1 : 0);
    return { throttle, steer, brake: !!keys.brake };
}

function segmentIntersection(a, b) {
    const rx = a.x2 - a.x1;
    const rz = a.z2 - a.z1;
    const sx = b.x2 - b.x1;
    const sz = b.z2 - b.z1;
    const denom = rx * sz - rz * sx;
    if (Math.abs(denom) < 1e-8) return null;
    const qpx = b.x1 - a.x1;
    const qpz = b.z1 - a.z1;
    const t = (qpx * sz - qpz * sx) / denom;
    const u = (qpx * rz - qpz * rx) / denom;
    if (t < -0.001 || t > 1.001 || u < -0.001 || u > 1.001) return null;
    return { x: a.x1 + t * rx, z: a.z1 + t * rz };
}

function nodeKey(x, z) {
    return `${x.toFixed(2)},${z.toFixed(2)}`;
}

function buildRoadGraph(roads = ROADS) {
    const nodes = [];
    const indexByKey = new Map();
    const addNode = (x, z) => {
        const key = nodeKey(x, z);
        if (indexByKey.has(key)) return indexByKey.get(key);
        const id = nodes.length;
        nodes.push({ x, z, edges: [] });
        indexByKey.set(key, id);
        return id;
    };
    const connect = (a, b) => {
        if (a === b) return;
        const dist = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
        if (dist < 0.05) return;
        nodes[a].edges.push({ to: b, dist });
        nodes[b].edges.push({ to: a, dist });
    };

    for (let i = 0; i < roads.length; i++) {
        const road = roads[i];
        const points = [
            { x: road.x1, z: road.z1, t: 0 },
            { x: road.x2, z: road.z2, t: 1 }
        ];
        for (let j = 0; j < roads.length; j++) {
            if (i === j) continue;
            const hit = segmentIntersection(road, roads[j]);
            if (!hit) continue;
            const along = nearestPointOnRoad(hit.x, hit.z, road);
            points.push({ x: hit.x, z: hit.z, t: along.t });
        }
        points.sort((a, b) => a.t - b.t);
        let prev = null;
        for (const point of points) {
            const id = addNode(point.x, point.z);
            if (prev !== null) connect(prev, id);
            prev = id;
        }
    }
    return nodes;
}

const ROAD_GRAPH = buildRoadGraph();

function nearestGraphNode(x, z, nodes = ROAD_GRAPH) {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < nodes.length; i++) {
        const dist = Math.hypot(nodes[i].x - x, nodes[i].z - z);
        if (dist < bestDist) {
            best = i;
            bestDist = dist;
        }
    }
    return best;
}

function shortestPath(nodes, startId, goalId) {
    const dist = Array(nodes.length).fill(Infinity);
    const prev = Array(nodes.length).fill(-1);
    const used = Array(nodes.length).fill(false);
    dist[startId] = 0;
    for (let step = 0; step < nodes.length; step++) {
        let u = -1;
        let best = Infinity;
        for (let i = 0; i < nodes.length; i++) {
            if (!used[i] && dist[i] < best) {
                best = dist[i];
                u = i;
            }
        }
        if (u < 0 || u === goalId) break;
        used[u] = true;
        for (const edge of nodes[u].edges) {
            const next = dist[u] + edge.dist;
            if (next < dist[edge.to]) {
                dist[edge.to] = next;
                prev[edge.to] = u;
            }
        }
    }
    if (!Number.isFinite(dist[goalId])) return [];
    const path = [];
    for (let at = goalId; at >= 0; at = prev[at]) path.push(nodes[at]);
    return path.reverse();
}

function nearestRoadPoint(x, z, roads = ROADS) {
    let best = null;
    let bestDist = Infinity;
    for (const road of roads) {
        const point = nearestPointOnRoad(x, z, road);
        const dist = Math.hypot(point.x - x, point.z - z);
        if (dist < bestDist) {
            best = point;
            bestDist = dist;
        }
    }
    return best;
}

/** Vägvisning längs innerstadens gatunät, använd av tester och körhjälp. */
export function routeToPlot(from, plotId) {
    const site = plotSite(plotId);
    if (!site) return [];
    const startRoad = nearestRoadPoint(from.x, from.z) || { x: from.x, z: from.z };
    const goalRoad = nearestRoadPoint(site.x, site.z) || { x: site.x, z: site.z };
    const startId = nearestGraphNode(startRoad.x, startRoad.z);
    const goalId = nearestGraphNode(goalRoad.x, goalRoad.z);
    const path = shortestPath(ROAD_GRAPH, startId, goalId);
    const points = [{ x: from.x, z: from.z }];
    const push = (x, z) => {
        const last = points[points.length - 1];
        if (Math.hypot(last.x - x, last.z - z) > 0.4) points.push({ x, z });
    };
    push(startRoad.x, startRoad.z);
    for (const node of path) push(node.x, node.z);
    push(goalRoad.x, goalRoad.z);
    push(site.x, site.z);
    return points;
}

export function steerAlongRoute(car, route, index) {
    if (!route.length) return { input: { throttle: 0, steer: 0, brake: true }, index };
    let i = Math.max(0, Math.min(index, route.length - 1));
    while (i < route.length - 1 && Math.hypot(car.x - route[i].x, car.z - route[i].z) < 3.2) i += 1;
    const target = route[i];
    const dx = target.x - car.x;
    const dz = target.z - car.z;
    const desired = Math.atan2(dx, dz);
    let diff = desired - car.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const dist = Math.hypot(dx, dz);
    return {
        index: i,
        input: {
            throttle: dist < 2.4 && i === route.length - 1 ? 0 : 1,
            steer: Math.max(-1, Math.min(1, diff * 1.8)),
            brake: dist < 2.2 && i === route.length - 1
        }
    };
}
