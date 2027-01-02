import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from '../engine/physics.js';
import { TerrainEngine, buildAnchorNodes } from '../engine/terrain.js';
import { PLOTS, USES } from './development.js';
import { buildGuide } from './build-guide.js';
import {
    assessLoad,
    defaultDesign,
    erectDesignedFrame,
    structureHasFloorBeams,
    structureHasStruts
} from './projektering.js';

function buildPlot(plot, use, design) {
    const physics = new PhysicsEngine();
    const terrain = new TerrainEngine(plot.ground);
    physics.terrain = terrain;
    for (const anchor of buildAnchorNodes(terrain, plot.ground)) {
        const node = physics.addNode(anchor.x, anchor.y, anchor.fixed, anchor.soil);
        node.isGroundAnchor = true;
    }
    const built = erectDesignedFrame(physics, design, plot, use);
    assert.equal(built.ok, true);
    return physics;
}

test('projekteringsgruppen reser villa med bjälklag och strävor', () => {
    const plot = PLOTS.find((item) => item.id === 'tegelkanten');
    const design = defaultDesign(plot, USES.villa);
    const physics = buildPlot(plot, USES.villa, design);
    const surfaceY = (x) => physics.terrain.surfaceY(x);
    assert.equal(structureHasFloorBeams(physics.members, surfaceY, design.floors), true);
    assert.equal(structureHasStruts(physics.members), true);
    assert.ok(physics.members.length > 20);
});

test('Tegelkanten-villa utan strävor klarar inte lastprovet', () => {
    const plot = PLOTS.find((item) => item.id === 'tegelkanten');
    const design = { ...defaultDesign(plot, USES.villa), struts: 'none' };
    const physics = buildPlot(plot, USES.villa, design);
    const load = assessLoad(physics.members, plot.testScenario, plot.ground);
    assert.equal(load.ok, false);
    assert.ok(load.broken > 0);
});

test('Tegelkanten-villa med bjälklag och strävor klarar lastprovet och blir redo', () => {
    const plot = PLOTS.find((item) => item.id === 'tegelkanten');
    const design = defaultDesign(plot, USES.villa);
    const physics = buildPlot(plot, USES.villa, design);
    const load = assessLoad(physics.members, plot.testScenario, plot.ground);
    assert.equal(load.ok, true);
    assert.equal(load.broken, 0);
    const guide = buildGuide({
        developmentMode: true,
        members: physics.members,
        plot,
        use: USES.villa,
        design,
        designed: true,
        surfaceY: (x) => physics.terrain.surfaceY(x),
        testScenario: plot.testScenario,
        ground: plot.ground
    });
    assert.equal(guide.id, 'ready');
    assert.equal(guide.ready, true);
});

test('Kärrtomten-villa med pålar klarar skredlasten', () => {
    const plot = PLOTS.find((item) => item.id === 'karrtomten');
    const design = defaultDesign(plot, USES.villa);
    assert.equal(design.piles, true);
    const physics = buildPlot(plot, USES.villa, design);
    const load = assessLoad(physics.members, plot.testScenario, plot.ground);
    assert.equal(load.ok, true, `brott=${load.broken} stress=${load.stress}`);
});
