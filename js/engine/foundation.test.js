/**
 * Tester för grundläggning på mark: en byggnad på fast mark ska stå emot
 * sidolast (vind) utan att glida/välta, medan lös/blöt lera inte grundläggs
 * (kräver pålning).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from './physics.js';
import { EnvironmentEngine } from './environment.js';
import { TerrainEngine, buildAnchorNodes } from './terrain.js';
import { LEVELS } from '../game/levels.js';

function setupLevel(idx) {
    const lvl = LEVELS[idx];
    const physics = new PhysicsEngine();
    const environment = new EnvironmentEngine();
    const terrain = new TerrainEngine(lvl.ground);
    physics.terrain = terrain;
    environment.terrain = terrain;
    for (const n of buildAnchorNodes(terrain, lvl.ground)) {
        const node = physics.addNode(n.x, n.y, n.fixed, n.soil);
        node.isBedrockPinned = n.isBedrock || false;
        node.initialBedrockPinned = node.isBedrockPinned;
        node.isGroundAnchor = true;
    }
    return { lvl, physics, environment, terrain };
}

test('bärande basnod på fast mark grundläggs (blir fast) vid lastfas', () => {
    const { physics, terrain } = setupLevel(0); // Villa Solbacken, morän/grus
    const surf = terrain.surfaceY(0);
    const base = physics.addNode(0, surf, false);
    const top = physics.addNode(0, surf + 3, false);
    physics.addMember(base, top, 'wood');

    assert.equal(base.fixed, false, 'basnoden är fri i byggläge');
    physics.foundGroundContactNodes();
    assert.equal(base.fixed, true, 'basnoden grundläggs på fast mark inför lasten');
});

test('lös/blöt lera i bärzonen grundläggs INTE (kräver pålning)', () => {
    const { physics, terrain } = setupLevel(4); // Skyline Spire, blöt/lös lera
    const surf = terrain.surfaceY(0);
    const base = physics.addNode(0, surf, false);
    const top = physics.addNode(0, surf + 3, false);
    physics.addMember(base, top, 'wood');

    physics.foundGroundContactNodes();
    assert.equal(base.fixed, false, 'lera ska kräva pålning – ingen automatisk grundläggning');
});

test('grundlagd, strävad villa på fast mark står emot vindlast utan att glida', () => {
    const { lvl, physics, environment, terrain } = setupLevel(0);
    const y1 = 3.2, y2 = 6.4, depth = 4;
    const mk = (x, y, z = 0) => physics.addNode(x, y, false, null, z);
    const bases = [];
    for (const z of [0, depth]) {
        const b0 = mk(-3, terrain.surfaceY(-3), z), b1 = mk(0, terrain.surfaceY(0), z), b2 = mk(3, terrain.surfaceY(3), z);
        const l1 = [mk(-3, b0.y + y1, z), mk(0, b1.y + y1, z), mk(3, b2.y + y1, z)];
        const l2 = [mk(-3, b0.y + y2, z), mk(0, b1.y + y2, z), mk(3, b2.y + y2, z)];
        const add = (a, b, m) => physics.addMember(a, b, m);
        add(b0, l1[0], 'column_wood'); add(l1[0], l2[0], 'column_wood');
        add(b1, l1[1], 'column_wood'); add(l1[1], l2[1], 'column_wood');
        add(b2, l1[2], 'column_wood'); add(l1[2], l2[2], 'column_wood');
        add(l1[0], l1[1], 'wood'); add(l1[1], l1[2], 'wood');
        add(l2[0], l2[1], 'wood'); add(l2[1], l2[2], 'wood');
        add(b0, l1[1], 'strut_wood'); add(b1, l1[2], 'strut_wood');
        add(l1[0], l2[1], 'strut_wood'); add(l1[1], l2[2], 'strut_wood');
        bases.push(b0, b1, b2);
        if (z === 0) {
            bases.front = { b0, b1, b2, l1, l2 };
        } else {
            const front = bases.front;
            add(front.b0, b0, 'wood'); add(front.b1, b1, 'wood'); add(front.b2, b2, 'wood');
            add(front.l1[0], l1[0], 'wood'); add(front.l1[1], l1[1], 'wood'); add(front.l1[2], l1[2], 'wood');
            add(front.l2[0], l2[0], 'wood'); add(front.l2[1], l2[1], 'wood'); add(front.l2[2], l2[2], 'wood');
            add(front.b0, l1[0], 'strut_wood'); add(front.b2, l1[2], 'strut_wood');
            add(b0, front.l1[0], 'strut_wood'); add(b2, front.l1[2], 'strut_wood');
            add(front.l1[0], l2[0], 'strut_wood'); add(front.l1[2], l2[2], 'strut_wood');
            add(l1[0], front.l2[0], 'strut_wood'); add(l1[2], front.l2[2], 'strut_wood');
            add(front.l2[0], l2[2], 'strut_wood'); add(front.l2[2], l2[0], 'strut_wood');
        }
    }

    physics.resetToBlueprint();
    physics.foundGroundContactNodes();
    const sc = lvl.testScenario;
    environment.setDisasterLevels({ wind: sc.wind, rain: sc.rain, earthquake: sc.earthquake, landslide: sc.landslide });

    let t = 0; const dt = 1 / 60;
    while (t < sc.duration) { physics.step(dt, environment); environment.update(dt); t += dt; }

    const baseSlide = Math.max(...bases.filter(n => n && n.initialY != null).map(n => Math.hypot(n.x - n.initialX, (n.z || 0) - (n.initialZ || 0))));
    assert.ok(baseSlide < 0.5, `basen ska inte glida iväg (gled ${baseSlide.toFixed(2)} m)`);
    assert.equal(physics.stats.brokenMembersCount, 0, 'inga element ska brista');
    assert.ok(physics.stats.buildingHeight >= lvl.targetHeight - 0.5,
        `höjden ska hållas (blev ${physics.stats.buildingHeight} m)`);
});

test('påle till berg håller grundnoden vid skred', () => {
    const physics = new PhysicsEngine();
    const environment = new EnvironmentEngine();
    const plotGround = {
        seed: 91,
        leftX: -12,
        rightX: 12,
        surfaceY: 0,
        bedrockY: -5.4,
        surfaceAmp: 1.2,
        bedrockAmp: 1.4,
        soilType: 'soft_clay',
        soilLayers: [
            { type: 'soft_clay', share: 0.7 },
            { type: 'moraine', share: 0.3 }
        ]
    };
    const terrain = new TerrainEngine(plotGround);
    physics.terrain = terrain;
    environment.terrain = terrain;
    const surf = terrain.surfaceY(0);
    const head = physics.addNode(0, surf, false, 'soft_clay', 0);
    const tip = physics.addNode(0, terrain.bedrockY(0) - 0.4, false, 'bedrock', 0);
    physics.addMember(head, tip, 'pile_driven');
    assert.equal(tip.isBedrockPinned, true);
    assert.equal(head.isBedrockPinned, true);
    assert.equal(head.fixed, true);

    physics.removeMember(physics.members[0]);
    assert.equal(head.fixed, false);
    assert.equal(head.initialFixed, false);
    assert.equal(head.isBedrockPinned, false);
    assert.equal(head.initialBedrockPinned, false);
    assert.equal(head.pileHeadHeld, false);
});

test('bruten påle släpper grundnoden', () => {
    const physics = new PhysicsEngine();
    const terrain = new TerrainEngine({
        seed: 91, leftX: -12, rightX: 12, surfaceY: 0, bedrockY: -5.4,
        surfaceAmp: 0.2, bedrockAmp: 0.2, soilType: 'soft_clay'
    });
    physics.terrain = terrain;
    const head = physics.addNode(0, terrain.surfaceY(0), false, 'soft_clay', 0);
    const tip = physics.addNode(0, terrain.bedrockY(0) - 0.4, false, 'bedrock', 0);
    const pile = physics.addMember(head, tip, 'pile_driven');
    assert.equal(head.fixed, true);
    physics.breakMember(pile);
    assert.equal(head.fixed, false);
    assert.equal(head.isBedrockPinned, false);
    assert.equal(head.initialBedrockPinned, false);
    physics.resetToBlueprint();
    assert.equal(head.fixed, true);
    assert.equal(head.isBedrockPinned, true);
});

test('påle mellan två hållna grundnoder räknas inte som bergstöd', () => {
    const physics = new PhysicsEngine();
    const terrain = new TerrainEngine({
        seed: 91, leftX: -12, rightX: 12, surfaceY: 0, bedrockY: -5.4,
        surfaceAmp: 0.2, bedrockAmp: 0.2, soilType: 'soft_clay'
    });
    physics.terrain = terrain;
    const headA = physics.addNode(0, terrain.surfaceY(0), false, 'soft_clay', 0);
    const tipA = physics.addNode(0, terrain.bedrockY(0) - 0.4, false, 'bedrock', 0);
    const headB = physics.addNode(4, terrain.surfaceY(4), false, 'soft_clay', 0);
    const tipB = physics.addNode(4, terrain.bedrockY(4) - 0.4, false, 'bedrock', 0);
    const pileA = physics.addMember(headA, tipA, 'pile_driven');
    physics.addMember(headB, tipB, 'pile_driven');
    physics.addMember(headA, headB, 'pile_driven');
    assert.equal(headA.pileHeadHeld, true);
    physics.removeMember(pileA);
    assert.equal(headA.fixed, false);
    assert.equal(headA.isBedrockPinned, false);
    assert.equal(headB.fixed, true);
});

test('skarvad påle till berg håller grundnoden', () => {
    const physics = new PhysicsEngine();
    const terrain = new TerrainEngine({
        seed: 91, leftX: -12, rightX: 12, surfaceY: 0, bedrockY: -5.4,
        surfaceAmp: 0.05, bedrockAmp: 0.05, soilType: 'soft_clay'
    });
    physics.terrain = terrain;
    const surf = terrain.surfaceY(0);
    const head = physics.addNode(0, surf, false, 'soft_clay', 0);
    const splice = physics.addNode(0, surf - 2.2, false, 'soft_clay', 0);
    const tip = physics.addNode(0, terrain.bedrockY(0) - 0.4, false, 'bedrock', 0);
    physics.addMember(head, splice, 'pile_driven');
    const lower = physics.addMember(splice, tip, 'pile_driven');
    assert.equal(splice.pileHeadHeld, true);
    assert.equal(head.fixed, true);
    assert.equal(head.pileHeadHeld, true);
    physics.resetToBlueprint();
    assert.equal(head.fixed, true);
    assert.equal(head.isBedrockPinned, true);
    physics.removeMember(lower);
    assert.equal(head.fixed, false);
    assert.equal(head.isBedrockPinned, false);
    assert.equal(splice.pileHeadHeld, false);
});

test('påle mellan grundnoder i lutning överför inte bergstöd', () => {
    const physics = new PhysicsEngine();
    const terrain = new TerrainEngine({
        seed: 91, leftX: -12, rightX: 12, surfaceY: 0, bedrockY: -5.4,
        surfaceAmp: 1.6, bedrockAmp: 0.2, soilType: 'soft_clay'
    });
    physics.terrain = terrain;
    const highX = -2;
    const lowX = -8;
    assert.ok(terrain.surfaceY(highX) - terrain.surfaceY(lowX) > 0.45);
    const high = physics.addNode(highX, terrain.surfaceY(highX), false, 'soft_clay', 0);
    const low = physics.addNode(lowX, terrain.surfaceY(lowX), false, 'soft_clay', 0);
    const tipHigh = physics.addNode(highX, terrain.bedrockY(highX) - 0.4, false, 'bedrock', 0);
    const tipLow = physics.addNode(lowX, terrain.bedrockY(lowX) - 0.4, false, 'bedrock', 0);
    const pileHigh = physics.addMember(high, tipHigh, 'pile_driven');
    physics.addMember(low, tipLow, 'pile_driven');
    physics.addMember(high, low, 'pile_driven');
    assert.equal(high.pileHeadHeld, true);
    assert.equal(low.pileHeadHeld, true);
    physics.removeMember(pileHigh);
    assert.equal(high.fixed, false);
    assert.equal(high.isBedrockPinned, false);
    assert.equal(high.pileHeadHeld, false);
    assert.equal(low.fixed, true);
});
