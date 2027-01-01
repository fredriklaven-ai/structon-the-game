/**
 * Stad, vägar och bilkörning mellan fastigheterna.
 * Inga vapen, ingen strid och ingen brottslighet: bilen används för att ta sig
 * mellan rivningstomter i staden och exploateringsområden utanför.
 */

export const ROAD_HALF_WIDTH = 5.2;
export const PLOT_REACH = 16;

export const CITY_PLOTS = {
    karrtomten: { x: -60, z: 20, zone: 'city', site: 'demolished', label: 'Rivningstomt' },
    tegelkanten: { x: 20, z: 20, zone: 'city', site: 'demolished', label: 'Rivningstomt' },
    citylaget: { x: 60, z: -60, zone: 'city', site: 'demolished', label: 'Rivningstomt' },
    solbacken: { x: 20, z: 150, zone: 'development', site: 'exploatering', label: 'Exploateringsområde' },
    flygstraket: { x: 190, z: 20, zone: 'development', site: 'exploatering', label: 'Exploateringsområde' },
    hamnlaget: { x: 150, z: -140, zone: 'development', site: 'exploatering', label: 'Exploateringsområde' }
};

export const ROADS = [
    { x1: -100, z1: -80, x2: 100, z2: -80 },
    { x1: -100, z1: -40, x2: 100, z2: -40 },
    { x1: -100, z1: 0, x2: 100, z2: 0 },
    { x1: -100, z1: 40, x2: 100, z2: 40 },
    { x1: -100, z1: 80, x2: 100, z2: 80 },
    { x1: -80, z1: -100, x2: -80, z2: 100 },
    { x1: -40, z1: -100, x2: -40, z2: 100 },
    { x1: 0, z1: -100, x2: 0, z2: 100 },
    { x1: 40, z1: -100, x2: 40, z2: 100 },
    { x1: 80, z1: -100, x2: 80, z2: 100 },
    { x1: 0, z1: 80, x2: 0, z2: 150 },
    { x1: 0, z1: 150, x2: 20, z2: 150 },
    { x1: 80, z1: 0, x2: 190, z2: 0 },
    { x1: 190, z1: 0, x2: 190, z2: 20 },
    { x1: 80, z1: -80, x2: 150, z2: -80 },
    { x1: 150, z1: -80, x2: 150, z2: -140 }
];

export const CAR_START = { x: -40, z: 0, heading: Math.PI / 2, speed: 0 };

export function distToSegment(px, pz, road) {
    const dx = road.x2 - road.x1;
    const dz = road.z2 - road.z1;
    const len2 = dx * dx + dz * dz || 1;
    let t = ((px - road.x1) * dx + (pz - road.z1) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    const x = road.x1 + dx * t;
    const z = road.z1 + dz * t;
    return Math.hypot(px - x, pz - z);
}

export function onRoad(x, z, roads = ROADS) {
    return roads.some((road) => distToSegment(x, z, road) <= ROAD_HALF_WIDTH);
}

/** Markhöjd i staden. Gator och tomter ligger plant så vägen inte begravs. */
export function cityGroundHeight(x, z) {
    const hill = Math.sin(x * 0.02) * 1.4 + Math.cos(z * 0.017) * 1.1;
    const outside = Math.max(0, Math.hypot(x, z) - 140) * 0.012;
    const raw = hill * 0.04 + outside;
    let nearest = Infinity;
    for (const road of ROADS) nearest = Math.min(nearest, distToSegment(x, z, road));
    for (const site of Object.values(CITY_PLOTS)) {
        nearest = Math.min(nearest, Math.hypot(x - site.x, z - site.z) - 16);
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
    if (onRoad(x, z)) return true;
    return Object.keys(CITY_PLOTS).some((id) => onPlotApron(x, z, id));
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

export function createCar(saved) {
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

/** Enkel vägvisning längs gatunätet, använd av tester och körhjälp. */
export function routeToPlot(from, plotId) {
    const site = plotSite(plotId);
    if (!site) return [];
    const points = [{ x: from.x, z: from.z }];
    const push = (x, z) => {
        const last = points[points.length - 1];
        if (Math.hypot(last.x - x, last.z - z) > 0.4) points.push({ x, z });
    };

    const streetsX = [-80, -40, 0, 40, 80];
    const streetsZ = [-80, -40, 0, 40, 80];
    const nearest = (value, list) => list.reduce((best, item) => (
        Math.abs(item - value) < Math.abs(best - value) ? item : best
    ), list[0]);

    const startX = nearest(from.x, streetsX);
    const startZ = nearest(from.z, streetsZ);
    push(from.x, startZ);
    push(startX, startZ);

    if (site.zone === 'city') {
        const goalX = nearest(site.x, streetsX);
        const goalZ = nearest(site.z, streetsZ);
        push(startX, goalZ);
        push(goalX, goalZ);
        push(site.x, goalZ);
        push(site.x, site.z);
        return points;
    }

    if (plotId === 'solbacken') {
        push(startX, 80);
        push(0, 80);
        push(0, 150);
        push(20, 150);
        return points;
    }
    if (plotId === 'flygstraket') {
        push(startX, 0);
        push(80, 0);
        push(190, 0);
        push(190, 20);
        return points;
    }
    push(startX, -80);
    push(80, -80);
    push(150, -80);
    push(150, -140);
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
