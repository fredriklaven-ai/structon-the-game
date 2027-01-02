import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PhysicsEngine } from '../engine/physics.js';
import { TerrainEngine } from '../engine/terrain.js';
import { buildGuide } from './build-guide.js';
import { createCar, distToSegment, ROADS } from './city.js';
import { companyFromSave, serializeCompany } from './company-save.js';
import { USES, chooseUse, collectRent, createCompany, plotById, signAgreement } from './development.js';
import { createEventBus } from './events.js';
import { UNBRACED_STRESS, interimGuide, interimResult, startInterimTest, stepInterimTest, unbracedFrameHolds } from './interim-bracing.js';
import { connectMissions, frameState, loadMissions, worldFromGame } from './mission-bridge.js';
import { MissionEngine, resolveLocation, triggerMatches, validateMissions } from './mission-engine.js';
import { confirmPurchase } from './plot-purchase.js';
import { defaultDesign, erectDesignedFrame } from './projektering.js';
import { projectDays } from './schedule.js';
import { resolveSettlement, settleActiveProject } from './settlement.js';

const DATA = JSON.parse(readFileSync(new URL('../../data/missions.json', import.meta.url), 'utf8'));

function frame(plotId, patch = {}) {
    const plot = plotById(plotId);
    const physics = new PhysicsEngine();
    physics.terrain = new TerrainEngine(plot.ground);
    const design = { ...defaultDesign(plot, USES.villa), ...patch };
    erectDesignedFrame(physics, design, plot, USES.villa);
    return { plot, physics, design, surfaceY: (x) => physics.terrain.surfaceY(x) };
}

function harness(company = createCompany(), data = DATA) {
    company.car ||= createCar();
    const bus = createEventBus();
    const out = createEventBus();
    const h = { company, bus, world: { car: company.car, driving: true }, log: [], lines: [], rewards: [], moods: [], pick: 0 };
    out.on('story_scene_start', (e) => h.log.push(e.sceneId));
    out.on('story_reward', (e) => h.rewards.push(e));
    out.on('story_mood', (e) => h.moods.push(e.mood));
    Object.assign(h, connectMissions(data, company, bus, { events: out, world: () => h.world }));
    h.play = () => {
        for (let i = 0; i < 500 && h.engine.current; i++) {
            const now = h.engine.current;
            if (now.choice) h.engine.choose(now.choice.options[h.pick].id);
            else { h.lines.push(now.line.id); h.engine.advance(); }
        }
    };
    h.drive = (id, speed = 0) => {
        const at = h.engine.location(id);
        h.world = { car: { x: at.x, z: at.z, speed }, driving: true };
        h.tick(0);
    };
    h.goal = () => h.engine.objective && `${h.engine.mission.id}/${h.engine.objective.id}`;
    h.buy = (plotId) => assert.equal(confirmPurchase(company, plotId, bus).ok, true);
    h.work = (plotId, physics = null) => {
        h.world = { driving: false, siteId: plotId, frame: physics && frameState(company, physics.stats, physics.members) };
        h.tick(0);
    };
    h.settle = (f, stress) => {
        company.riskRolls[f.plot.id] = { overrun: 0.99, incident: 0.99 };
        company.active.daysUsed = projectDays(f.plot, USES.villa, {}, f.physics.members, f.surfaceY);
        const r = settleActiveProject(company, { stats: { ...f.physics.stats, maxStressRatio: stress }, members: f.physics.members });
        bus.emit('project_settled', { plotId: r.plotId, useId: r.useId, result: r.result });
        return r;
    };
    h.close = (r, action = 'close') => {
        resolveSettlement(company, r.id, action);
        bus.emit('report_closed', { plotId: r.plotId, useId: r.useId, ok: r.result.ok, action });
    };
    return h;
}

function playM01(h) {
    h.engine.start();
    h.play();
    h.drive('centralplan'); h.play();
    h.drive('hamnlaget'); h.play();
    h.bus.emit('map_opened'); h.play();
    h.drive('citylaget'); h.play();
}

function buildVilla(h, plotId, stress = 0.7) {
    h.drive(plotId); h.play();
    h.work(plotId);
    h.buy(plotId); h.play();
    signAgreement(h.company, plotId);
    h.bus.emit('agreement_signed', { plotId }); h.play();
    chooseUse(h.company, 'villa');
    h.bus.emit('use_chosen', { plotId, useId: 'villa' }); h.play();
    const f = frame(plotId);
    h.work(plotId, f.physics); h.play();
    h.bus.emit('oath_opened', { plotId }); h.play();
    h.bus.emit('oath_submitted', { plotId });
    h.bus.emit('load_test_started', { plotId }); h.play();
    const r = h.settle(f, stress); h.play();
    h.close(r); h.play();
    return r;
}

test('manusfilen är giltig och alla platser nås från vägnätet', async () => {
    assert.deepEqual(validateMissions(DATA), []);
    for (const [id, loc] of Object.entries(DATA.locations)) {
        const at = resolveLocation(loc, id);
        assert.ok(Math.min(...ROADS.map((r) => distToSegment(at.x, at.z, r))) <= at.radius, id);
    }
    assert.equal(resolveLocation({ plotId: 'solbacken', x: 0, z: 0 }).z, 158);
    assert.equal(resolveLocation({ landmarkId: 'okänd', x: 1, z: 2, radius: 5 }).x, 1);
    assert.equal(await loadMissions('x', async () => ({ ok: true, json: async () => DATA })), DATA);
    await assert.rejects(loadMissions('x', async () => ({ ok: false, status: 404 })));
});

test('uppdrag 1–4 går att spela från start till slut', () => {
    const h = harness();
    h.engine.start();
    assert.equal(h.goal(), 'm01/pickup');
    assert.equal(h.engine.current.channel, 'phone');
    assert.equal(h.engine.current.caller.shortName, 'Birger');
    h.tick(10);
    assert.equal(h.engine.current.index, 1);
    h.play();

    h.drive('centralplan', 15);
    assert.equal(h.goal(), 'm01/pickup');
    h.drive('centralplan', 1);
    assert.equal(h.engine.current.id, 'm01_pickup');
    assert.equal(h.engine.blocking, true);
    h.play();
    assert.equal(h.goal(), 'm01/depot');

    h.drive('hamnlaget');
    h.engine.skip();
    assert.equal(h.engine.current.choice.flag, 'm01_svar');
    assert.equal(h.engine.advance(), false);
    assert.equal(h.engine.choose('nej'), false);
    assert.equal(h.engine.choose('tvekar'), true);
    assert.equal(h.engine.current.line.id, 'm01_depot_21');
    h.play();
    assert.equal(h.goal(), 'm01/map');

    h.bus.emit('map_opened');
    h.drive('citylaget');
    assert.equal(h.engine.current.id, 'm01_map'); // onArrival: finish
    h.play();
    assert.equal(h.goal(), 'm02/arrive');

    buildVilla(h, 'solbacken', 0.3);
    assert.equal(h.goal(), 'm03/rent');
    assert.ok(h.lines.includes('m02_keys_03') && !h.lines.includes('m02_keys_04'));
    collectRent(h.company, 2); h.tick(0);
    assert.ok(h.engine.progress.value > 0);
    collectRent(h.company, 10); h.tick(0);
    assert.equal(h.engine.current.channel, 'sms');
    assert.equal(h.engine.state.inbox[0].from, 'amira');
    h.play();
    h.drive('gamla_stan'); h.play();
    h.drive('karrtomten'); h.play();
    assert.equal(h.goal(), 'm04/buy');
    assert.equal(h.rewards[0].kind, 'credit');
    assert.equal(h.rewards[0].amount, 600000);

    h.work('karrtomten');
    h.buy('karrtomten'); h.play();
    chooseUse(h.company, 'villa'); h.tick(0); h.play();
    h.bus.emit('design_changed', { plotId: 'karrtomten', field: 'piles', equals: false }); h.play();
    h.bus.emit('design_changed', { plotId: 'karrtomten', field: 'piles', equals: false });
    assert.equal(h.engine.current, null);
    const f = frame('karrtomten');
    h.work('karrtomten', f.physics); h.play();
    h.bus.emit('oath_submitted', { plotId: 'karrtomten' });

    h.close(h.settle(f, 1.5), 'retry'); h.play();
    assert.equal(h.goal(), 'm04/complete');
    const r = h.settle(f, 0.7); h.play();
    assert.equal(h.engine.mission.id, 'm04'); // Väntar på att rapporten stängs.
    h.close(r);
    assert.equal(h.engine.current.id, 'm04_done');
    h.play();

    assert.equal(h.engine.state.finished, true);
    assert.deepEqual(h.engine.state.completed, ['m01', 'm02', 'm03', 'm04']);
    assert.ok(h.engine.state.unlocked.includes('m05'));
    assert.equal(h.rewards.length, 2);
    assert.deepEqual(Object.keys(h.engine.state.flags).sort(), Object.keys(DATA.flags).sort());
    for (const id of ['m02_agree', 'm02_oath', 'm02_keys', 'quality_high', 'm03_marten', 'm04_frame', 'm04_nopiles', 'fail_structure', 'retry', 'm04_late', 'm04_end']) {
        assert.ok(h.log.includes(id), id);
    }
    assert.ok(h.log.indexOf('m02_keys') < h.log.indexOf('m03_call'));
    assert.deepEqual(h.moods, ['gryning', 'dag', 'regn', 'bla_timmen']);
});

test('onArrival drop avbryter samtalet vid ankomst', () => {
    const h = harness();
    h.engine.start(); h.play();
    h.drive('centralplan'); h.engine.skip();
    assert.equal(h.engine.current.id, 'm01_drive1');
    h.drive('hamnlaget');
    assert.equal(h.engine.current.id, 'm01_depot');
});

test('förloppet, valet och kön överlever omladdning', () => {
    const h = harness();
    h.engine.start(); h.play();
    h.drive('centralplan'); h.play();
    h.drive('hamnlaget');
    h.engine.skip(); h.engine.choose('lyssnar'); h.engine.advance();
    const again = harness(companyFromSave(JSON.parse(serializeCompany(h.company))));
    again.engine.start();
    assert.equal(again.engine.current.line.id, 'm01_depot_20');
    assert.equal(again.engine.state.flags.m01_svar, 'lyssnar');
    again.play();
    assert.equal(again.goal(), 'm01/map');
});

test('slutscenen spelas efter omladdning med öppen rapport', () => {
    const h = harness();
    playM01(h);
    h.drive('solbacken'); h.play();
    h.buy('solbacken'); signAgreement(h.company, 'solbacken'); chooseUse(h.company, 'villa'); h.play();
    const r = h.settle(frame('solbacken'), 0.7);
    const again = harness(companyFromSave(JSON.parse(serializeCompany(h.company))));
    again.engine.start(); again.play();
    assert.equal(again.engine.mission.id, 'm02');
    again.close(r);
    assert.equal(again.engine.current.id, 'm02_done');
});

test('redan byggda och köpta tomter hoppas över', () => {
    const company = createCompany();
    company.completed.push({ plotId: 'solbacken', useId: 'villa', rentPerSecond: 1000, collectedRent: 0 });
    company.ownedPlotIds.push('karrtomten');
    company.projects.karrtomten = { plotId: 'karrtomten', useId: 'villa', daysUsed: 0, orderedMaterials: [] };
    company.cash = 0;
    const h = harness(company);
    playM01(h);
    assert.ok(h.log.includes('already') && !h.log.includes('m02_call'));
    assert.equal(h.goal(), 'm03/rent');
    collectRent(company, 20); h.tick(0); h.play();
    h.drive('gamla_stan'); h.play();
    h.drive('karrtomten'); h.play();
    assert.ok(h.log.includes('m04_arrive'));
    assert.equal(h.goal(), 'm04/frame');
});

test('skyddsnätet betalas när uppdraget startar', () => {
    const company = createCompany();
    company.cash = 100000;
    const h = harness(company);
    playM01(h);
    assert.equal(h.rewards[0].kind, 'safety_net');
    assert.equal(company.cash, 1250000);
});

test('reaktioner: platsspecifik går först, andra tomter och avbrutna byggen', () => {
    const h = harness();
    h.engine.start(); h.play();
    confirmPurchase(h.company, 'citylaget', h.bus);
    assert.equal(h.engine.current.id, 'm01_try');
    assert.equal(h.engine.state.queue.length, 0);
    h.play();
    confirmPurchase(h.company, 'citylaget', h.bus);
    assert.equal(h.engine.current.id, 'no_cash');
    h.play();
    h.buy('tegelkanten');
    assert.equal(h.engine.current.id, 'other_plot');
    h.play();
    h.bus.emit('project_settled', { plotId: 'tegelkanten', result: { ok: false, failure: 'late', incident: true } });
    h.play();
    h.bus.emit('report_closed', { plotId: 'tegelkanten', ok: false, action: 'close' });
    h.play();
    assert.deepEqual(h.log.slice(-3), ['fail_late', 'incident', 'abandon']);
    h.bus.emit('project_settled', { plotId: 'tegelkanten', result: { ok: false, failure: 'structure' } });
    h.bus.emit('report_closed', { plotId: 'tegelkanten', ok: false, action: 'retry' });
    assert.equal(h.engine.current.id, 'retry');
});

test('useId filtrerar och trasigt tillstånd återställs', () => {
    assert.equal(triggerMatches({ event: 'x', useId: 'office' }, 'x', { useId: 'office' }), true);
    assert.equal(triggerMatches({ event: 'x', useId: 'office' }, 'x', { useId: 'villa' }), false);
    const company = createCompany();
    company.story = { started: true, missionId: 'borta', step: -2, queue: [{ id: 'nej' }], current: { id: 'nej' }, flags: 3 };
    const engine = new MissionEngine(DATA, company);
    engine.start();
    assert.equal(engine.mission.id, 'm01');
});

test('spelets läge översätts till motorn', () => {
    const company = createCompany();
    confirmPurchase(company, 'karrtomten', createEventBus());
    chooseUse(company, 'villa');
    const f = frame('karrtomten');
    const w = worldFromGame({ company, gameState: 'build', developmentMode: true, currentLevel: { development: { plotId: 'karrtomten' } }, physics: f.physics });
    assert.deepEqual(w.frame, { plotId: 'karrtomten', ok: true, piles: true });
    assert.equal(worldFromGame({ company, gameState: 'drive', plotMapOpen: true }).mapOpen, true);
});

test('Kärrtomten utan strävor håller med liten marginal tills vidare', () => {
    for (const [spacing, depth] of [[4, 4], [3, 3.5], [4, 4.5]]) {
        const f = frame('karrtomten', { struts: 'none', spacing, depth });
        f.physics.foundGroundContactNodes();
        const run = startInterimTest(f.physics, f.plot, USES.villa);
        assert.ok(run, `${spacing}x${depth}`);
        stepInterimTest(run, f.physics, 5);
        assert.equal(f.physics.stats.maxStressRatio, UNBRACED_STRESS);
        const h = harness();
        h.buy('karrtomten'); chooseUse(h.company, 'villa');
        const r = h.settle(f, interimResult(f.physics).maxStressRatio).result;
        assert.equal(r.ok, true);
        assert.equal(r.lateDays, 0);
        assert.equal(r.quality, 'low');
    }
    const holds = (f) => unbracedFrameHolds(f.plot, USES.villa, f.physics.members, f.surfaceY);
    assert.equal(holds(frame('karrtomten')), false);
    assert.equal(holds(frame('karrtomten', { struts: 'none', floorBeams: false })), false);
    assert.equal(holds(frame('solbacken', { struts: 'none' })), false);

    const f = frame('karrtomten', { struts: 'none' });
    const input = { developmentMode: true, plot: f.plot, use: USES.villa, design: f.design, designed: true, members: f.physics.members, surfaceY: f.surfaceY };
    const guide = interimGuide(buildGuide(input), input);
    assert.equal(guide.ready, true);
    assert.match(guide.next, /liten marginal/);
    const before = { ...input, designed: false, members: [] };
    assert.equal(interimGuide(buildGuide(before), before).id, 'assign');
});
