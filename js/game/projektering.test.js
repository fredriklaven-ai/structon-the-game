import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from '../engine/physics.js';
import { TerrainEngine, buildAnchorNodes } from '../engine/terrain.js';
import { PLOTS, USES } from './development.js';
import { LEVELS, SANDBOX_LEVEL } from './levels.js';
import { buildGuide } from './build-guide.js';
import {
    assessLoad,
    defaultDesign,
    erectDesignedFrame,
    interpretIntent,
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

test('sandlådans obegränsade lastprov fryser inte vägledningen', () => {
    const started = Date.now();
    const load = assessLoad([], SANDBOX_LEVEL.testScenario, SANDBOX_LEVEL.ground);
    assert.equal(load.skipped, true);
    assert.equal(load.unbounded, true);
    assert.equal(load.ok, false);
    assert.ok(Date.now() - started < 500);
});

test('kampanjens lastprov följer nivåns tillåtna spänning', () => {
    const plot = PLOTS.find((item) => item.id === 'tegelkanten');
    const design = defaultDesign(plot, USES.villa);
    const physics = buildPlot(plot, USES.villa, design);
    const scenario = LEVELS[0].testScenario;
    const measured = assessLoad(physics.members, scenario, plot.ground, 1);
    assert.ok(measured.stress > 0, `spänning=${measured.stress}`);
    const tight = assessLoad(physics.members, scenario, plot.ground, measured.stress / 2);
    const loose = assessLoad(physics.members, scenario, plot.ground, Math.min(1, measured.stress + 0.05));
    assert.equal(tight.ok, false);
    assert.equal(loose.ok, true);

    const guide = buildGuide({
        members: physics.members,
        buildingHeight: 6.4,
        targetHeight: 6.4,
        minFloors: 2,
        surfaceY: (x) => physics.terrain.surfaceY(x),
        testScenario: scenario,
        ground: plot.ground,
        maxStressAllowed: measured.stress / 2
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'load');
});

test('Kärrtomten-villa med pålar klarar skredlasten', () => {
    const plot = PLOTS.find((item) => item.id === 'karrtomten');
    const design = defaultDesign(plot, USES.villa);
    assert.equal(design.piles, true);
    const physics = buildPlot(plot, USES.villa, design);
    const load = assessLoad(physics.members, plot.testScenario, plot.ground);
    assert.equal(load.ok, true, `brott=${load.broken} stress=${load.stress}`);
});

test('gruppen läser avsikten och föreslår en styrbar stomme', () => {
    const plot = PLOTS.find((item) => item.id === 'tegelkanten');
    const result = interpretIntent('Tre våningar, pelare 4 m, djup 4,5 m, trästomme med bjälklag och trästrävor', plot, USES.villa);
    assert.equal(result.ok, true);
    assert.equal(result.design.floors, 3);
    assert.equal(result.design.spacing, 4);
    assert.equal(result.design.depth, 4.5);
    assert.equal(result.design.frame, 'wood');
    assert.equal(result.design.floorBeams, true);
    assert.equal(result.design.struts, 'strut_wood');
    assert.match(result.summary, /3 våningar/);
    const steered = { ...result.design, floors: 2, spacing: 3 };
    const physics = buildPlot(plot, USES.villa, steered);
    assert.equal(structureHasFloorBeams(physics.members, (x) => physics.terrain.surfaceY(x), steered.floors), true);
    assert.equal(structureHasStruts(physics.members), true);
    const load = assessLoad(physics.members, plot.testScenario, plot.ground);
    assert.equal(load.ok, true, `brott=${load.broken} stress=${load.stress}`);
});

test('gruppen sänker våningar som bygglovet inte tillåter', () => {
    const plot = PLOTS.find((item) => item.id === 'solbacken');
    const result = interpretIntent('fyra våningar med bjälklag och strävor', plot, USES.villa);
    assert.equal(result.ok, true);
    assert.equal(result.design.floors, 2);
    assert.match(result.notes.join(' '), /högst 2 våningar/);
});

test('kontor som ber om trä får en starkare stomme', () => {
    const plot = PLOTS.find((item) => item.id === 'citylaget');
    const result = interpretIntent('fyra våningar trästomme med bjälklag och strävor', plot, USES.office);
    assert.equal(result.ok, true);
    assert.notEqual(result.design.frame, 'wood');
    assert.match(result.notes.join(' '), /starkare stomme/);
});

test('tom avsikt ger inget förslag', () => {
    const plot = PLOTS.find((item) => item.id === 'tegelkanten');
    const result = interpretIntent('   ', plot, USES.villa);
    assert.equal(result.ok, false);
    assert.match(result.reason, /Beskriv huset/);
});

test('vägledningens lastprov räknar inte en hållen pålskarv som berg', () => {
    const ground = {
        seed: 91, leftX: -12, rightX: 12, surfaceY: 0, bedrockY: -5.4,
        surfaceAmp: 0.05, bedrockAmp: 0.05, soilType: 'soft_clay'
    };
    const physics = new PhysicsEngine();
    const terrain = new TerrainEngine(ground);
    physics.terrain = terrain;
    const surf = terrain.surfaceY(0);
    const head = physics.addNode(0, surf, false, 'soft_clay', 0);
    const splice = physics.addNode(0, surf - 2.2, false, 'soft_clay', 0);
    const tip = physics.addNode(0, terrain.bedrockY(0) - 0.4, false, 'bedrock', 0);
    const top = physics.addNode(0, surf + 3.2, false, 'soft_clay', 0);
    const upper = physics.addMember(head, splice, 'pile_driven');
    const lower = physics.addMember(splice, tip, 'pile_driven');
    const column = physics.addMember(head, top, 'column_wood');
    const scenario = { name: 'skred', wind: 12, earthquake: 0.3, landslide: true, duration: 6 };
    const held = assessLoad([upper, lower, column], scenario, ground);
    assert.equal(held.ok, true, `hel påle brott=${held.broken}`);
    const missing = assessLoad([upper, column], scenario, ground);
    assert.equal(missing.ok, false, 'utan den nedre pålen ska den hållna skarven inte bära grunden');
});
