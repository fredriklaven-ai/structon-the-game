import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../three-hooks.js';
import { MOODS } from '../../city-render/moods.js';
import { QUALITY_LEVELS } from '../../city-render/quality.js';
import { cityFurniture, solidVolumes } from '../blocks.js';
import { contact, createCollider, obstacles } from '../collision.js';
import { PLACES, START, createDriver, findPath, groundAt, inside, measureRoute, places } from '../map.js';
import { streetPlan } from '../street-plan.js';
import { CAR, createVehicle, stepVehicle } from '../vehicle.js';
import { BOAT, TRAIN, boatAt, trainAt } from './ambient.js';
import { laneNetwork, sample } from './lanes.js';
import { PARKED, STREET_TREES, addObstacles, streetLayout, streetObstacles, withStreetTrees } from './layout.js';
import { Pedestrians } from './pedestrians.js';
import { overlap } from './safety.js';
import { StreetSound, ambienceAt, engineAt, passingAt, tyresAt } from './sound.js';
import { Traffic, VEHICLES } from './traffic.js';
import { walkNetwork } from './walks.js';

const { buildFurniture, buildHome, homeItems, lightWindows } = await import('./furniture.js');
const { Backdrop } = await import('./backdrop.js');
const { buildPlot } = await import('../world.js');

const L = streetLayout(), lib = {};
const type = (x, z) => streetPlan().grid.valueAt(x, z)?.type;
const tris = (root) => { let n = 0; root.traverse((m) => { if (m.geometry) n += (m.geometry.index.count / 3) * (m.isInstancedMesh ? m.count : 1); }); return n; };

test('staden har omkring 80 gatuträd och 40 parkerade fordon', () => {
    const f = withStreetTrees(cityFurniture());
    assert.equal(f.trees.filter((t) => t.kind === 'street').length, STREET_TREES);
    assert.equal(L.parked.length, PARKED);
    for (const t of L.trees) assert.notEqual(type(t.x, t.z), 'road');
});

test('möbler, skyltar och busskurer står utanför körbanan', () => {
    const kinds = new Set(L.furniture.map((p) => p.kind));
    for (const k of ['bikes', 'bench', 'bin']) assert.ok(kinds.has(k), k);
    assert.ok(L.signs.length > 10);
    assert.equal(L.shelters.length, laneNetwork().stops.filter((s) => !s.built).length + 1);
    for (const p of [...L.furniture, ...L.signs, ...L.shelters]) {
        assert.notEqual(type(p.x, p.z), 'road', `${p.kind || p.id} vid ${p.x},${p.z}`);
        assert.ok(groundAt(p.x, p.z));
        assert.ok(!solidVolumes().some((b) => inside(b, p.x, p.z)), `${p.kind || p.id} i ett hus`);
    }
    // Kuren vetter mot gatan.
    for (const s of L.shelters) assert.equal(type(s.x + s.nx * 3, s.z + s.nz * 3), 'road', s.id);
});

test('parkerade bilar lämnar körfält, fickor och starten fria', () => {
    const net = laneNetwork();
    for (const p of L.parked) {
        assert.ok(!solidVolumes().some((b) => inside(b, p.x, p.z, 1)));
        for (const q of L.parked) if (q !== p) assert.ok(!overlap(p, q));
        for (const b of [...places().map((q) => q.bay), START]) assert.ok(!contact(b.x, b.z, b.heading, CAR.halfWidth + 1, CAR.halfLength + 3, streetObstacles({ parked: [p], shelters: [] })[0]), `för nära ${b.x},${b.z}`);
        for (const seg of [...net.lanes, ...net.turns]) {
            for (let s = 0; s <= seg.len; s += 2) {
                const at = sample(seg, s);
                if (Math.abs(at.x - p.x) > 12 || Math.abs(at.z - p.z) > 12) continue;
                assert.ok(!overlap(p, { ...at, ...VEHICLES.bus }), `buss krockar vid ${p.x},${p.z}`);
            }
        }
    }
});

test('spelaren stoppas av en parkerad bil men tar sig fram längs vägarna', () => {
    const col = addObstacles(createCollider(obstacles()));
    const p = L.parked.find((c) => c.type === 'estate');
    let car = { ...createVehicle({ x: p.x - p.fx * 12, z: p.z - p.fz * 12, heading: p.heading }), speed: 8 };
    for (let i = 0; i < 120; i++) car = stepVehicle(car, { throttle: 1 }, 1 / 30, col);
    assert.ok((car.x - p.x) * p.fx + (car.z - p.z) * p.fz < -3);
    const legs = [[START, measureRoute().points], ...['vasagatan', 'centralstationen', 'karrtomten'].map((id) => [PLACES.citylaget.bay, findPath(PLACES.citylaget.bay, PLACES[id].bay).points])];
    for (const [from, points] of legs) {
        const drive = createDriver(points, 14), goal = points[points.length - 1];
        car = createVehicle({ ...from });
        for (let i = 0; i < 20000 && !drive.done; i++) car = stepVehicle(car, drive.input(car), 1 / 30, col);
        assert.ok(Math.hypot(car.x - goal.x, car.z - goal.z) < 10, `fastnade vid ${car.x},${car.z}`);
    }
});

test('trafiken väjer inte in i parkerade bilar', () => {
    const T = new Traffic({ max: 1 });
    T.fixed = true;
    T.parked = L.parked;
    const p = L.parked.find((c) => c.type === 'estate');
    const lane = T.net.lanes.find((l) => l.fx * p.fx + l.fz * p.fz > 0.9 && Math.abs((p.x - l.points[0].x) * l.fz - (p.z - l.points[0].z) * l.fx - 2.7) < 0.1
        && (p.x - l.points[0].x) * l.fx + (p.z - l.points[0].z) * l.fz > 0 && (p.x - l.points[0].x) * l.fx + (p.z - l.points[0].z) * l.fz < l.len);
    const s = (p.x - lane.points[0].x) * lane.fx + (p.z - lane.points[0].z) * lane.fz;
    const c = T.spawn(lane, s, 'estate');
    const at = sample(lane, s);
    T.update(0.05, { x: at.x - lane.fz * 1.75 + lane.fx * 10, z: at.z + lane.fx * 1.75 + lane.fz * 10, heading: 0, speed: 5 });
    for (let i = 0; i < 60; i++) { T.update(0.05, T.player && { x: T.player.x, z: T.player.z, heading: 0, speed: 5 }); assert.ok(!overlap(c, p)); }
    assert.ok(c.shift < 0.8);
});

test('gående passerar bakom busskurerna', () => {
    const P = new Pedestrians({ max: 4 });
    P.fixed = true;
    P.detours = L.shelters.map((s) => s.detour);
    for (const s of L.shelters) {
        const e = walkNetwork().edges.find((k) => k.road && Math.abs((k.a.x - s.detour.x) * s.nx + (k.a.z - s.detour.z) * s.nz) < 0.1
            && Math.abs((s.x - k.mx) * s.detour.fx + (s.z - k.mz) * s.detour.fz) < k.len / 2);
        assert.ok(e, s.id);
        for (const dir of [1, -1]) {
            const p = P.spawn(e, 0, dir);
            for (let u = 0; u < e.len; u += 0.5) {
                p.s = u; P.place(p, 1);
                const along = Math.abs((p.x - s.x) * s.detour.fx + (p.z - s.z) * s.detour.fz), out = (p.x - s.x) * s.nx + (p.z - s.z) * s.nz;
                if (along < 2.3) assert.ok(out < -1, `${s.id}: ${out}`);
            }
        }
    }
});

test('tåget håller sig på spåret och båten på vattnet', () => {
    const half = (TRAIN.cars * TRAIN.carLength) / 2;
    let last = boatAt(0), stopped = false;
    for (let t = 0; t < 400; t += 0.5) {
        const r = trainAt(t);
        assert.ok(r.z + half < 155);
        if (r.z === TRAIN.b) stopped = true;
        if (r.z === TRAIN.a) assert.ok(r.z + half < TRAIN.portal);
        const b = boatAt(t);
        for (const k of [-12, 0, 12]) for (const w of [-3.5, 3.5]) {
            const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
            assert.equal(groundAt(b.x + fx * k + fz * w, b.z + fz * k - fx * w), null);
        }
        assert.ok(b.x > 110);
        assert.ok(Math.hypot(b.x - last.x, b.z - last.z) < 8);
        assert.ok(Math.abs(Math.atan2(Math.sin(b.heading - last.heading), Math.cos(b.heading - last.heading))) < 0.4);
        last = b;
    }
    assert.ok(stopped && BOAT.a > BOAT.b);
});

test('hamn, skog och city låter olika', () => {
    const city = ambienceAt(60, 130, MOODS.dag), harbour = ambienceAt(400, 100, MOODS.dag), forest = ambienceAt(135, 400, MOODS.dag);
    assert.ok(city.city > 0.9 && city.gulls < 0.1 && city.forest === 0);
    assert.ok(harbour.gulls > 0.9 && harbour.water > 0.9 && harbour.city < 0.2);
    assert.ok(forest.forest > 0.8 && forest.birds > 0.8 && forest.city < 0.2 && forest.gulls === 0);
    assert.equal(ambienceAt(60, 130, MOODS.regn).rain, 1);
    assert.equal(city.rain, 0);
    assert.ok(ambienceAt(60, 130, MOODS.gryning).city < city.city);
    for (let x = -800; x < 520; x += 40) for (let z = -440; z < 560; z += 40) {
        for (const v of Object.values(ambienceAt(x, z, MOODS.regn))) assert.ok(v >= 0 && v <= 1);
    }
});

test('motor och däck följer farten och vätan', () => {
    const idle = engineAt({ speed: 0 }), go = engineAt({ speed: 6, accel: 3 }), fast = engineAt({ speed: 25 });
    assert.ok(go.rpm > idle.rpm && go.level > idle.level && fast.gear > go.gear);
    assert.ok(Number.isFinite(engineAt({ speed: 80 }).hz) && engineAt({ speed: -3 }).rpm > idle.rpm);
    assert.ok(tyresAt({ speed: 15 }, MOODS.regn).hiss > tyresAt({ speed: 15 }, MOODS.dag).hiss * 3);
    assert.equal(tyresAt({ speed: 0 }, MOODS.regn).hiss, 0);
    assert.ok(passingAt(0, 0, [{ x: 5, z: 0, v: 10 }]).traffic > 0.5);
    assert.ok(passingAt(-110, 0, [], { x: -122, z: 0, moving: 1 }).train > 0.9);
    // Utan ljudmotor räknas mixen ändå.
    const s = new StreetSound();
    s.update(0.1, { x: 400, z: 100, speed: 5 }, MOODS.dag);
    assert.equal(s.ctx, null);
    assert.ok(s.mix.gulls > 0.9);
});

test('gatumiljön ryms i en liten del av budgeten', () => {
    const g = buildFurniture(lib, L), b = new Backdrop(lib, L);
    b.update(1, { x: 60, z: 130 }, QUALITY_LEVELS.low, MOODS.dag);
    assert.ok(g.children.length <= 8);
    assert.ok(tris(g) + tris(b.group) < QUALITY_LEVELS.low.budget.triangles * 0.12, `${tris(g) + tris(b.group)}`);
    b.update(1, { x: 60, z: 130 }, QUALITY_LEVELS.low, MOODS.regn);
    assert.equal(b.gulls.visible, false);
});

test('färdiga hus får cyklar, brevlåda, krukor och fler tända fönster', () => {
    for (const p of places('plot')) {
        const done = { plotId: p.id, useId: p.id === 'solbacken' ? 'villa' : 'apartments' }, spec = { width: 12, depth: 9, floors: 2 };
        const items = homeItems(p, done);
        assert.ok(items.bikes > 0 && items.mailbox && items.pots > 0);
        assert.equal(items.kidsBike, p.id === 'solbacken');
        const box = buildHome(lib, p, done, spec).geometry.boundingBox;
        assert.ok(inside(p.lot, box.min.x, box.min.z, 0.5) && inside(p.lot, box.max.x, box.max.z, 0.5), p.id);
        const house = buildPlot(lib, p, done, spec);
        assert.ok(lightWindows(house) > 0, p.id);
        assert.equal(lightWindows(house), 0);
    }
});
