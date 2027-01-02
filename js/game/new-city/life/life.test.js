import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUALITY_LEVELS } from '../../city-render/quality.js';
import { obstacles } from '../collision.js';
import { SIGNALS, drivable, inside } from '../map.js';
import { streetPlan } from '../street-plan.js';
import { CAR, createVehicle, driveEnv, stepVehicle } from '../vehicle.js';
import { BUS_LOOP, BUS_STOPS, laneNetwork, sample } from './lanes.js';
import { Pedestrians, crowdFor } from './pedestrians.js';
import { clearance, createAssist, overlap } from './safety.js';
import { CYCLE, SPAWN, Traffic, signalState, trafficShare } from './traffic.js';
import { walkNetwork } from './walks.js';

const net = laneNetwork();
const run = (T, secs, focus = null, each) => { for (let t = 0; t < secs; t += 0.1) { T.update(0.1, focus); each?.(); } };
const fixed = (max, seed) => {
    const T = new Traffic({ max, seed });
    T.fixed = true;
    T.focus = { x: 80, z: 120 };
    T.populate();
    return T;
};

test('körfälten ligger till höger och hänger ihop', () => {
    for (const l of net.lanes) {
        const p = l.points[0];
        const side = (p.x - l.from.x) * l.fz - (p.z - l.from.z) * l.fx;
        assert.ok(side > 1, 'högertrafik');
        assert.ok(l.len > 12 && l.turns.length > 0);
    }
    for (const t of net.turns) for (const p of t.samples) assert.ok(drivable(p.x, p.z, 1), `sväng utanför vägen vid ${t.node.id}`);
    assert.equal(net.loop.length, BUS_LOOP.length);
    assert.ok(net.loop.every((l) => l.loop));
    assert.equal(net.stops.length, BUS_STOPS.length);
    for (const s of net.stops) assert.ok(s.s > 10 && s.s < s.lane.len - 6, s.id);
});

test('signalerna släpper aldrig fram båda riktningarna samtidigt', () => {
    const seen = new Set();
    for (let t = 0; t < CYCLE; t += 0.25) {
        const a = signalState(t, 'ew'), b = signalState(t, 'ns');
        seen.add(a);
        assert.ok(a === 'red' || b === 'red', `${t}: ${a}/${b}`);
    }
    assert.deepEqual([...seen].sort(), ['amber', 'green', 'ready', 'red']);
});

test('fem simulerade minuter utan köer som låser sig', () => {
    for (const seed of [1, 7]) {
        const T = fixed(QUALITY_LEVELS.high.vehicles, seed);
        assert.equal(T.cars.length, 32);
        let worst = 0;
        run(T, 300, null, () => {
            for (let i = 0; i < T.cars.length; i++) for (let j = i + 1; j < T.cars.length; j++) {
                const a = T.cars[i], b = T.cars[j];
                const hit = overlap(a, b);
                if (hit) worst = Math.max(worst, hit.depth);
            }
        });
        assert.ok(T.stats.longestWait < 75, `längsta stopp ${T.stats.longestWait}`);
        assert.ok(T.stats.passed > 500, `${T.stats.passed} passager`);
        assert.ok(T.stats.redStops > 5);
        assert.ok(T.stats.busStops >= 3, 'bussen stannar vid hållplatserna');
        assert.ok(worst < 0.6, `fordon överlappar ${worst}`);
        assert.ok(T.bus.seg.kind === 'turn' || T.bus.seg.loop);
    }
});

test('bilen stannar för rött och kör vid grönt', () => {
    const T = new Traffic({ max: 1 });
    T.fixed = true;
    const lane = net.lane('n45_165', SIGNALS[1]);
    T.time = 10;
    assert.equal(T.signal(lane.to, lane.axis), 'red');
    const car = T.spawn(lane, 10, 'estate');
    run(T, 15);
    assert.ok(car.seg === lane);
    assert.ok(car.v < 0.1 && lane.len - car.s - car.halfLength < 4);
    run(T, 20);
    assert.ok(T.stats.passed >= 1);
});

test('trafiken väjer i korsningar och stannar för spelaren', () => {
    const T = new Traffic({ max: 2 });
    T.fixed = true;
    const a = net.lane('n-40_85', 'n45_85'), b = net.lane('n45_20', 'n45_85');
    const c1 = T.spawn(a, a.len - 20, 'estate'), c2 = T.spawn(b, b.len - 20, 'estate');
    c1.next = a.turns.find((t) => t.dir === 'straight');
    c2.next = b.turns.find((t) => t.dir === 'straight');
    run(T, 15, null, () => assert.ok(!overlap(c1, c2)));
    assert.ok(T.stats.passed >= 2);

    const U = new Traffic({ max: 1 });
    U.fixed = true;
    const lane = net.lane('n45_165', 'n135_165');
    const car = U.spawn(lane, 5, 'small');
    const p = sample(lane, 45);
    const player = { x: p.x, z: p.z, heading: Math.PI / 2, speed: 0 };
    run(U, 8, player);
    assert.ok(car.v < 0.1 && p.x - car.x > car.halfLength + CAR.halfLength);
    // Står spelaren kvar länge tar sig bilen förbi.
    run(U, 25, player);
    assert.ok(U.stats.passed >= 1 || car.x > p.x);
});

test('poolen följer spelaren och håller taket', () => {
    const T = new Traffic({ max: 20 });
    const focus = { x: 90, z: 130, heading: 0, speed: 0 };
    T.update(0.05, focus);
    assert.equal(T.cars.length, 20);
    assert.ok(T.bus);
    for (const c of T.cars.slice(0, 5)) T.remove(c);
    const before = T.serial;
    run(T, 3, focus, () => {
        for (const c of T.cars) if (c.id > before && c.odo < 2) {
            const d = Math.hypot(c.x - focus.x, c.z - focus.z);
            assert.ok(d > SPAWN.near - 3 && d < SPAWN.far + 3, `dök upp på ${d} m`);
        }
    });
    assert.ok(T.pool.length > 0 || T.cars.length === 20);
    T.share = trafficShare('gryning');
    run(T, 60, focus);
    assert.ok(T.cars.length <= 7, `${T.cars.length} i gryningen`);
    T.update(0.05, { x: 400, z: 165, heading: 0, speed: 0 });
    assert.ok(T.cars.every((c) => Math.hypot(c.x - 400, c.z - 165) < SPAWN.drop));
});

test('gångnätet håller sig på trottoaren utom vid övergångsställen', () => {
    const W = walkNetwork(), grid = streetPlan().grid, obs = obstacles();
    assert.equal(W.edges.filter((e) => e.kind === 'cross').length, streetPlan().crossings.length);
    for (const e of W.edges) {
        if (e.kind === 'cross') continue;
        for (let s = 0; s <= e.len; s += 1) {
            const p = sample(e, s), v = grid.valueAt(p.x, p.z);
            assert.ok(v && v.type !== 'road', `${e.kind} i gatan vid ${p.x}, ${p.z}`);
            assert.ok(!obs.some((b) => inside(b, p.x, p.z)), `genom hinder vid ${p.x}, ${p.z}`);
        }
    }
});

test('gående rör sig, korsar gator och är tätast vid stationen', () => {
    const T = fixed(20, 3);
    const P = new Pedestrians({ max: 70, traffic: T });
    P.fixed = true;
    P.focus = { x: 40, z: 130 };
    P.populate();
    assert.equal(P.people.length, 70);
    const near = P.people.filter((p) => Math.hypot(p.x + 55, p.z - 122) < 80).length;
    const east = P.people.filter((p) => Math.hypot(p.x - 110, p.z - 122) < 80).length;
    assert.ok(near > east, `${near} vid stationen, ${east} österut`);
    assert.ok(P.people.some((p) => p.state === 'stand') && P.people.some((p) => p.bag));
    for (let t = 0; t < 180; t += 0.1) {
        T.update(0.1, null);
        P.update(0.1);
        for (const w of T.walkers) for (const c of T.cars) if (c.v > 3) assert.ok(!overlap(c, w), 'bil kör på gående');
    }
    assert.ok(P.crossed > 10, `${P.crossed} passager`);
    assert.ok(T.stats.longestWait < 90, `längsta stopp ${T.stats.longestWait}`);
});

test('i regn är färre ute och de flesta har paraply', () => {
    const P = new Pedestrians({ max: 40 });
    P.update(0.1, { x: 20, z: 130 });
    assert.equal(P.people.length, 40);
    P.setMood('regn');
    assert.ok(P.target < 40 && crowdFor('regn').share < 1);
    assert.ok(P.people.filter((p) => p.umbrella).length > 24);
});

test('gående väntar när spelarens bil närmar sig', () => {
    const P = new Pedestrians({ max: 1 });
    P.fixed = true;
    const e = walkNetwork().edges.find((k) => k.kind === 'cross' && !k.crossing.signal);
    const c = e.crossing;
    const p = P.spawn(e, 0, 1);
    p.state = 'wait';
    const car = { x: c.x + c.dx * 30, z: c.z + c.dz * 30, heading: Math.atan2(-c.dx, -c.dz), speed: 12 };
    for (let i = 0; i < 30; i++) P.update(0.1, car);
    assert.equal(p.state, 'wait');
    for (let i = 0; i < 30; i++) P.update(0.1, { ...car, x: c.x + 200 });
    assert.equal(p.state, 'walk');
});

test('spelarens bil bromsar mjukt och stannar före en gående', () => {
    try {
        for (const [kmh, dist] of [[30, 40], [50, 60], [90, 140], [50, 8], [20, 4]]) {
            const person = { x: 0, z: dist + CAR.halfLength, fx: 0, fz: 1, v: 0 };
            driveEnv.assist = createAssist({ people: [person], cars: [] });
            let car = { ...createVehicle({ x: 0, z: 0, heading: 0 }), speed: kmh / 3.6 };
            let peak = 0;
            for (let i = 0; i < 600; i++) {
                const v = car.speed;
                car = stepVehicle(car, { throttle: 1 }, 1 / 60, null);
                if (v > 0.5) peak = Math.max(peak, (v - car.speed) * 60);
                assert.ok(car.z + CAR.halfLength < person.z - 0.3, `${kmh} km/h nådde fram`);
            }
            assert.equal(car.speed, 0);
            assert.ok(car.assist && car.braking);
            if (dist >= 40) assert.ok(peak < 6, `hård inbromsning ${peak}`);
            // Det går att backa därifrån.
            for (let i = 0; i < 60; i++) car = stepVehicle(car, { throttle: -1 }, 1 / 60, null);
            assert.ok(car.speed < 0);
        }
        // Även bakåt.
        driveEnv.assist = createAssist({ people: [{ x: 0, z: -12 }], cars: [] });
        let car = createVehicle({ x: 0, z: 0, heading: 0 });
        for (let i = 0; i < 400; i++) car = stepVehicle(car, { throttle: -1 }, 1 / 60, null);
        assert.ok(car.z - CAR.halfLength > -12 && car.speed === 0);
        // Den som går på trottoaren bredvid påverkar inte.
        assert.equal(clearance(createVehicle({ x: 0, z: 0 }), [{ x: 3, z: 10 }]), Infinity);
    } finally { driveEnv.assist = null; }
});

test('spelarens bil kör inte igenom andra fordon', () => {
    try {
        const other = { x: 0, z: 20, fx: 0, fz: 1, v: 0, halfLength: 2.3, halfWidth: 0.9 };
        driveEnv.assist = createAssist({ people: [], cars: [other] });
        let car = { ...createVehicle({ x: 0, z: 0, heading: 0 }), speed: 10 };
        for (let i = 0; i < 300; i++) car = stepVehicle(car, { throttle: 1 }, 1 / 60, null);
        assert.ok(car.z < 20 - 4.4 && car.speed < 1);
    } finally { driveEnv.assist = null; }
});
