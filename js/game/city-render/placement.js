/**
 * Placerar gatlyktor, signaler, skyltar och gatumöbler längs ett gatunät.
 * Ren logik utan Three.js.
 */

import { makeRng } from './core.js';
import { hasSidewalk, isUrbanStreet, rightSide, roadPoint } from './network.js';

const near = (list, x, z, r) => list.some((p) => Math.hypot(p.x - x, p.z - z) < r);

/**
 * options.free(x, z) kan spärra platser. options.lampSpacing i meter.
 * options.treeChance är andelen platser längs trottoaren som får ett träd.
 * options.hanging(x, z) svarar om en fasad finns där; smala gator får då hängande lyktor.
 */
export function placeStreetFurniture(net, { seed = 77, lampSpacing = 25, treeChance = 0.2, signals = true, free = () => true, hanging = null } = {}) {
    const rng = makeRng(seed);
    const lamps = [], trees = [], props = [], lights = [];

    for (const c of net.crossings()) {
        // Skylten står till höger för trafiken in mot korsningen.
        const { road, s, dir } = c;
        const side = rightSide(road, -dir);
        const p = roadPoint(road, s + dir * 1.6, side * (road.half + 0.45));
        if (net.onAsphalt(p.x, p.z) || !free(p.x, p.z)) continue;
        const face = { nx: dir * road.ux, nz: dir * road.uz };
        if (c.signal && signals) lights.push({ ...p, ...face, green: Math.abs(road.ux) > 0.5 });
        else props.push({ ...p, ...face, kind: 'crossing' });
    }

    for (const road of net.roads) {
        if (road.kind === 'alley') continue;
        let flip = road.index % 2;
        for (const side of [-1, 1]) {
            for (const [a, b] of net.sidewalkRuns(road, side)) {
                const len = b - a;
                if (len < 6) continue;
                const spacing = hasSidewalk(road) ? lampSpacing : lampSpacing * 1.6;
                const count = Math.max(1, Math.round(len / spacing));
                for (let i = 0; i < count; i++) {
                    const s = a + ((i + (flip ? 0.3 : 0.7)) / count) * len;
                    const p = roadPoint(road, s, side * (road.half + 0.5));
                    if (near(lamps, p.x, p.z, spacing * 0.6) || near(lights, p.x, p.z, 2) || !free(p.x, p.z)) continue;
                    const lamp = { ...p, nx: -side * road.px, nz: -side * road.pz, y: hasSidewalk(road) ? undefined : 0 };
                    if (hanging && road.kind === 'street' && road.half <= 4) {
                        // Hängande lykta i lina mellan fasaderna.
                        const mid = roadPoint(road, s, 0);
                        const reach = road.outer + 1;
                        const l = roadPoint(road, s, reach), r = roadPoint(road, s, -reach);
                        if (hanging(l.x, l.z) && hanging(r.x, r.z)) Object.assign(lamp, mid, { span: reach });
                    }
                    lamps.push(lamp);
                }
                flip = 1 - flip;
                if (!isUrbanStreet(road)) continue;
                for (let s = a + 3; s < b - 2.5; s += 5 + rng() * 6) {
                    const p = roadPoint(road, s, side * (road.half + Math.min(0.9, road.walk * 0.4)));
                    if (near(lamps, p.x, p.z, 2.5) || near(trees, p.x, p.z, 7) || near(lights, p.x, p.z, 2.5) || near(props, p.x, p.z, 3)) continue;
                    if (!free(p.x, p.z)) continue;
                    const r = rng();
                    const facing = { nx: -side * road.px, nz: -side * road.pz };
                    if (r < treeChance) trees.push({ ...p, scale: 0.9 + rng() * 0.25, kind: 'street', seed: Math.floor(rng() * 1e5) });
                    else if (r < treeChance + 0.1) props.push({ ...p, ...facing, kind: 'bin' });
                    else if (r < treeChance + 0.17) props.push({ ...p, nx: road.ux, nz: road.uz, kind: 'sign', variant: Math.floor(rng() * 3) });
                    else if (r < treeChance + 0.23) props.push({ ...p, ...facing, kind: 'cabinet' });
                    else if (r < treeChance + 0.29) props.push({ ...p, ...facing, kind: 'bollards' });
                    else if (r < treeChance + 0.35 && road.walk >= 2.5) props.push({ ...p, ...facing, kind: 'bench' });
                }
            }
        }
    }
    return { lamps, trees, props, signals: lights };
}
