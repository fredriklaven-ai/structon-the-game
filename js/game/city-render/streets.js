/**
 * Mark, kajer, vatten, gator, trottoarer, vägmarkeringar och broar.
 * Läser ett gatunät från network.js och en markfunktion groundAt(x, z).
 */

import * as THREE from 'three';
import { ChunkedBuilder, UV01, frame } from './batch.js';
import { SCALE, makeRng, runs } from './core.js';
import { hasSidewalk, isUrbanStreet, rightSide, roadPoint } from './network.js';

const { roadY: ROAD_Y, walkY: WALK_Y, groundY: GROUND_Y, waterY: WATER_Y } = SCALE;
const CURB = 0.2;
const WHITE = '#e4e3dc';
const CURB_COLOR = '#9c9892';
const WALK_COLOR = '#a8a49c';

/** Marktyper som groundAt kan svara med. null betyder vatten. */
export const GROUND_TYPES = {
    pavement: { surface: 'pavement', tint: '#9a968e', quay: true },
    cobble: { surface: 'cobble', tint: '#8f8a84', quay: true },
    concrete: { surface: 'yard', tint: '#77746f', quay: true },
    asphalt: { surface: 'asphalt', tint: '#ffffff', quay: true },
    gravel: { surface: 'gravel', tint: '#ffffff', quay: true },
    park: { surface: 'grass', tint: '#ffffff', quay: true },
    grass: { surface: 'grass', tint: '#ffffff', quay: false }
};

export const roadFrame = (road) => frame(road.x1, road.z1, road.ux, road.uz, road.px, road.pz);

/** Delar en sträcka i bitar så att varje bit hamnar i rätt ruta. */
function pieces(chunks, road, a, b, fn, max = 50) {
    const n = Math.max(1, Math.ceil((b - a) / max));
    for (let i = 0; i < n; i++) {
        const s0 = a + ((b - a) * i) / n, s1 = a + ((b - a) * (i + 1)) / n;
        const p = roadPoint(road, (s0 + s1) / 2);
        fn(chunks.at(p.x, p.z), s0, s1);
    }
}

export function buildGround(chunks, { bounds, groundAt, groundCell = 2 }) {
    const cell = groundCell;
    const { x0, x1, z0, z1 } = bounds;
    const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell);
    const W = nx + 1;
    const ids = new Array(W * (nz + 1));
    for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) ids[k * W + i] = groundAt(x0 + i * cell, z0 + k * cell) || null;
    const field = new Float32Array(ids.length);
    for (let k = 1; k < nz; k++) {
        for (let i = 1; i < nx; i++) {
            let s = 0;
            for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (ids[(k + b) * W + i + a]) s += a || b ? 1 : 2;
            field[k * W + i] = ids[k * W + i] ? Math.max(s / 10, 0.55) : Math.min(s / 10, 0.45);
        }
    }
    const y = GROUND_Y, bottom = WATER_Y - 1;
    const full = (i, k) => i < nx && k < nz && field[k * W + i] > 0.5 && field[k * W + i + 1] > 0.5 && field[(k + 1) * W + i] > 0.5 && field[(k + 1) * W + i + 1] > 0.5;
    const used = new Uint8Array(nx * nz);
    const same = (i, k, id) => full(i, k) && !used[k * nx + i] && ids[k * W + i] === id;
    const limit = Math.max(1, Math.floor(chunks.size / 2 / cell));

    for (let k = 0; k < nz; k++) {
        for (let i = 0; i < nx; i++) {
            if (used[k * nx + i]) continue;
            const cx = x0 + i * cell, cz = z0 + k * cell;
            const idx = [k * W + i, k * W + i + 1, (k + 1) * W + i + 1, (k + 1) * W + i];
            const v = idx.map((j) => field[j] - 0.5);
            const inside = v.filter((q) => q > 0).length;
            if (!inside) continue;
            const id = idx.map((j) => ids[j]).find(Boolean);
            const type = GROUND_TYPES[id] || GROUND_TYPES.pavement;
            const set = chunks.at(cx + 0.01, cz + 0.01);
            const pen = set.get(type.surface);
            if (inside === 4) {
                let w = 1, h = 1;
                while (w < limit && same(i + w, k, id)) w++;
                grow: while (h < limit) {
                    for (let a = 0; a < w; a++) if (!same(i + a, k + h, id)) break grow;
                    h++;
                }
                for (let b = 0; b < h; b++) used.fill(1, (k + b) * nx + i, (k + b) * nx + i + w);
                pen.floor(cx, cz, cx + w * cell, cz + h * cell, y, type.tint);
                continue;
            }
            const P = [[cx, cz], [cx + cell, cz], [cx + cell, cz + cell], [cx, cz + cell]];
            const poly = [], cuts = [];
            for (let e = 0; e < 4; e++) {
                const f = (e + 1) % 4;
                if (v[e] > 0) poly.push(P[e]);
                if ((v[e] > 0) !== (v[f] > 0)) {
                    const t = v[e] / (v[e] - v[f]);
                    const p = [P[e][0] + (P[f][0] - P[e][0]) * t, P[e][1] + (P[f][1] - P[e][1]) * t];
                    poly.push(p);
                    cuts.push({ p, leaving: v[e] > 0 });
                }
            }
            for (let t = 1; t < poly.length - 1; t++) pen.tri([poly[0][0], y, poly[0][1]], [poly[t + 1][0], y, poly[t + 1][1]], [poly[t][0], y, poly[t][1]], type.tint);
            for (let c = 0; c < cuts.length; c++) {
                if (!cuts[c].leaving) continue;
                const a = cuts[c].p, b = cuts[(c + 1) % cuts.length].p;
                if (type.quay) {
                    set.get('stone').quad([a[0], bottom, a[1]], [a[0], y, a[1]], [b[0], y, b[1]], [b[0], bottom, b[1]], '#77736e',
                        null, ['#2a2927', '#77736e', '#77736e', '#2a2927']);
                } else {
                    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
                    const ox = (dz / l) * 2.5, oz = (-dx / l) * 2.5;
                    set.get('gravel').quad([a[0] + ox, bottom, a[1] + oz], [a[0], y, a[1]], [b[0], y, b[1]], [b[0] + ox, bottom, b[1] + oz], '#8a8278');
                }
            }
        }
    }
}

export function buildRoads(chunks, net) {
    const rng = makeRng(404);
    for (const road of net.roads) {
        const f = roadFrame(road);
        const H = road.half;
        const alley = road.kind === 'alley';
        const urban = isUrbanStreet(road);
        const walk = hasSidewalk(road);
        // Små höjdskillnader undviker flimmer där gator överlappar.
        const y = ROAD_Y + (road.index % 5) * 0.002 + (alley ? 0.012 : 0);
        const my = ROAD_Y + 0.02;
        const clear = net.clearRuns(road);

        // Körbanan delas så att rännsten och hjulspår bara ritas utanför korsningar.
        let cursor = -road.ext0;
        const surface = (a, b, mode) => {
            if (b - a < 0.01) return;
            pieces(chunks, road, a, b, (set, s0, s1) => {
                if (alley) set.get('cobble').strip(f, s0, s1, -H, H, y, '#85807a');
                else set.get('asphalt').road(f, s0, s1, H, y, '#ffffff', mode);
            });
        };
        for (const [a, b] of clear) {
            surface(cursor, a, 0);
            surface(a, b, urban ? 2 : 1);
            cursor = b;
        }
        surface(cursor, road.len + road.ext1, 0);

        for (const side of [-1, 1]) {
            const span = (a, b) => (side > 0 ? [a, b] : [-b, -a]);
            for (const [a, b] of net.sidewalkRuns(road, side)) {
                pieces(chunks, road, a, b, (set, s0, s1) => {
                    if (walk) {
                        const [c0, c1] = span(H, H + CURB);
                        set.get('granite').obox(f, s0, ROAD_Y - 0.05, c0, s1, WALK_Y + 0.01, c1, CURB_COLOR, { bottom: false });
                        const [w0, w1] = span(H + CURB, road.outer);
                        set.get(alley ? 'cobble' : 'pavement').obox(f, s0, ROAD_Y - 0.05, w0, s1, WALK_Y, w1, WALK_COLOR, { bottom: false });
                    } else {
                        const [w0, w1] = span(H, road.outer);
                        set.get('gravel').obox(f, s0, -0.2, w0, s1, ROAD_Y + 0.01, w1, '#b0a898', { bottom: false });
                    }
                });
                if (urban && !alley) {
                    for (let s = a + 4 + rng() * 6; s < b - 1; s += 18 + rng() * 12) {
                        const p = roadPoint(road, s);
                        const g = side * (H - 0.25);
                        chunks.at(p.x, p.z).get('grate').strip(f, s, s + 0.7, g - 0.2, g + 0.2, my, '#ffffff', UV01);
                    }
                }
            }
        }
        for (const [dead, s, dir] of [[road.dead0, -road.ext0, -1], [road.dead1, road.len + road.ext1, 1]]) {
            if (!dead || !walk) continue;
            const p = roadPoint(road, s);
            const [a, b] = dir > 0 ? [s, s + road.walk] : [s - road.walk, s];
            chunks.at(p.x, p.z).get(alley ? 'cobble' : 'pavement').obox(f, a, ROAD_Y - 0.05, -H, b, WALK_Y, H, WALK_COLOR, { bottom: false });
        }

        if (alley) continue;
        for (const [s0, s1] of clear) {
            const inset = urban && s1 - s0 > 8 ? 4 : 0.5;
            const a = s0 + inset, b = s1 - inset;
            pieces(chunks, road, a, b, (set, p0, p1) => {
                const mark = set.get('marking');
                // Svensk mittlinje: 3 m streck och 9 m mellanrum på längre sträckor.
                const long = s1 - s0 > 60;
                const dash = long ? 3 : 2, gap = long ? (urban ? 3 : 9) : 3;
                for (let s = a + Math.ceil((p0 - a) / (dash + gap)) * (dash + gap); s < p1 && s + 1 <= b; s += dash + gap) {
                    mark.strip(f, s, Math.min(b, s + dash), -0.06, 0.06, my, WHITE);
                }
            });
            if (!urban || road.kind === 'main') {
                pieces(chunks, road, s0, s1, (set, p0, p1) => {
                    for (const side of [-1, 1]) {
                        const w = side * (road.kind === 'main' && H > 5 ? 3.6 : H - 0.35);
                        set.get('marking').strip(f, p0, p1, w - 0.07, w + 0.07, my, WHITE);
                    }
                });
            }
            if (urban) {
                for (let s = s0 + 3; s < s1 - 1; s += 14 + rng() * 14) {
                    const w = (rng() - 0.5) * H;
                    const p = roadPoint(road, s);
                    chunks.at(p.x, p.z).get('manhole').strip(f, s - 0.38, s + 0.38, w - 0.38, w + 0.38, my, '#ffffff', UV01);
                }
            }
        }
    }

    const my = ROAD_Y + 0.022;
    for (const { road, s, dir, signal, x, z } of net.crossings()) {
        const f = roadFrame(road);
        const mark = chunks.at(x, z).get('marking');
        const H = road.half;
        const n = Math.floor((H * 2 - 0.5) / 1);
        const start = -(n - 0.5) / 2;
        for (let i = 0; i < n; i++) mark.strip(f, s - 1.3, s + 1.3, start + i, start + i + 0.5, my, WHITE);
        if (signal) {
            const st = s + dir * 2.2;
            const [w0, w1] = rightSide(road, -dir) > 0 ? [0.2, H - 0.3] : [-H + 0.3, -0.2];
            mark.strip(f, st - 0.2, st + 0.2, w0, w1, my, WHITE);
        }
    }
}

export function buildBridges(chunks, net, groundAt) {
    for (const road of net.roads) {
        const f = roadFrame(road);
        const edge = road.outer;
        const wet = (s, w = 0) => { const p = roadPoint(road, s, w); return !groundAt(p.x, p.z); };
        for (const [a, b] of runs(-road.ext0, road.len + road.ext1, 1, (s) => wet(s), 2)) {
            pieces(chunks, road, a - 2, b + 2, (set, s0, s1) => {
                set.get('concrete').obox(f, s0, -0.6, -edge, s1, ROAD_Y - 0.01, edge, '#8d8982', { top: false });
            });
            for (let s = a + 6; s < b - 3; s += 16) {
                const p = roadPoint(road, s);
                chunks.at(p.x, p.z).get('concrete').obox(f, s - 0.6, WATER_Y - 1, -edge + 1.5, s + 0.6, -0.6, edge - 1.5, '#7d7972', { top: false, bottom: false });
            }
            for (const side of [-1, 1]) {
                const w = side * (edge - 0.1);
                const base = hasSidewalk(road) ? WALK_Y : ROAD_Y;
                const segs = runs(a - 0.5, b + 0.5, 1, (s) => {
                    const p = roadPoint(road, s, w);
                    return wet(s, w + side * 1.5) && net.distance(p.x, p.z, road) >= 0.3;
                }, 2);
                for (const [r0, r1] of segs) {
                    pieces(chunks, road, r0, r1, (set, q0, q1) => {
                        const metal = set.get('metal');
                        metal.obox(f, q0, base + 1.0, w - 0.05, q1, base + 1.08, w + 0.05, '#3a4440');
                        set.get('concrete').obox(f, q0, base - 0.05, w - 0.12, q1, base + 0.2, w + 0.12, '#948f87', { bottom: false });
                        set.get('railing').railing(f(q0, base, w), f(q1, base, w), 0.2, 1.0, '#3a4440');
                        for (let s = q0; s <= q1; s += 2.5) metal.obox(f, s - 0.05, base, w - 0.05, s + 0.05, base + 1.05, w + 0.05, '#3a4440', { bottom: false });
                    });
                }
            }
        }
    }
}

/** Mjuk skuggning på marken runt husens fot. Ett ritanrop för hela kartan. */
export function buildContactShadows(buildings) {
    const pos = [], col = [], idx = [];
    const y = WALK_Y + 0.02, r = 1.8;
    const edge = (ax, az, bx, bz, nx, nz, oy) => {
        const i = pos.length / 3;
        pos.push(ax, y + oy, az, ax + nx * r, y + oy, az + nz * r, bx + nx * r, y + oy, bz + nz * r, bx, y + oy, bz);
        col.push(0, 1, 1, 0);
        idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    };
    for (const l of buildings) {
        const o = l.y || 0;
        edge(l.x0, l.z1, l.x1, l.z1, 0, 1, o);
        edge(l.x1, l.z0, l.x0, l.z0, 0, -1, o);
        edge(l.x1, l.z1, l.x1, l.z0, 1, 0, o);
        edge(l.x0, l.z0, l.x0, l.z1, -1, 0, o);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(col, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.MultiplyBlending, premultipliedAlpha: true,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
        vertexShader: 'attribute float aK; varying float vK; varying float vD; void main(){ vK = aK; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'varying float vK; varying float vD; void main(){ float k = mix(0.55, 1.0, sqrt(clamp(vK, 0.0, 1.0))); k = mix(k, 1.0, smoothstep(60.0, 160.0, vD)); gl_FragColor = vec4(vec3(k), 1.0); }'
    }));
    m.name = 'contact';
    return m;
}

export function buildWater(library, bounds, level = WATER_Y) {
    const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), library.get('water'));
    water.rotation.x = -Math.PI / 2;
    water.position.set((bounds.x0 + bounds.x1) / 2, level, (bounds.z0 + bounds.z1) / 2);
    water.receiveShadow = true;
    water.name = 'water';
    return water;
}

/**
 * Bygger mark och gatunät för en karta { network, bounds, groundAt, buildings }.
 * map.water = false utelämnar vattnet.
 */
export function buildStreets(library, map, { chunk = 200 } = {}) {
    const group = new THREE.Group();
    group.name = 'streets';
    const chunks = new ChunkedBuilder(chunk);
    if (map.groundAt) buildGround(chunks, map);
    buildRoads(chunks, map.network);
    if (map.groundAt) buildBridges(chunks, map.network, map.groundAt);
    chunks.build(library.city, group, { castShadow: false, name: 'streets' });
    if (map.buildings?.length) group.add(buildContactShadows(map.buildings));
    if (map.water !== false) group.add(buildWater(library, map.bounds));
    return group;
}
