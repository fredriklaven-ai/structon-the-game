import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from '../engine/physics.js';
import { EnvironmentEngine } from '../engine/environment.js';
import { TerrainEngine, buildAnchorNodes } from '../engine/terrain.js';
import { PLOTS, USES, plotById, settleProject, usesForPlot } from './development.js';
import { defaultDesign, erectDesignedFrame } from './projektering.js';
import { designSchedule, scheduleSummary } from './project-view.js';
import {
    REFERENCE_PROJECTS, assessDelay, constructionSchedule, equivalentBays,
    frameSchedule, measureFrame, projectDays, referenceDays, standardDeadline
} from './schedule.js';

function build(plot, use, design = defaultDesign(plot, use)) {
    const physics = new PhysicsEngine();
    const terrain = new TerrainEngine(plot.ground);
    physics.terrain = terrain;
    for (const anchor of buildAnchorNodes(terrain, plot.ground)) {
        const node = physics.addNode(anchor.x, anchor.y, anchor.fixed, anchor.soil);
        node.isBedrockPinned = anchor.isBedrock || false;
        node.initialBedrockPinned = node.isBedrockPinned;
        node.isGroundAnchor = true;
    }
    assert.equal(erectDesignedFrame(physics, design, plot, use).ok, true);
    return physics;
}

const daysFor = (plot, use, physics) => projectDays(plot, use, {}, physics.members, (x) => physics.terrain.surfaceY(x));

const bar = (materialKey, [ax, ay, az], [bx, by, bz]) => ({
    materialKey, nodeA: { x: ax, y: ay, z: az }, nodeB: { x: bx, y: by, z: bz }
});

test('dagsformeln summerar alla poster', () => {
    const plot = plotById('flygstraket');
    assert.deepEqual(constructionSchedule(plot, { materialCount: 5, floors: 3, bays: 6, struts: true, piles: true }), {
        agreement: 6, lead: 10, setup: 2, floors: 3, bays: 3, struts: 2, piles: 2, total: 28
    });
});

test('ledtid och frister följer designen', () => {
    for (const plot of PLOTS) {
        const tight = plot.id === 'karrtomten' || plot.id === 'flygstraket';
        assert.equal(plot.materialLeadDays, tight ? 2 : 1, plot.id);
        assert.ok(REFERENCE_PROJECTS[plot.id], plot.id);
    }
    const table = { solbacken: [16, 13, 20], karrtomten: [20, 16, 19], flygstraket: [28, 24, 27] };
    for (const [id, [braced, open, deadline]] of Object.entries(table)) {
        const plot = plotById(id);
        const use = USES[REFERENCE_PROJECTS[id].useId];
        const design = defaultDesign(plot, use);
        assert.equal(plot.deadlineDays, deadline);
        assert.equal(referenceDays(plot), braced);
        assert.equal(referenceDays(plot, { struts: false }), open);
        // Dagens förvalda stomme ger samma dagar som referensprojektet.
        assert.equal(daysFor(plot, use, build(plot, use)), braced);
        assert.equal(daysFor(plot, use, build(plot, use, { ...design, struts: 'none' })), open);
        assert.equal(designSchedule(plot, use, design).total, braced);
    }
    for (const id of ['tegelkanten', 'hamnlaget', 'citylaget']) {
        const plot = plotById(id);
        assert.equal(plot.deadlineDays, standardDeadline(plot), id);
    }
});

for (const plot of PLOTS) {
    for (const use of usesForPlot(plot)) {
        test(`förvalet med strävor godkänns: ${plot.name}, ${use.name}`, () => {
            const design = defaultDesign(plot, use);
            assert.notEqual(design.struts, 'none');
            const physics = build(plot, use, design);
            const daysUsed = daysFor(plot, use, physics);
            assert.equal(designSchedule(plot, use, design).total, daysUsed);

            physics.foundGroundContactNodes();
            const env = new EnvironmentEngine();
            env.terrain = physics.terrain;
            env.setDisasterLevels(plot.testScenario);
            for (let t = 0; t < plot.testScenario.duration; t += 0.05) {
                physics.step(0.05, env);
                env.update(0.05);
            }
            // Sämsta möjliga slump: både fördyring och tillbud.
            const result = settleProject({
                plot, use, stats: physics.stats, members: physics.members, daysUsed,
                structureCost: physics.stats.totalCost, riskRoll: { overrun: 0, incident: 0 }
            });
            assert.equal(result.ok, true, result.reasons.join(' '));
            assert.equal(result.incident, true);
            assert.ok(result.rentPerSecond > 0);

            const calm = assessDelay(plot, daysUsed);
            const tight = (plot.id === 'karrtomten') || (plot.id === 'flygstraket' && use.id === 'apartments');
            assert.equal(calm.lateDays, tight ? 1 : 0);
            assert.equal(calm.delayCost, tight ? 22000 : 0);
        });
    }
}

test('handbyggd stomme räknas om till motsvarande fack', () => {
    const plot = plotById('tegelkanten');
    const use = USES.villa;
    const members = [];
    for (const x of [0, 4, 8]) {
        for (const z of [0, 4]) members.push(bar('column_wood', [x, 5, z], [x, 11.4, z]));
    }
    members.push(bar('wood', [0, 11.4, 0], [8, 11.4, 0]));
    assert.equal(equivalentBays(plot, use, 16), 6);
    const schedule = frameSchedule(plot, use, members, () => 5);
    assert.equal(schedule.bayCount, 12);
    assert.equal(schedule.floorCount, 2);
    assert.equal(schedule.total, 2 + 2 + 2 + 6);
    assert.equal(measureFrame(members).floors, 2);
});

test('sneda dragband räknas som strävor, raka gör det inte', () => {
    assert.equal(measureFrame([bar('tension_rod', [0, 0, 0], [4, 3.2, 0])]).struts, true);
    assert.equal(measureFrame([bar('tension_rod', [0, 0, 0], [0, 3.2, 0])]).struts, false);
});

test('bara använda material kostar ledtid när bygget har börjat', () => {
    const plot = plotById('karrtomten');
    const project = { orderedMaterials: ['concrete_cast', 'column_wood', 'wood', 'strut_wood', 'pile_driven'] };
    assert.equal(projectDays(plot, USES.villa, project, []), 10);
    const physics = build(plot, USES.villa, { ...defaultDesign(plot, USES.villa), struts: 'none' });
    assert.equal(projectDays(plot, USES.villa, project, physics.members, (x) => physics.terrain.surfaceY(x)), 16);
});

test('åtta sena dagar går, nio underkänns, och tillbud underkänner aldrig', () => {
    const plot = plotById('solbacken');
    assert.equal(assessDelay(plot, 20.5).lateDays, 1);
    assert.equal(assessDelay(plot, 28).tooLate, false);
    assert.equal(assessDelay(plot, 29).tooLate, true);
    assert.deepEqual(assessDelay(plot, 28, 2), { lateDays: 10, delayCost: 220000, tooLate: false });
    assert.equal(scheduleSummary(plot, 16).late, false);
    assert.match(scheduleSummary(plot, 21).text, /1 dag sent/);
});
