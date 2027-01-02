import { test } from 'node:test';
import assert from 'node:assert/strict';
import './three-hooks.js';
import { NODES, ROADS, SIGNALS, linksAt } from './map.js';
import { LEVEL, planHeight, streetPlan } from './street-plan.js';

const { buildCityStreets } = await import('./streets.js');
const plan = streetPlan();

test('ytorna täcker kartan utan överlapp', () => {
    let grid = 0, merged = 0;
    const g = plan.grid;
    for (let k = 0; k < g.nz; k++) for (let i = 0; i < g.nx; i++) if (g.at(i, k)) grid += (g.xs[i + 1] - g.xs[i]) * (g.zs[k + 1] - g.zs[k]);
    for (const c of plan.cells) merged += (c.x1 - c.x0) * (c.z1 - c.z0);
    assert.ok(Math.abs(grid - merged) < 1e-3);
});

test('korsningarna är täta och varje arm har körbana hela vägen', () => {
    for (const r of ROADS) {
        for (let s = 0.01; s < r.len; s += 1) {
            for (const w of [-r.halfWidth + 0.05, 0, r.halfWidth - 0.05]) {
                const v = plan.grid.valueAt(r.x1 + r.ux * s - r.uz * w, r.z1 + r.uz * s + r.ux * w);
                assert.equal(v?.type, 'road', `${r.name} vid ${s}`);
            }
        }
    }
    for (const id of Object.keys(NODES)) {
        const n = NODES[id], reach = Math.max(...linksAt(id).map((l) => l.road.halfWidth + l.road.sidewalk)) - 0.1;
        for (let a = -reach; a <= reach; a += 0.7) for (let b = -reach; b <= reach; b += 0.7) {
            // Inom gaturummet kring noden finns alltid en yta.
            const inArm = linksAt(id).some(({ to, road }) => {
                const o = NODES[to], dx = Math.sign(o.x - n.x), dz = Math.sign(o.z - n.z);
                const fwd = a * dx + b * dz, side = Math.abs(a * dz + b * dx);
                return fwd >= 0 && side < road.halfWidth + road.sidewalk;
            });
            if (inArm) assert.ok(['road', 'walk', 'corner'].includes(plan.grid.valueAt(n.x + a, n.z + b)?.type), `${id} ${a},${b}`);
        }
    }
    for (const c of plan.cells.filter((q) => q.value.type === 'corner')) {
        assert.ok(Math.abs(c.x1 - c.x0 - c.value.corner.r) < 1e-6 && Math.abs(c.z1 - c.z0 - c.value.corner.r) < 1e-6);
    }
});

test('trottoaren ligger över körbanan och signaler finns i två korsningar', () => {
    assert.equal(planHeight(0, 165), LEVEL.road);
    assert.equal(planHeight(0, 173), LEVEL.walk);
    assert.deepEqual([...new Set(plan.crossings.filter((c) => c.signal).map((c) => c.node))].sort(), [...SIGNALS].sort());
});

test('geometrin är tät och ryms i 30 ritanrop', () => {
    const group = buildCityStreets({ city: null, get: () => null }, { feet: [{ x0: 0, x1: 5, z0: 0, z1: 5 }] });
    assert.ok(group.children.length <= 30, `${group.children.length}`);
    // Summera den uppåtvända ytan på körbanans och trottoarens nivå.
    let area = 0;
    for (const m of group.children) {
        if (!m.name.startsWith('streets:')) continue;
        const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, s = m.geometry.attributes.aSurf, idx = m.geometry.index;
        for (let i = 0; i < idx.count; i += 3) {
            const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
            const y = p.getY(a);
            if (s.getX(a) > 3 || Math.abs(y - p.getY(b)) > 1e-6 || Math.abs(y - p.getY(c)) > 1e-6) continue;
            if (![0, LEVEL.road, LEVEL.walk].some((l) => Math.abs(l - y) < 1e-5)) continue;
            const cr = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
            assert.ok(cr >= -1e-3 && n.getY(a) > 0.9, 'ytan är vänd uppåt');
            area += cr / 2;
        }
    }
    const want = plan.cells.reduce((t, c) => t + (c.x1 - c.x0) * (c.z1 - c.z0), 0);
    assert.ok(Math.abs(area - want) / want < 1e-4, `${area} mot ${want}`);
});
