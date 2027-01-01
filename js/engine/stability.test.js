/**
 * Regression: korrekt byggd stomme får inte rasa av numerisk instabilitet.
 * Explicit fjäderintegration med kSim≈2.8e7 kräver tillräckligt många subSteps.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from './physics.js';
import { EnvironmentEngine } from './environment.js';

/** Enkel 2-plans trävilla med snedsträvor (L1-liknande). */
function buildBracedVilla(physics, { fixedFootings = true } = {}) {
    const xs = [-3.5, 0, 3.5];
    const ys = [0, 3.2, 6.4];
    const nodes = new Map();
    for (const x of xs) {
        for (const y of ys) {
            const fixed = fixedFootings && y === 0;
            nodes.set(`${x},${y}`, physics.addNode(x, y, fixed));
        }
    }
    const n = (x, y) => nodes.get(`${x},${y}`);

    for (const x of xs) {
        physics.addMember(n(x, 0), n(x, 3.2), 'column_wood');
        physics.addMember(n(x, 3.2), n(x, 6.4), 'column_wood');
    }
    for (const y of [3.2, 6.4]) {
        physics.addMember(n(-3.5, y), n(0, y), 'wood');
        physics.addMember(n(0, y), n(3.5, y), 'wood');
    }
    physics.addMember(n(-3.5, 0), n(0, 3.2), 'strut_wood');
    physics.addMember(n(3.5, 0), n(0, 3.2), 'strut_wood');
    physics.addMember(n(-3.5, 3.2), n(0, 6.4), 'strut_wood');
    physics.addMember(n(3.5, 3.2), n(0, 6.4), 'strut_wood');
    return nodes;
}

/** Samma villa med bakre ram och djupstag så 3D-vind kan tas upp. */
function buildBracedVilla3D(physics, { fixedFootings = true, depth = 4 } = {}) {
    const xs = [-3.5, 0, 3.5];
    const ys = [0, 3.2, 6.4];
    const zs = [0, depth];
    const nodes = new Map();
    for (const x of xs) {
        for (const y of ys) {
            for (const z of zs) {
                const fixed = fixedFootings && y === 0;
                nodes.set(`${x},${y},${z}`, physics.addNode(x, y, fixed, null, z));
            }
        }
    }
    const n = (x, y, z = 0) => nodes.get(`${x},${y},${z}`);

    for (const z of zs) {
        for (const x of xs) {
            physics.addMember(n(x, 0, z), n(x, 3.2, z), 'column_wood');
            physics.addMember(n(x, 3.2, z), n(x, 6.4, z), 'column_wood');
        }
        for (const y of [3.2, 6.4]) {
            physics.addMember(n(-3.5, y, z), n(0, y, z), 'wood');
            physics.addMember(n(0, y, z), n(3.5, y, z), 'wood');
        }
        physics.addMember(n(-3.5, 0, z), n(0, 3.2, z), 'strut_wood');
        physics.addMember(n(3.5, 0, z), n(0, 3.2, z), 'strut_wood');
        physics.addMember(n(-3.5, 3.2, z), n(0, 6.4, z), 'strut_wood');
        physics.addMember(n(3.5, 3.2, z), n(0, 6.4, z), 'strut_wood');
    }
    for (const x of xs) {
        for (const y of ys) {
            physics.addMember(n(x, y, 0), n(x, y, depth), 'wood');
        }
    }
    for (const x of [-3.5, 3.5]) {
        physics.addMember(n(x, 0, 0), n(x, 3.2, depth), 'strut_wood');
        physics.addMember(n(x, 0, depth), n(x, 3.2, 0), 'strut_wood');
        physics.addMember(n(x, 3.2, 0), n(x, 6.4, depth), 'strut_wood');
        physics.addMember(n(x, 3.2, depth), n(x, 6.4, 0), 'strut_wood');
    }
    physics.addMember(n(-3.5, 6.4, 0), n(3.5, 6.4, depth), 'strut_wood');
    physics.addMember(n(-3.5, 6.4, depth), n(3.5, 6.4, 0), 'strut_wood');
    return nodes;
}

function simulate(physics, env, seconds, dt = 0.05) {
    for (let t = 0; t < seconds; t += dt) {
        physics.step(dt, env);
    }
}

test('subSteps är tillräckligt högt för styva fjädrar', () => {
    const physics = new PhysicsEngine();
    assert.ok(physics.subSteps >= 40, `subSteps=${physics.subSteps}, behöver ≥40`);
});

test('träpelare under egenvikt exploderar inte numeriskt', () => {
    const physics = new PhysicsEngine();
    const a = physics.addNode(0, 0, true);
    const b = physics.addNode(0, 3.2, false);
    const c = physics.addNode(0, 6.4, false);
    physics.addMember(a, b, 'column_wood');
    physics.addMember(b, c, 'column_wood');
    simulate(physics, null, 2);
    assert.equal(physics.stats.brokenMembersCount, 0);
    assert.ok(Math.abs(b.y - 3.2) < 0.15, `mellannod y=${b.y}`);
    assert.ok(Math.abs(c.y - 6.4) < 0.2, `toppnod y=${c.y}`);
    // Tryck under egenvikt, inte absurda dragkrafter
    assert.ok(physics.members[0].force < 0, 'pelare ska vara i tryck');
    assert.ok(Math.abs(physics.members[0].force) < 50000, `force=${physics.members[0].force}`);
});

test('avstyvad L1-villa klarar höststorm (14 m/s) utan brott', () => {
    const physics = new PhysicsEngine();
    const env = new EnvironmentEngine();
    env.setDisasterLevels({ wind: 14, rain: 0.3, earthquake: 0, landslide: false });
    buildBracedVilla3D(physics, { fixedFootings: true });
    simulate(physics, env, 8);
    assert.equal(physics.stats.brokenMembersCount, 0);
    assert.ok(
        physics.stats.maxStressRatio < 0.85,
        `maxStressRatio=${physics.stats.maxStressRatio}`
    );
    assert.ok(
        physics.stats.buildingHeight >= 6.0,
        `höjden ska hållas, blev ${physics.stats.buildingHeight}`
    );
});

test('Coulomb-markfriktion begränsar glidning; fasta upplag står still', () => {
    const loose = new PhysicsEngine();
    const fixed = new PhysicsEngine();
    const envLoose = new EnvironmentEngine();
    const envFixed = new EnvironmentEngine();
    envLoose.setDisasterLevels({ wind: 14, rain: 0, earthquake: 0, landslide: false });
    envFixed.setDisasterLevels({ wind: 14, rain: 0, earthquake: 0, landslide: false });

    buildBracedVilla3D(loose, { fixedFootings: false });
    buildBracedVilla3D(fixed, { fixedFootings: true });
    for (const n of loose.nodes) { n._ix = n.x; n._iz = n.z || 0; }
    for (const n of fixed.nodes) { n._ix = n.x; n._iz = n.z || 0; }

    simulate(loose, envLoose, 8);
    simulate(fixed, envFixed, 8);

    const footDrift = (engine) =>
        Math.max(
            ...engine.nodes.filter((n) => n.initialY < 1).map((n) => Math.hypot(n.x - n._ix, (n.z || 0) - (n._iz || 0)))
        );

    // Statisk markfriktion (från main) ska hålla även lösa fötter inom rimlig drift
    assert.ok(footDrift(loose) < 1.0, `lösa fötter ska greppa marken, drift=${footDrift(loose)}`);
    assert.ok(footDrift(fixed) < 0.05, `fasta fötter ska stå still, drift=${footDrift(fixed)}`);
    assert.equal(loose.stats.brokenMembersCount, 0);
    assert.equal(fixed.stats.brokenMembersCount, 0);
});
