/**
 * Bygger den nya stadens bild ur kartdatan.
 */

import { MeshBuilder, addBuilding, addSiteFence, addSiteSign } from '../city-render/index.js';
import { cityBuildings, cityFurniture, createStreetNetwork } from './blocks.js';
import { addCitylaget, buildLandmarks } from './landmarks.js';
import { BOUNDS, CLOCK_TOWER, PALACE, STATION, center, groundAt } from './map.js';
import { LEVEL, planHeight } from './street-plan.js';
import { buildCityStreets } from './streets.js';
import { withStreetTrees } from './life/layout.js';

export { createStreetNetwork };

/** Beskrivning till CityRenderer.build och extra objekt. */
export function createWorld(library) {
    const { city, outer } = cityBuildings();
    const network = createStreetNetwork();
    const buildings = [...city, ...outer];
    const blockers = [STATION, CLOCK_TOWER, PALACE];
    // Kontaktskuggan räknas från trottoarens höjd.
    const feet = [...buildings, ...blockers].map(({ x0, x1, z0, z1, y = LEVEL.walk }) => ({ x0, x1, z0, z1, y: y - LEVEL.walk }));
    return {
        map: {
            network, bounds: BOUNDS, groundAt, buildings, blockers, feet,
            furniture: withStreetTrees(cityFurniture(network)), buildStreets: buildCityStreets
        },
        extra: buildLandmarks(library, city)
    };
}

/** Punkt på tomtens framkant, flyttad `side` meter i sidled och `out` ut mot gatan. */
export function lotFront(p, side = 0, out = 0) {
    const c = center(p.lot), [nx, nz] = p.front;
    const hx = (p.lot.x1 - p.lot.x0) / 2, hz = (p.lot.z1 - p.lot.z0) / 2;
    return { x: c.x + nx * (hx + out) + nz * side, z: c.z + nz * (hz + out) - nx * side, nx, nz };
}

const STYLE = { villa: 'wood', apartments: 'brick', office: 'glass', shopping: 'modern' };

/** Tomtens mark, stängsel och skylt, eller ett enkelt färdigt hus. */
export function buildPlot(library, p, completed, spec) {
    const set = new MeshBuilder();
    const { x0, z0, x1, z1 } = p.lot;
    const c = center(p.lot), y = planHeight(c.x, c.z);
    if (!completed && p.id === 'citylaget') {
        addCitylaget(set, p.lot);
        return set.mesh(library.city, { name: `plot:${p.id}` });
    }
    set.get('gravel').floor(x0, z0, x1, z1, y + 0.02, '#d8d0c4');
    if (completed) {
        // Tills vidare ett enkelt hus med entrén mot gatan.
        const [nx, nz] = p.front;
        const along = (spec?.width || 8) / 2, deep = (spec?.depth || 6) / 2;
        const hx = Math.min(nx ? deep : along, (x1 - x0) / 2 - 1), hz = Math.min(nx ? along : deep, (z1 - z0) / 2 - 1);
        const style = STYLE[completed.useId] || 'classic';
        const sides = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([sx, sz]) => ({ street: sx === nx && sz === nz }));
        addBuilding(set, { x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz, y, floors: spec?.floors || 2, style, sides, seed: Math.round(c.x * 7 + c.z), lit: 0.3, clean: true, office: style === 'glass' });
    } else {
        addSiteFence(set, p.lot, y, 2);
    }
    addSiteSign(set, { ...lotFront(p, 5, 0.4), y }, 3.6, 1.6);
    return set.mesh(library.city, { name: `plot:${p.id}` });
}
