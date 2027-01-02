/**
 * Kopplar in den nya kartan i city.js när adressen har ?stad=ny.
 * Vägvisning, tomtkarta, 2D-vy och uppdrag läser city.js och följer med.
 */

import { LAND, MAP_ID, ROADS, START, center, drivable, places } from './map.js';

export function wantsNewCity(search = globalThis.location?.search || '') {
    return new URLSearchParams(search).get('stad') === MAP_ID;
}

export const NEW_CITY = wantsNewCity();

const replace = (list, items) => list.splice(0, list.length, ...items);

/** Byter innehållet i city.js exporterade data. Tomternas övriga fält behålls. */
export function installNewCity({ CITY_PLOTS, ROADS: roads, LANDMASSES, LANDMARKS, CAR_START }) {
    for (const p of places('plot')) {
        const c = center(p.lot);
        CITY_PLOTS[p.id] = { ...CITY_PLOTS[p.id], x: p.bay.x, z: p.bay.z, heading: p.bay.heading, lot: p.lot, buildOffset: { x: c.x - p.bay.x, z: c.z - p.bay.z } };
    }
    replace(roads, ROADS.map(({ x1, z1, x2, z2, name, cls, halfWidth }) => ({ x1, z1, x2, z2, name, cls, halfWidth })));
    replace(LANDMASSES, LAND.slice(0, 7).map((l) => ({ id: l.id, name: l.name, ...center(l), rx: (l.x1 - l.x0) / 2, rz: (l.z1 - l.z0) / 2 })));
    replace(LANDMARKS, places('landmark').map((p) => ({ id: p.id, name: p.name, x: p.bay.x, z: p.bay.z, heading: p.bay.heading, reach: 16 })));
    Object.assign(CAR_START, START, { speed: 0, map: MAP_ID });
}

export const canDriveNew = (x, z) => drivable(x, z, 0.3);

/**
 * En sparad position från den gamla kartan flyttar bilen till starten.
 * Efter ett bygge ställs bilen i tomtens angöringsficka.
 */
export function createNewCar(saved) {
    const start = { ...START, speed: 0, map: MAP_ID };
    if (!saved) return start;
    const x = Number(saved.x), z = Number(saved.z), heading = Number(saved.heading);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return start;
    if (saved.map !== MAP_ID) {
        const plot = places('plot').find((p) => p.bay.x === x && p.bay.z === z);
        return plot ? { ...plot.bay, speed: 0, map: MAP_ID } : start;
    }
    if (!canDriveNew(x, z)) return start;
    return { x, z, heading: Number.isFinite(heading) ? heading : start.heading, speed: 0, map: MAP_ID };
}
