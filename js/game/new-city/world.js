/**
 * Bygger den nya stadens bild ur kartdatan.
 */

import * as THREE from 'three';
import { ChunkedBuilder, MeshBuilder, SCALE, addSiteFence, addSiteSign, createNetwork } from '../city-render/index.js';
import { buildWater } from '../city-render/streets.js';
import { barriers } from './collision.js';
import { BOUNDS, LAND, RAILWAY, center, greyVolumes, groundAt, mergedRoads, places } from './map.js';

const GROUND = { concrete: '#8a8884', grass: '#7d8474', asphalt: '#6c6c6c', cobble: '#8f8a84', park: '#76806c', pavement: '#a3a19c', gravel: '#77736e' };

export function createStreetNetwork() {
    return createNetwork(mergedRoads().map((r) => ({ x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, halfWidth: r.halfWidth, sidewalk: r.sidewalk, kind: r.kind, cls: r.cls, name: r.name })));
}

function buildGreyStreets(library, { network }) {
    const chunks = new ChunkedBuilder(400);
    LAND.forEach((l, i) => {
        const y = i < 7 ? 0 : 0.01;
        chunks.at(center(l).x, center(l).z).get('matte').box(l.x0, i < 7 ? -2 : 0, l.z0, l.x1, y, l.z1, GROUND[l.ground]);
    });
    for (const x of RAILWAY.tracks) chunks.at(x, 0).get('matte').box(x - 0.8, 0, RAILWAY.z0, x + 0.8, 0.03, RAILWAY.z1, '#4a4744');
    for (const r of network.roads) {
        const a = -r.ext0, b = r.len + r.ext1;
        const xs = [r.x1 + r.ux * a, r.x1 + r.ux * b], zs = [r.z1 + r.uz * a, r.z1 + r.uz * b];
        const px = r.ux ? 0 : r.half, pz = r.ux ? r.half : 0;
        chunks.at(r.x1, r.z1).get('matte').box(Math.min(...xs) - px, -0.5, Math.min(...zs) - pz, Math.max(...xs) + px, SCALE.roadY + (r.index % 3) * 0.004, Math.max(...zs) + pz, '#4c4d4f');
    }
    for (const e of barriers()) {
        const h = e.kind === 'wall' ? 1.6 : 1;
        chunks.at(e.x1, e.z1).get('matte').box(Math.min(e.x1, e.x2, e.x1 + e.nx * 0.3), -0.5, Math.min(e.z1, e.z2, e.z1 + e.nz * 0.3), Math.max(e.x1, e.x2, e.x1 + e.nx * 0.3), h, Math.max(e.z1, e.z2, e.z1 + e.nz * 0.3), '#6f6e6b');
    }
    for (const p of places()) {
        const along = Math.abs(Math.sin(p.bay.heading)) > 0.5;
        const hx = along ? 3 : 1.1, hz = along ? 1.1 : 3;
        chunks.at(p.bay.x, p.bay.z).get('matte').floor(p.bay.x - hx, p.bay.z - hz, p.bay.x + hx, p.bay.z + hz, SCALE.roadY + 0.02, '#b08a2e');
    }
    const group = chunks.build(library.city, new THREE.Group(), { castShadow: false, name: 'streets' });
    group.name = 'streets';
    group.add(buildWater(library, BOUNDS));
    return group;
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
        map: { network: createStreetNetwork(), bounds: BOUNDS, groundAt, buildings: [], blockers: volumes, furniture: {}, buildStreets: buildGreyStreets },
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
    const c = center(p.lot);
    set.get('gravel').floor(x0, z0, x1, z1, 0.03, '#d8d0c4');
    if (completed) {
        const w = Math.min(spec?.width || 8, x1 - x0 - 2) / 2, d = Math.min(spec?.depth || 6, z1 - z0 - 2) / 2;
        const h = (spec?.floors || 2) * 3.2;
        set.get('plaster').box(c.x - w, 0, c.z - d, c.x + w, h, c.z + d, '#cfc6b4');
        set.get('roofmetal').box(c.x - w - 0.2, h, c.z - d - 0.2, c.x + w + 0.2, h + 0.4, c.z + d + 0.2, '#3a3d40');
    } else {
        addSiteFence(set, p.lot, 0, 2);
    }
    addSiteSign(set, lotFront(p, 5, 0.4), 3.6, 1.6);
    return set.mesh(library.city, { name: `plot:${p.id}` });
}
