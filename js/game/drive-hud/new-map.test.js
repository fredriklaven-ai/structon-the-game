import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PhysicsEngine } from '../../engine/physics.js';
import { TerrainEngine } from '../../engine/terrain.js';
import { PLACES, START, createDriver, drivable, nearestRoad, placeFor, places } from '../new-city/map.js';

globalThis.location = { search: '?stad=ny' };
const city = await import('../city.js');
const nav = await import('../navigation.js');
const { USES, chooseUse, collectRent, createCompany, plotById, signAgreement } = await import('../development.js');
const { createEventBus } = await import('../events.js');
const { connectMissions, frameState } = await import('../mission-bridge.js');
const { routeGoal } = await import('../mission-hud.js');
const { confirmPurchase } = await import('../plot-purchase.js');
const { defaultDesign, erectDesignedFrame } = await import('../projektering.js');
const { projectDays } = await import('../schedule.js');
const { resolveSettlement, settleActiveProject } = await import('../settlement.js');
const { BAY_REACH, driveSeconds, faceRoute, goalSide, locateOnNewMap } = await import('./places.js');
const { prepareDeparture, storyOptions, talkHeld } = await import('./story-link.js');
const { contextModel, goalPoint, guideModel, streetName } = await import('./model.js');
const { mapLayers } = await import('./minimap.js');

const DATA = JSON.parse(readFileSync(new URL('../../../data/missions.json', import.meta.url), 'utf8'));
const locate = (id) => locateOnNewMap(DATA.locations[id], id);

test('manusets platser hamnar i den nya kartans fickor', () => {
    for (const [id, loc] of Object.entries(DATA.locations)) {
        const at = locate(id), p = placeFor(loc);
        assert.deepEqual([at.x, at.z, at.radius], [p.bay.x, p.bay.z, BAY_REACH], id);
        assert.ok(drivable(at.x, at.z, 1), id);
        if (loc.plotId) assert.equal(city.nearestPlot(at.x, at.z).id, loc.plotId);
    }
    assert.equal(locateOnNewMap({ x: 5, z: 5 }, 'okänd'), null);
    assert.equal(locateOnNewMap({ x: 5, z: 5 }, 'tegelkanten').x, PLACES.tegelkanten.bay.x);
});

test('starten ligger utanför alla tomters räckvidd', () => {
    assert.equal(city.nearestPlot(START.x, START.z), null);
    assert.ok(Math.hypot(START.x - PLACES.citylaget.bay.x, START.z - PLACES.citylaget.bay.z) > city.PLOT_REACH + 8);
    assert.equal(contextModel({ ...createCompany(), car: city.createCar() }), null);
    assert.equal(streetName(START), 'Citygatan');
});

test('vägvisningen når varje ficka och anger rätt sida', () => {
    for (const p of places()) {
        const goal = p.kind === 'plot' ? p.id : locateOnNewMap({ landmarkId: p.id }, p.id);
        const n = nav.startNavigation(city.createCar(), goal);
        const end = n.route.points.at(-1);
        assert.ok(Math.hypot(end.x - p.bay.x, end.z - p.bay.z) < 6, p.id);
        assert.ok(nav.hasArrived(p.bay, goal));
        assert.equal(goalPoint(goal).x, p.bay.x);
    }
    assert.equal(goalSide('citylaget', Math.PI / 2), 'right');
    assert.equal(goalSide('citylaget', -Math.PI / 2), 'left');
    assert.equal(nav.formatDistance(1240), '1,2\u00a0km');
    assert.equal(mapLayers().plots.length, 6);
});

test('en parkerad bil vänds mot rutten och ställs i höger körfält', () => {
    const car = city.createCar({ ...PLACES.citylaget.bay, heading: -Math.PI / 2, map: 'ny' });
    const pose = faceRoute(car, nav.findRoute({ x: car.x, z: car.z }, 'solbacken'));
    assert.ok(Math.abs(pose.heading - Math.PI / 2) < 0.01);
    assert.ok(pose.z < nearestRoad(car.x, car.z).z);
    assert.equal(faceRoute({ ...car, speed: 5 }, nav.findRoute({ x: car.x, z: car.z }, 'solbacken')), null);
    assert.equal(faceRoute({ ...car, ...pose }, nav.findRoute(pose, 'solbacken')), null);
});

test('kontextraden visas i fickan under 15 km/h', () => {
    const company = createCompany();
    company.car = { ...PLACES.solbacken.bay, speed: 4 };
    assert.equal(contextModel(company).text, 'Titta på Solbacken');
    company.car.speed = 5;
    assert.equal(contextModel(company), null);
    company.car = { ...PLACES.solbacken.bay, x: PLACES.solbacken.bay.x + 14, speed: 0 };
    assert.equal(contextModel(company), null);
});

function harness(pick = 0) {
    const company = createCompany();
    company.car = city.createCar();
    const moods = [];
    const game = { company, gameState: 'drive', navigation: null, cityView: { gfx: { mood: 'sen_eftermiddag', setMood(m, d) { this.mood = m; moods.push([m, d]); } } } };
    const bus = createEventBus(), out = createEventBus();
    const h = { company, game, bus, moods, heard: [], drives: {}, prompts: [], site: null };
    const world = () => h.site || { car: company.car, driving: true };
    const { engine } = connectMissions(DATA, company, bus, { events: out, world, awaitBriefing: true, ...storyOptions(game, out) });
    h.engine = engine;
    h.cut = [];
    const arrive = engine.onArrival.bind(engine);
    engine.onArrival = () => {
        for (const e of [engine.state.current, ...engine.state.queue]) if (e && engine.sceneOf(e).onArrival === 'drop') h.cut.push(e.id);
        arrive();
    };
    h.goal = () => engine.objective && `${engine.mission.id}/${engine.objective.id}`;
    h.tick = (dt = 0.05) => {
        engine.update(dt, world());
        const now = engine.current;
        if (now?.line && !talkHeld(engine) && h.heard.at(-1) !== now.line.id) h.heard.push(now.line.id);
        const c = contextModel(company, engine);
        if (c && engine.mission) h.prompts.push(`${engine.mission.id}:${c.plotId}`);
    };
    h.scenes = () => {
        let played = false;
        while (engine.blocking) {
            const now = engine.current;
            if (!now.blocking) { engine.skip(); continue; }
            played = true;
            if (now.choice) engine.choose(now.choice.options[pick].id); else engine.advance();
        }
        if (played) prepareDeparture(game, engine);
    };
    h.wait = (until, max = 60) => { for (let t = 0; t < max && !until(); t += 0.05) h.tick(); assert.ok(until(), `väntade vid ${h.goal()}`); };
    h.drive = (cruise = 13) => {
        h.wait(() => engine.objective?.type === 'drive_to');
        const key = h.goal(), route = routeGoal(engine);
        let n = nav.startNavigation(company.car, route.goal);
        assert.notEqual(n.maneuver.kind, 'uturn', key);
        assert.ok(guideModel({ company, nav: { ...n, story: true }, engine }).turn);
        const driver = createDriver(n.route.points, cruise);
        let t = 0;
        while (h.goal() === key && t < 120) {
            const input = n.arrived ? { throttle: company.car.speed > 0.5 ? -1 : 0, steer: 0 } : driver.input(company.car);
            company.car = city.stepCar(company.car, input, 0.05);
            n = nav.updateNavigation(n, company.car);
            assert.equal(n.rerouted, false, key);
            h.tick();
            t += 0.05;
        }
        assert.notEqual(h.goal(), key, `${key} nåddes inte`);
        h.drives[key] = t;
        company.car.speed = 0;
        h.scenes();
    };
    h.build = (plotId) => {
        const plot = plotById(plotId);
        h.site = { driving: false, siteId: plotId };
        assert.equal(confirmPurchase(company, plotId, bus).ok, true);
        h.scenes();
        signAgreement(company, plotId);
        bus.emit('agreement_signed', { plotId });
        chooseUse(company, 'villa');
        bus.emit('use_chosen', { plotId, useId: 'villa' });
        h.scenes();
        const physics = new PhysicsEngine();
        physics.terrain = new TerrainEngine(plot.ground);
        erectDesignedFrame(physics, defaultDesign(plot, USES.villa), plot, USES.villa);
        h.site.frame = frameState(company, physics.stats, physics.members);
        h.tick(); h.scenes();
        bus.emit('oath_submitted', { plotId });
        company.riskRolls[plotId] = { overrun: 0.99, incident: 0.99 };
        company.active.daysUsed = projectDays(plot, USES.villa, {}, physics.members, (x) => physics.terrain.surfaceY(x));
        const r = settleActiveProject(company, { stats: { ...physics.stats, maxStressRatio: 0.7 }, members: physics.members });
        assert.ok(r.result.ok);
        bus.emit('project_settled', { plotId, useId: r.useId, result: r.result });
        resolveSettlement(company, r.id, 'close');
        bus.emit('report_closed', { plotId, useId: r.useId, ok: true, action: 'close' });
        h.site = null;
        const site = city.plotSite(plotId);
        company.car = city.createCar({ x: site.x, z: site.z, heading: 0 });
        h.scenes();
    };
    return h;
}

const linesOf = (id, engine) => engine.visible(DATA.missions.flatMap((m) => m.scenes).find((s) => s.id === id).lines).map((l) => l.id);

for (const [cruise, pick] of [[13, 0], [25, 1]]) {
    test(`hela akt I går att köra på nya kartan i ${Math.round(cruise * 3.6)} km/h`, () => {
        const h = harness(pick);
        h.engine.start({ car: h.company.car, driving: true });
        h.drive(cruise);
        h.drive(cruise);
        assert.equal(h.goal(), 'm01/map');
        h.bus.emit('map_opened');
        h.drive(cruise);
        assert.equal(h.engine.current.id, 'm02_call');
        assert.ok(talkHeld(h.engine));
        assert.equal(guideModel({ company: h.company, engine: h.engine, held: true }).text, 'Telefonen ringer …');
        h.drive(cruise);
        assert.equal(contextModel(h.company, h.engine).primary, true);
        h.build('solbacken');
        assert.equal(h.goal(), 'm03/rent');
        collectRent(h.company, 30);
        h.drive(cruise);
        h.drive(cruise);
        h.wait(() => h.engine.blocking);
        h.scenes();
        h.build('karrtomten');
        assert.equal(h.engine.state.finished, true);
        for (const id of ['m01_drive1', 'm01_drive2', 'm03_tobank', 'm03_drive']) {
            for (const line of linesOf(id, h.engine)) assert.ok(h.heard.includes(line), `${line} hann inte höras`);
        }
        assert.equal(linesOf('m01_drive2', h.engine).length, 6);
        assert.equal(linesOf('m03_tobank', h.engine).length, 9);
        assert.deepEqual(h.cut, []);
        const order = (a, b) => assert.ok(h.heard.indexOf(a) >= 0 && h.heard.indexOf(a) < h.heard.indexOf(b), `${a} före ${b}`);
        order('m01_map_05', linesOf('m01_drive2', h.engine)[0]);
        order('m03_rent_01', 'm03_tobank_01');
        assert.ok(!h.prompts.includes('m01:citylaget'));
        assert.deepEqual(h.moods, [['gryning', 2], ['dag', 2], ['regn', 2], ['bla_timmen', 2]]);
        for (const [key, t] of Object.entries(h.drives)) assert.ok(t > 10 && t < 70, `${key}: ${t}`);
    });
}

test('körtiden uppskattas längs vägarna', () => {
    const t = driveSeconds(locate('centralplan'), locate('hamnlaget'));
    assert.ok(t > 35 && t < 60, String(t));
});
