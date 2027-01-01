/**
 * Tester för 3D-koordinater och byggherrens uppdragsbrief.
 * WebGL krävs inte – reglerna ska gå att köra i Node.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    BUILDING_DEPTH,
    CONSTRUCTION_PLANE_Z,
    physicsToWorld,
    worldToPhysics,
    clampBuildZ,
    memberThicknessMeters,
    byggherreBrief,
    defaultCameraRig,
    clampPitch,
    clampDistance,
    overviewDistance,
    pairCutawayLayers,
    nodeMeshIds,
    visibleStructureHit,
    memberShowsThroughTerrain
} from './coords3d.js';
import { LEVELS } from './levels.js';
import { MATERIALS } from '../engine/materials.js';

test('fysikens punkt behåller djupet i 3D', () => {
    const w = physicsToWorld(3.5, 6.4, 4.2);
    assert.equal(w.x, 3.5);
    assert.equal(w.y, 6.4);
    assert.equal(w.z, 4.2);
    const back = worldToPhysics(w.x, w.y, w.z);
    assert.equal(back.x, 3.5);
    assert.equal(back.y, 6.4);
    assert.equal(back.z, 4.2);
    const origin = physicsToWorld(1, 2);
    assert.equal(origin.z, CONSTRUCTION_PLANE_Z);
});

test('byggplanet kan flyttas i djupled inom tomten', () => {
    assert.equal(clampBuildZ(4), 4);
    assert.equal(clampBuildZ(99), 18);
    assert.equal(clampBuildZ(-99), -18);
    assert.ok(BUILDING_DEPTH >= 6, `förväntade husdjup, fick ${BUILDING_DEPTH}`);
});

test('pelare är grövre än strävor i 3D-vyn', () => {
    const col = memberThicknessMeters(MATERIALS.column_wood);
    const strut = memberThicknessMeters(MATERIALS.strut_wood);
    assert.ok(col > strut, `pelare ${col} ska vara grövre än sträva ${strut}`);
});

test('byggherrens brief för nivå 1 kräver höjd, budget och höststorm', () => {
    const brief = byggherreBrief(LEVELS[0]);
    assert.equal(brief.role, 'Byggherre');
    assert.match(brief.project, /Villa Solbacken/);
    assert.equal(brief.targetHeight, 6.5);
    assert.equal(brief.budget, 320000);
    assert.match(brief.goal, /6\.5 m/);
    assert.match(brief.scenario, /Höststorm/);
});

test('kampanjens byggherrekrav skärps med nivån', () => {
    const early = byggherreBrief(LEVELS[0]);
    const late = byggherreBrief(LEVELS[5]);
    assert.ok(late.targetHeight > early.targetHeight);
    assert.ok(late.budget > early.budget);
});

test('tom nivå ger en säker byggherrebrief', () => {
    const brief = byggherreBrief(null);
    assert.equal(brief.role, 'Byggherre');
    assert.equal(brief.targetHeight, 0);
});

test('kamerariggen tittar snett mot tomten och håller pitch/avstånd inom gränser', () => {
    const rig = defaultCameraRig(6.5);
    assert.ok(rig.yaw > 0.3 && rig.yaw < 1.2);
    assert.ok(rig.pitch > 0.45 && rig.pitch < 0.8);
    assert.ok(rig.distance > 20);
    assert.equal(clampPitch(-1), 0.08);
    assert.equal(clampPitch(3), 1.25);
    assert.equal(clampDistance(1), 8);
    assert.equal(clampDistance(999), 220);
});

test('översiktskameran backar när konstruktionen är hög', () => {
    const low = overviewDistance(40, 16, 48);
    const tall = overviewDistance(40, 48, 48);
    assert.ok(tall > low, `hög stomme ${tall} ska kräva större avstånd än ${low}`);
});

test('geologiska lager paras efter typ när kolumner skiljer sig', () => {
    const pairs = pairCutawayLayers(
        [{ type: 'moraine', topY: 2, bottomY: 0 }, { type: 'bedrock', topY: 0, bottomY: -6 }],
        [{ type: 'sand', topY: 3, bottomY: 1 }, { type: 'moraine', topY: 1, bottomY: -1 }]
    );
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0][0].type, 'moraine');
    assert.equal(pairs[0][1].type, 'moraine');
});

test('nodmesh-id matchar exakt, inte som prefix', () => {
    const ids = nodeMeshIds('n12');
    assert.deepEqual(ids, ['n12']);
    assert.equal(ids.includes('n1'), false);
    assert.equal('n12'.startsWith('n1'), true);
});

test('synlig stomme vinner bara framför mark och fasad', () => {
    assert.equal(visibleStructureHit({
        meshDistance: 18,
        occluderDistance: 22
    }), true);
    assert.equal(visibleStructureHit({
        meshDistance: 24,
        occluderDistance: Infinity
    }), true);
    assert.equal(visibleStructureHit({
        meshDistance: 21,
        occluderDistance: 16
    }), false);
    assert.equal(visibleStructureHit({
        meshDistance: 18,
        occluderDistance: 16,
        drawnOnTop: true
    }), true);
    assert.equal(visibleStructureHit({
        meshDistance: 24,
        occluderDistance: 16,
        drawnOnTop: true
    }), true);
});

test('bara helt begravda delar eller pålar ritas genom marken', () => {
    assert.equal(memberShowsThroughTerrain(-4, -1.2, 0, 0, false), true);
    assert.equal(memberShowsThroughTerrain(-1.5, 4.2, 0, 0, false), false);
    assert.equal(memberShowsThroughTerrain(0, -6, 0, 0, true), true);
    assert.equal(memberShowsThroughTerrain(0.2, 6.4, 0, 0, false), false);
    assert.equal(memberShowsThroughTerrain(1.5, -0.2, 2.0, 0.0, false), true);
    assert.equal(memberShowsThroughTerrain(-0.2, 3.0, 0.0, 0.5, false), false);
});
