import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { SCALE, cameraClearance, chunkKey, insideRect, makeRng, overlaps, runs } from './core.js';
import { FACADE_STYLES, buildingHeight, describeBuilding, facadeGrid, groundFloorPlan } from './facade.js';
import { DEFAULT_MOOD, MOODS, MOOD_ORDER, MoodMixer, blendMoods, isMood, resolveMood, sunVector } from './moods.js';
import { createNetwork, rightSide, roadPoint } from './network.js';
import { placeStreetFurniture } from './placement.js';
import { FrameBudget, QUALITY_LEVELS, QUALITY_ORDER, detectQuality, lodLevel, lowerQuality, nextQuality, resolveQuality, withinBudget } from './quality.js';
import { LAYERS, SURFACES } from './surfaces.js';
import { createLegacyMap } from './legacy-map.js';
import { CITY_PLOTS } from '../city.js';

const here = (p) => new URL(p, import.meta.url);

// Ett gatunät i verklig skala, oberoende av den gamla kartan.
const grid = () => createNetwork([
    { x1: 0, z1: 0, x2: 200, z2: 0, kind: 'main' },
    { x1: 0, z1: 80, x2: 200, z2: 80, kind: 'street' },
    { x1: 100, z1: -60, x2: 100, z2: 140, kind: 'street' }
]);

test('fasader har verklig skala oavsett husets bredd', () => {
    assert.ok(SCALE.groundFloor >= 4 && SCALE.groundFloor <= 4.5);
    assert.equal(buildingHeight(5, 'classic'), 4.2 + 4 * 3.2);
    for (const width of [6, 14, 19.5, 24, 60]) {
        const g = facadeGrid(width, 'classic');
        assert.equal(g.winW, 1.2);
        assert.equal(g.winH, 1.8);
        assert.ok(Math.abs(g.bays * g.bay + g.margin * 2 - width) < 1e-9);
        assert.ok(g.sill + g.winH < g.floorHeight);
    }
    for (const style of Object.keys(FACADE_STYLES)) {
        const g = facadeGrid(18, style);
        assert.ok(g.winW < g.bay && g.sill + g.winH <= g.floorHeight, style);
    }
    assert.equal(facadeGrid(20, 'modern', { bays: 4 }).bay, 4.75);
});

test('bottenvåningen har egen indelning med butiker mot gatan', () => {
    const front = groundFloorPlan(20, 'classic', { street: true, seed: 3 });
    assert.ok(front.shops);
    assert.equal(front.cells.filter((c) => c.kind === 'door').length, 1);
    assert.ok(front.cells.some((c) => c.kind === 'shop'));
    assert.ok(Math.abs(front.cells.at(-1).u1 - 20) < 1e-9);
    const back = groundFloorPlan(20, 'classic', { street: false });
    assert.ok(!back.cells.some((c) => c.kind === 'shop'));
    assert.ok(!groundFloorPlan(10, 'wood').shops);
});

test('husbeskrivningen fylls i likadant varje gång', () => {
    const a = describeBuilding({ x0: 0, x1: 18, z0: 0, z1: 12, floors: 6, style: 'okänd' });
    const b = describeBuilding({ x0: 0, x1: 18, z0: 0, z1: 12, floors: 6, style: 'okänd' });
    assert.equal(a.style, 'classic');
    assert.equal(a.color, b.color);
    assert.equal(a.sides.length, 4);
    assert.equal(a.x, 9);
});

test('ljuslägena finns och okända lägen faller tillbaka', () => {
    assert.deepEqual([...MOOD_ORDER].sort(), ['bla_timmen', 'dag', 'gryning', 'regn', 'sen_eftermiddag']);
    assert.equal(resolveMood('storm'), 'regn');
    assert.equal(resolveMood('finns-inte'), DEFAULT_MOOD);
    assert.equal(resolveMood('toString'), DEFAULT_MOOD);
    assert.ok(isMood('regn') && !isMood(null));
    assert.ok(MOODS.regn.rain > 0 && MOODS.dag.rain === 0);
    assert.ok(MOODS.bla_timmen.windows > MOODS.dag.windows);
    assert.equal(MOODS.gryning.lamps, 1);
});

test('solen står i sydväst på eftermiddagen och i öster i gryningen', () => {
    const [x, y, z] = sunVector(MOODS.sen_eftermiddag.azimuth, MOODS.sen_eftermiddag.elevation);
    assert.ok(x < 0 && z < 0 && y > 0 && y < 0.3);
    assert.ok(sunVector(MOODS.gryning.azimuth, 5)[0] > 0.9);
});

test('ljuset tonar mjukt mellan lägen', () => {
    const mid = blendMoods(MOODS.dag, MOODS.regn, 0.5);
    assert.equal(mid.rain, 0.5);
    assert.equal(blendMoods({ ...MOODS.dag, azimuth: 350 }, { ...MOODS.dag, azimuth: 10 }, 0.5).azimuth, 360);
    const m = new MoodMixer('dag');
    m.set('regn', 2);
    assert.ok(m.update(1));
    assert.ok(m.current.rain > 0.4 && m.current.rain < 0.6);
    m.update(1);
    assert.equal(m.current, MOODS.regn);
    assert.equal(m.update(1), false);
    m.set('bla_timmen');
    assert.equal(m.current, MOODS.bla_timmen);
});

test('kvalitetsnivåerna följer prestandabudgeten', () => {
    const [lo, mid, hi] = QUALITY_ORDER.map((id) => QUALITY_LEVELS[id]);
    assert.deepEqual([lo, mid, hi].map((q) => q.budget.drawCalls), [150, 300, 500]);
    assert.deepEqual([lo, mid, hi].map((q) => q.budget.triangles), [300000, 800000, 1500000]);
    assert.deepEqual([lo, mid, hi].map((q) => q.pixelRatio), [1, 1.5, 2]);
    assert.deepEqual([lo, mid, hi].map((q) => q.viewDistance), [150, 250, 400]);
    assert.ok(!lo.shadowMapSize && lo.bakedShadows && !lo.post);
    assert.ok(mid.post && !mid.ao && !mid.bloom && mid.shadowRange === 60);
    assert.ok(hi.ao && hi.bloom && hi.headlights && !mid.headlights);
    assert.deepEqual([30, 100, 300].map((d) => lodLevel(d, mid)), [0, 1, 2]);
    assert.ok(withinBudget({ drawCalls: 100, triangles: 1000 }, lo));
    assert.ok(!withinBudget({ drawCalls: 151, triangles: 1000 }, lo));
});

test('kvaliteten väljs automatiskt och kan låsas', () => {
    assert.equal(detectQuality({ gpu: 'Google SwiftShader' }), 'low');
    assert.equal(detectQuality({ gpu: 'NVIDIA GeForce RTX 3060' }), 'high');
    assert.equal(detectQuality({ gpu: 'Intel UHD' }), 'medium');
    assert.deepEqual(resolveQuality({ search: '?quality=high', stored: 'low' }), { id: 'high', auto: false });
    assert.deepEqual(resolveQuality({ search: '?quality=x', stored: 'low' }), { id: 'low', auto: false });
    assert.equal(resolveQuality({}).auto, true);
    assert.equal(nextQuality('high'), 'low');
    assert.equal(lowerQuality('low'), null);
    const slow = new FrameBudget({ minFps: 30, window: 2, warmup: 1 });
    let hit = false;
    for (let i = 0; i < 40; i++) hit ||= slow.sample(0.1);
    assert.ok(hit);
    const fast = new FrameBudget({ minFps: 30, window: 2, warmup: 1 });
    for (let i = 0; i < 400; i++) assert.ok(!fast.sample(1 / 60));
});

test('gatunätet hittar korsningar, övergångsställen och fria trottoarer', () => {
    const net = grid();
    assert.equal(net.junctions().length, 2);
    assert.ok(net.junctions().every((j) => j.arms.length === 4));
    assert.ok(net.crossings().length >= 4);
    assert.ok(net.onAsphalt(50, 5) && !net.onAsphalt(50, 6));
    assert.equal(net.distance(50, 10), 4.5);
    const main = net.roads[0];
    assert.equal(main.dead0, true);
    assert.equal(net.clearRuns(main).length, 2);
    for (const road of net.roads) {
        for (const side of [-1, 1]) {
            for (const [a, b] of net.sidewalkRuns(road, side)) {
                const p = roadPoint(road, (a + b) / 2, side * (road.half + road.walk / 2));
                assert.ok(!net.onAsphalt(p.x, p.z));
            }
        }
    }
    // Österut ligger höger sida i söder.
    assert.ok(roadPoint(main, 0, rightSide(main, 1)).z < 0);
});

test('gatumöbler står utanför körbanan och smala gator kan få hängande lyktor', () => {
    const net = grid();
    const f = placeStreetFurniture(net, { treeChance: 0.5 });
    assert.ok(f.lamps.length > 10 && f.trees.length > 5 && f.signals.length > 0);
    for (const p of [...f.lamps, ...f.trees, ...f.props, ...f.signals]) assert.ok(!net.onAsphalt(p.x, p.z));
    assert.deepEqual(placeStreetFurniture(net, { treeChance: 0.5 }), f);
    const hung = placeStreetFurniture(net, { hanging: () => true });
    assert.ok(hung.lamps.some((l) => l.span > 0));
    assert.equal(placeStreetFurniture(net, { free: () => false }).lamps.length, 0);
});

test('kameran flyttas närmare vid en vägg', () => {
    const wall = [{ x0: -5, x1: 5, z0: -10, z1: -4, height: 15 }];
    assert.equal(cameraClearance(wall, 0, 20, 0, 6.2, 2.1), 6.2);
    const d = cameraClearance(wall, 0, 0, 0, 6.2, 2.1);
    assert.ok(d < 4 && d >= 2.2);
    assert.equal(cameraClearance(wall, 0, 0, 0, 6.2, 30), 6.2);
});

test('hjälpfunktioner', () => {
    assert.equal(makeRng(5)(), makeRng(5)());
    assert.equal(chunkKey(150, -1), '1,-1');
    assert.deepEqual(runs(0, 10, 1, (s) => s < 3 || s > 7), [[0, 3], [7, 10]]);
});

test('den nuvarande staden översätts till kartdata', () => {
    const map = createLegacyMap();
    assert.ok(map.buildings.length > 40);
    map.buildings.forEach((b, i) => {
        assert.ok(FACADE_STYLES[b.style]);
        for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) assert.ok(!map.network.onAsphalt(x, z));
        for (const s of Object.values(CITY_PLOTS)) assert.ok(!insideRect(b, s.x, s.z, 4));
        for (const o of map.buildings.slice(i + 1)) assert.ok(!overlaps(b, o, -0.01));
    });
    assert.ok(map.groundAt(44, 74));
    assert.equal(map.groundAt(-199, -111), null);
});

test('bara adaptern känner till den gamla kartan', () => {
    for (const f of readdirSync(here('.'))) {
        if (!f.endsWith('.js') || f.endsWith('.test.js') || f.startsWith('legacy')) continue;
        assert.ok(!/from '\.\.\//.test(readFileSync(here(f), 'utf8')), f);
    }
});

test('alla texturer finns, har licens och ryms i laddningsbudgeten', () => {
    const dir = here('../../../img/city/');
    const licenses = readFileSync(new URL('LICENSES.md', dir), 'utf8');
    for (const l of LAYERS) {
        if (l.generated) continue;
        assert.ok(licenses.includes(`| ${l.id} |`), l.id);
        for (const k of ['color', 'normal', 'arm']) assert.ok(existsSync(new URL(`${l.id}-${k}.jpg`, dir)), `${l.id}-${k}`);
    }
    for (const s of Object.values(SURFACES)) assert.ok(s[1] >= 0 && s[1] < LAYERS.length);
    for (const s of Object.values(FACADE_STYLES)) assert.ok(SURFACES[s.wall] && SURFACES[s.base]);
    const bytes = readdirSync(dir).reduce((n, f) => n + statSync(new URL(f, dir)).size, 0);
    assert.ok(bytes < 15e6);
});
