import { test } from 'node:test';
import assert from 'node:assert/strict';
import './three-hooks.js';
import { makeRng, overlaps } from '../city-render/core.js';
import { FACADE_STYLES } from '../city-render/facade.js';
import { QUALITY_LEVELS } from '../city-render/quality.js';
import { BLOCK_KINDS, blockLots, cityBuildings, cityFurniture, generateCity, solidVolumes, splitRow } from './blocks.js';
import { BLOCKS, CLOCK_TOWER, PALACE, SIGNALS, STATION, inside, placeFor, places } from './map.js';
import { obstacles } from './collision.js';
import { streetPlan } from './street-plan.js';

const { MeshBuilder } = await import('../city-render/batch.js');
const { addBuilding, BuildingField } = await import('../city-render/buildings.js');
const { addCitylaget, buildLandmarks } = await import('./landmarks.js');
const { buildPlot, createWorld } = await import('./world.js');
const lib = { city: null, get: () => null };
const { city, outer } = cityBuildings();

const finite = (g) => g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite);

test('en rad delas utan glipor', () => {
    const rng = makeRng(3);
    for (const len of [10, 20, 50, 68, 155]) {
        const parts = splitRow(len, 30, rng);
        assert.equal(parts[0][0], 0);
        assert.equal(parts[parts.length - 1][1], len);
        parts.forEach(([a, b], i) => {
            assert.ok(b > a);
            if (i) assert.equal(a, parts[i - 1][1]);
        });
    }
});

test('City har 50–60 huskroppar oavsett frö', () => {
    for (const seed of [1890, 1, 2, 3, 42, 2027]) {
        const n = generateCity(seed).length;
        assert.ok(n >= 50 && n <= 60, `frö ${seed}: ${n}`);
    }
    assert.deepEqual(generateCity(5), generateCity(5));
});

test('husen ligger i sina kvarter och krockar inte', () => {
    const lots = places('plot').map((p) => p.lot);
    const all = [...city, ...outer];
    for (const b of city) {
        const k = BLOCKS.find((o) => o.id === b.block);
        assert.ok(inside(k, b.x0, b.z0, 1e-6) && inside(k, b.x1, b.z1, 1e-6), b.block);
        assert.ok(FACADE_STYLES[b.style] && b.floors >= 5 && b.floors <= 7);
        assert.ok(b.sides.some((s) => s.street), `${b.block} saknar gatusida`);
    }
    all.forEach((b, i) => {
        for (const o of [...all.slice(i + 1), ...lots, STATION, PALACE]) assert.ok(!overlaps(b, o, -0.01), `${b.block || b.style} överlappar`);
    });
    assert.deepEqual(blockLots(BLOCKS.find((b) => b.kind === 'park'), makeRng(1)), []);
});

test('kvarteren har sin karaktär', () => {
    const share = (kind, styles) => {
        const list = city.filter((b) => b.kind === kind);
        return list.filter((b) => styles.includes(b.style)).length / list.length;
    };
    assert.ok(share('hotel', ['classic', 'brick']) === 1 && share('station', ['classic', 'brick']) === 1);
    assert.ok(share('office', ['modern', 'glass']) > 0.5);
    assert.ok(city.filter((b) => b.kind === 'office').every((b) => b.office && b.roof === 'flat'));
    assert.ok(BLOCK_KINDS.housing);
});

test('grannhusens gavlar ramar in Cityläget', () => {
    const blank = city.flatMap((b) => b.sides.map((s, i) => (s.blank ? i : -1)).filter((i) => i >= 0));
    assert.deepEqual([...new Set(blank)].sort(), [0, 1, 3]);
});

test('kollisionen följer de genererade husen', () => {
    const boxes = obstacles();
    for (const b of solidVolumes()) assert.ok(boxes.some((o) => o.x0 === b.x0 && o.z0 === b.z0 && o.x1 === b.x1));
});

test('signaler står bara vid kartans signalkorsningar och lyktor på trottoaren', () => {
    const f = cityFurniture(), plan = streetPlan();
    assert.equal(f.signals.length, SIGNALS.length * 4);
    for (const p of [...f.lamps, ...f.signals, ...f.props]) assert.equal(plan.grid.valueAt(p.x, p.z)?.type, 'walk');
    for (const t of f.trees) assert.ok(!solidVolumes().some((b) => inside(b, t.x, t.z)));
});

test('husen ryms i budgeten för Mellan', () => {
    const field = new BuildingField(lib, [...city, ...outer]);
    let tris = 0;
    for (const b of city) {
        const set = new MeshBuilder();
        addBuilding(set, b, 0);
        tris += set.triangles;
        assert.ok(finite(set.build()));
    }
    // Hela City i full detalj, med skuggpass, ska rymmas. I bild syns bara en del.
    const budget = QUALITY_LEVELS.medium.budget;
    assert.ok(tris * 2 < budget.triangles, `${tris} trianglar`);
    assert.ok(field.chunks.length * 2 < budget.drawCalls / 2, `${field.chunks.length} rutor`);
});

test('landmärken och tomter byggs', () => {
    const g = buildLandmarks(lib, city);
    const station = g.getObjectByName('station').geometry;
    assert.ok(station.boundingBox.max.y >= CLOCK_TOWER.height - 0.5);
    assert.ok(g.getObjectByName('palace').geometry.boundingBox.max.y >= PALACE.height);
    for (const m of g.children) assert.ok(finite(m.geometry), m.name);
    const set = new MeshBuilder();
    addCitylaget(set, placeFor('citylaget').lot);
    assert.ok(set.triangles > 100);
    for (const p of places('plot')) {
        assert.ok(finite(buildPlot(lib, p, null).geometry));
        for (const useId of ['villa', 'apartments', 'office', 'shopping']) {
            const done = buildPlot(lib, p, { useId }, { width: 12, depth: 8, floors: 3 });
            assert.ok(done.geometry.boundingBox.max.y > 9 && finite(done.geometry), `${p.id} ${useId}`);
        }
    }
    const { map, extra } = createWorld(lib);
    assert.equal(map.buildings.length, city.length + outer.length);
    assert.ok(extra.children.length <= 6);
});
