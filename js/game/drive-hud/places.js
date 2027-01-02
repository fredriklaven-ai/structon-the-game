/**
 * Kopplar manusets platser och vägvisningens mål till angöringsfickorna
 * på den nya kartan. Ren logik.
 */

import { center, findPath, nearestRoad, placeFor, places } from '../new-city/map.js';

/** Så nära fickans mitt räknas bilen som framme. */
export const BAY_REACH = 12;
/** Normal fart i m/s när körtiden uppskattas, med svängar inräknade. */
const CRUISE = 11.5;

/** Inställningar för vägsökningen i den större staden. */
export const ROUTE_TUNING = { reach: BAY_REACH, turnCost: 30, uturnCost: 120, arriveWithin: 60, backtrack: 20 };

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Plats för uppdragsmotorn. Manusets reservkoordinater gäller den gamla kartan och används inte. */
export function locateOnNewMap(location, id = null) {
    if (!location) return null;
    const p = placeFor(location) || placeFor(id);
    if (!p) return null;
    return {
        id, placeId: p.id, name: location.name || p.name, plotId: location.plotId || null, landmarkId: location.landmarkId || null,
        x: p.bay.x, z: p.bay.z, heading: p.bay.heading, radius: BAY_REACH
    };
}

/** Kartans plats för ett vägvisningsmål: ett tomt-id eller en plats. */
export function goalPlace(goal) {
    if (!goal) return null;
    if (typeof goal === 'string') return placeFor(goal);
    return placeFor(goal.placeId) || placeFor(goal);
}

/** Målet som punkt i fickan. Okända platser behåller sina egna koordinater. */
export function goalSiteOnNewMap(goal) {
    const p = goalPlace(goal);
    if (p) return { x: p.bay.x, z: p.bay.z, heading: p.bay.heading };
    return goal && typeof goal === 'object' ? goal : null;
}

/** På vilken sida av färdriktningen platsen ligger. */
export function goalSide(goal, heading) {
    const p = goalPlace(goal);
    if (!p) return null;
    const at = p.lot ? center(p.lot) : p.at;
    const delta = wrap(Math.atan2(at.x - p.bay.x, at.z - p.bay.z) - heading);
    return Math.abs(delta) < 0.5 ? null : delta > 0 ? 'right' : 'left';
}

/** Uppskattad körtid i sekunder mellan två punkter. */
export function driveSeconds(from, to) {
    const path = from && to ? findPath(from, to) : null;
    return path ? path.length / CRUISE : 0;
}

/**
 * Ny uppställning för en parkerad bil som annars måste vända på gatan.
 * Bilen ställs i höger körfält i ruttens riktning. Returnerar null om den står bra.
 */
export function faceRoute(car, route) {
    if (!car || !route || route.points.length < 2 || Math.abs(car.speed || 0) > 1) return null;
    const [a, b] = route.points;
    const heading = Math.atan2(b.x - a.x, b.z - a.z);
    if (Math.abs(wrap(heading - (car.heading || 0))) < 2.3) return null;
    if (!places().some((p) => Math.hypot(p.bay.x - car.x, p.bay.z - car.z) <= BAY_REACH)) return null;
    const hit = nearestRoad(car.x, car.z);
    const fx = Math.sin(heading), fz = Math.cos(heading);
    return { x: hit.x + fz * hit.road.lane, z: hit.z - fx * hit.road.lane, heading };
}
