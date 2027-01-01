/**
 * 3D-bärverk: längd, pelarlutning, stabilitet och djupstagning.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from './physics.js';
import { EnvironmentEngine } from './environment.js';
import { getSoil } from './materials.js';

function simulate(physics, env, seconds, dt = 0.05) {
    for (let t = 0; t < seconds; t += dt) {
        physics.step(dt, env);
    }
}

function buildBox(physics, { depth = 4, braced = true } = {}) {
    const xs = [0, 4];
    const zs = [0, depth];
    const ys = [0, 3.2];
    const nodes = new Map();
    for (const x of xs) {
        for (const z of zs) {
            for (const y of ys) {
                const fixed = y === 0;
                nodes.set(`${x},${y},${z}`, physics.addNode(x, y, fixed, 'stiff_soil', z));
            }
        }
    }
    const n = (x, y, z) => nodes.get(`${x},${y},${z}`);
    for (const x of xs) {
        for (const z of zs) {
            physics.addMember(n(x, 0, z), n(x, 3.2, z), 'column_wood');
        }
    }
    for (const z of zs) {
        physics.addMember(n(0, 3.2, z), n(4, 3.2, z), 'wood');
        physics.addMember(n(0, 0, z), n(4, 0, z), 'wood');
    }
    for (const x of xs) {
        physics.addMember(n(x, 3.2, 0), n(x, 3.2, depth), 'wood');
        physics.addMember(n(x, 0, 0), n(x, 0, depth), 'wood');
    }
    if (braced) {
        physics.addMember(n(0, 0, 0), n(4, 3.2, 0), 'strut_wood');
        physics.addMember(n(0, 0, depth), n(4, 3.2, depth), 'strut_wood');
        physics.addMember(n(0, 0, 0), n(0, 3.2, depth), 'strut_wood');
        physics.addMember(n(4, 0, 0), n(4, 3.2, depth), 'strut_wood');
    }
    return nodes;
}

test('elementlängd räknas i tre dimensioner', () => {
    const physics = new PhysicsEngine();
    const a = physics.addNode(0, 0, true, null, 0);
    const b = physics.addNode(3, 4, false, null, 12);
    const member = physics.addMember(a, b, 'wood');
    assert.ok(member && !member.error);
    assert.ok(Math.abs(member.restLength - 13) < 1e-9, `restLength=${member.restLength}`);
});

test('pelare avvisas när den lutar i djupled', () => {
    const physics = new PhysicsEngine();
    const a = physics.addNode(0, 0, true, null, 0);
    const b = physics.addNode(0, 3, false, null, 3);
    const result = physics.addMember(a, b, 'column_wood');
    assert.equal(result.error, 'column_slope');
});

test('findNearestNode använder z när djup anges', () => {
    const physics = new PhysicsEngine();
    const front = physics.addNode(0, 2, false, null, 0);
    const back = physics.addNode(0, 2, false, null, 4);
    assert.equal(physics.findNearestNode(0.1, 2.1, 0.8), front);
    assert.equal(physics.findNearestNode(0.1, 2.1, 0.8, 3.8), back);
});

test('3D-låda står stabilt under egenvikt', () => {
    const physics = new PhysicsEngine();
    const nodes = buildBox(physics, { depth: 4, braced: true });
    simulate(physics, null, 2);
    assert.equal(physics.stats.brokenMembersCount, 0);
    const top = nodes.get('0,3.2,0');
    assert.ok(Math.abs(top.y - 3.2) < 0.2, `topp y=${top.y}`);
    assert.ok(Math.abs((top.z || 0) - 0) < 0.2, `topp z=${top.z}`);
    assert.ok(physics.stats.buildingDepth >= 3.5, `djup=${physics.stats.buildingDepth}`);
});

test('djupstagning minskar svaj när vinden har en z-komponent', () => {
    const planar = new PhysicsEngine();
    const spatial = new PhysicsEngine();
    const envA = new EnvironmentEngine();
    const envB = new EnvironmentEngine();
    envA.setDisasterLevels({ wind: 16, rain: 0, earthquake: 0, landslide: false });
    envB.setDisasterLevels({ wind: 16, rain: 0, earthquake: 0, landslide: false });

    // Plan ram i z = 0
    const xs = [0, 4];
    const ys = [0, 3.2];
    const planarNodes = [];
    for (const x of xs) {
        planar.addNode(x, 0, true, 'stiff_soil', 0);
        planarNodes.push(planar.addNode(x, 3.2, false, null, 0));
    }
    planar.addMember(planar.nodes[0], planar.nodes[1], 'column_wood');
    planar.addMember(planar.nodes[2], planar.nodes[3], 'column_wood');
    planar.addMember(planar.nodes[1], planar.nodes[3], 'wood');
    planar.addMember(planar.nodes[0], planar.nodes[3], 'strut_wood');

    buildBox(spatial, { depth: 4, braced: true });
    simulate(planar, envA, 4);
    simulate(spatial, envB, 4);

    const planarSwayZ = Math.max(...planar.nodes.map(n => Math.abs((n.z || 0) - (n.initialZ || 0))));
    const spatialSwayZ = Math.max(...spatial.nodes.map(n => Math.abs((n.z || 0) - (n.initialZ || 0))));
    assert.ok(
        spatialSwayZ < planarSwayZ,
        `djupstagad låda ska vaja mindre i z (${spatialSwayZ}) än plan ram (${planarSwayZ})`
    );
    assert.equal(spatial.stats.brokenMembersCount, 0);
});

test('markfriktion begränsar den samlade kraften i x och z', () => {
    const physics = new PhysicsEngine();
    const n = physics.addNode(0, -0.02, false, 'moraine', 0);
    n.fx = 0;
    n.fz = 0;
    n.groundGripX = -3;
    n.groundGripZ = -3;
    const fNormal = 12000;
    const soil = getSoil('moraine');
    physics._applyGroundFriction(n, fNormal, soil);
    const cap = (0.75 + 0.85 * soil.stiffness) * fNormal;
    assert.ok(
        Math.hypot(n.fx, n.fz) <= cap + 1e-6,
        `friktion ${Math.hypot(n.fx, n.fz)} ska inte överstiga ${cap}`
    );
});

test('vind lastar både x och z', () => {
    const physics = new PhysicsEngine();
    const env = new EnvironmentEngine();
    env.setDisasterLevels({ wind: 14, rain: 0, earthquake: 0, landslide: false });
    const n = physics.addNode(0, 4, false, null, 2);
    env.applyForces(physics.nodes, physics.members, 0.05);
    assert.ok(n.fx > 0, `fx=${n.fx}`);
    assert.ok(n.fz > 0, `fz=${n.fz}`);
});
