/**
 * Bygger den nya stadens bild ur kartdatan.
 */

import * as THREE from 'three';
import { ChunkedBuilder, MeshBuilder, addSiteFence, addSiteSign, createNetwork } from '../city-render/index.js';
import { BOUNDS, center, greyVolumes, groundAt, mergedRoads } from './map.js';
import { planHeight } from './street-plan.js';
import { buildCityStreets } from './streets.js';

export function createStreetNetwork() {
    return createNetwork(mergedRoads().map((r) => ({ x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, halfWidth: r.halfWidth, sidewalk: r.sidewalk, kind: r.kind, cls: r.cls, name: r.name })));
}

/** Beskrivning till CityRenderer.build och extra objekt. */
export function createWorld(library) {
    const volumes = greyVolumes();
    const chunks = new ChunkedBuilder(200);
    for (const v of volumes) {
        const c = center(v);
        chunks.at(c.x, c.z).get('matte').box(v.x0, 0, v.z0, v.x1, v.height, v.z1, v.kind === 'outer' ? '#9a9894' : '#b4b2ad');
    }
    const extra = chunks.build(library.city, new THREE.Group(), { name: 'volumes' });
    return {
        map: { network: createStreetNetwork(), bounds: BOUNDS, groundAt, buildings: [], blockers: volumes, furniture: {}, buildStreets: buildCityStreets },
        extra
    };
}

/** Punkt på tomtens framkant, flyttad `side` meter i sidled och `out` ut mot gatan. */
export function lotFront(p, side = 0, out = 0) {
    const c = center(p.lot), [nx, nz] = p.front;
    const hx = (p.lot.x1 - p.lot.x0) / 2, hz = (p.lot.z1 - p.lot.z0) / 2;
    return { x: c.x + nx * (hx + out) + nz * side, z: c.z + nz * (hz + out) - nx * side, nx, nz };
}

/** Tomtens mark, stängsel och skylt, eller ett enkelt färdigt hus. */
export function buildPlot(library, p, completed, spec) {
    const set = new MeshBuilder();
    const { x0, z0, x1, z1 } = p.lot;
    const c = center(p.lot), y = planHeight(c.x, c.z);
    set.get('gravel').floor(x0, z0, x1, z1, y + 0.02, '#d8d0c4');
    if (completed) {
        const w = Math.min(spec?.width || 8, x1 - x0 - 2) / 2, d = Math.min(spec?.depth || 6, z1 - z0 - 2) / 2;
        const h = (spec?.floors || 2) * 3.2;
        set.get('plaster').box(c.x - w, 0, c.z - d, c.x + w, h, c.z + d, '#cfc6b4');
        set.get('roofmetal').box(c.x - w - 0.2, h, c.z - d - 0.2, c.x + w + 0.2, h + 0.4, c.z + d + 0.2, '#3a3d40');
    } else {
        addSiteFence(set, p.lot, y, 2);
    }
    addSiteSign(set, { ...lotFront(p, 5, 0.4), y }, 3.6, 1.6);
    return set.mesh(library.city, { name: `plot:${p.id}` });
}
