import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CAR_START, CITY_PLOTS, createCar } from '../city.js';
import { createCompany } from '../development.js';
import { createEventBus } from '../events.js';
import { MissionEngine } from '../mission-engine.js';
import { findRoute, startNavigation } from '../navigation.js';
import { clampToRim, mapLayers, mapView, viewRadius } from './minimap.js';
import { ARROW_LEAD, arrowPoints, arrowSpans, callMarkup, contextMarkup, contextModel, guideMarkup, guideModel, kmh, plotHeldBack, streetName, subtitleAt, subtitlePages, walletMarkup } from './model.js';
import { linkMood } from './mood.js';
import { DrivePacer, LONG_DRIVE_SCENES, gapSeconds, revealIndex, upcomingDrive } from './pacing.js';
import { prepareDeparture, storyOptions } from './story-link.js';

const DATA = JSON.parse(readFileSync(new URL('../../../data/missions.json', import.meta.url), 'utf8'));

function engineWith(options = {}) {
    const company = createCompany();
    company.car = createCar();
    const engine = new MissionEngine(DATA, company, { awaitBriefing: true, ...options });
    engine.start({ car: company.car, driving: true });
    return engine;
}

test('minikartan vrider färdriktningen uppåt', () => {
    const car = { x: 10, z: 20, heading: Math.PI / 2 };
    const v = mapView(car, 180, 90);
    const ahead = v.project(30, 20), right = v.project(10, 0);
    assert.ok(Math.abs(ahead.x - v.cx) < 1e-9 && ahead.y < v.cy);
    assert.ok(right.x > v.cx && Math.abs(right.y - v.cy) < 1e-9);
    const [a, b, c, d, e, f] = v.matrix;
    const p = v.project(-7, 33);
    assert.ok(Math.abs(a * -7 + c * 33 + e - p.x) < 1e-9 && Math.abs(b * -7 + d * 33 + f - p.y) < 1e-9);
    assert.ok(viewRadius(20, true) > viewRadius(0, true));
    const rim = clampToRim({ x: 500, y: 90 }, 180, 10);
    assert.deepEqual([rim.x, rim.y, rim.clamped], [170, 90, true]);
    assert.equal(mapLayers().plots.length, Object.keys(CITY_PLOTS).length);
});

test('kassa, hyra, skuld och fart', () => {
    const company = createCompany();
    assert.doesNotMatch(walletMarkup(company), /Hyra|Skuld/);
    company.completed = [{ plotId: 'solbacken', rentPerSecond: 100 }];
    company.debt = 5000;
    assert.match(walletMarkup(company), /Hyra 6\s000\skr\/mån/);
    assert.match(walletMarkup(company), /Skuld 5\s000\skr/);
    assert.equal(kmh({ speed: -10 }), 36);
});

test('gamla kartan visar stadsdel och kontextrad', () => {
    assert.ok(streetName(CAR_START));
    const company = createCompany();
    company.car = { ...CITY_PLOTS.solbacken, speed: 0 };
    assert.match(contextMarkup(contextModel(company)), /<kbd>E<\/kbd>Titta på Solbacken/);
    company.ownedPlotIds.push('solbacken');
    assert.equal(contextModel(company).text, 'Öppna Solbacken');
    company.completed = [{ plotId: 'solbacken', useId: 'villa', rentPerSecond: 10 }];
    assert.equal(contextModel(company).action, false);
    assert.deepEqual(storyOptions({ company }, createEventBus()), { skipScenes: LONG_DRIVE_SCENES });
    assert.equal(prepareDeparture({ company, gameState: 'drive' }, engineWith()), false);
});

test('Cityläget väntar tills framkomstscenen är spelad', () => {
    const engine = engineWith();
    assert.ok(plotHeldBack(engine, 'citylaget'));
    assert.ok(!plotHeldBack(engine, 'hamnlaget'));
    engine.state.seen.push('m01_city');
    engine.state.queue.push({ id: 'm01_city', missionId: 'm01' });
    assert.ok(plotHeldBack(engine, 'citylaget'));
    engine.state.queue = [];
    assert.ok(!plotHeldBack(engine, 'citylaget'));
});

test('målrutan visar uppdrag, egen väg och fri körning', () => {
    const engine = engineWith();
    const company = engine.company;
    assert.match(guideMarkup(guideModel({ company, engine })), /data-hud="skip"/);
    engine.skip();
    const nav = { ...startNavigation(company.car, engine.target), story: true };
    const m = guideModel({ company, engine, nav });
    assert.equal(m.turn, nav.maneuver.text);
    assert.equal(guideModel({ company, engine }).canRoute, true);
    const own = guideModel({ company, engine, nav: startNavigation(company.car, 'tegelkanten') });
    assert.match(guideMarkup(own), /data-hud="stop"/);
    assert.match(guideMarkup(own), /Tillbaka till uppdraget/);
    assert.equal(guideModel({ company }).kicker, 'Fri körning');
});

test('samtal och sms hamnar vid minikartan', () => {
    const engine = engineWith();
    assert.match(callMarkup(engine.current), /Samtal.*Birger/);
    const sms = callMarkup({ ...engine.current, channel: 'sms', line: { speaker: 'amira', text: '<hej>' } });
    assert.match(sms, /&lt;hej&gt;/);
    assert.equal(callMarkup({ ...engine.current, channel: 'car' }), '');
});

test('långa repliker delas i bitar', () => {
    const text = 'Siffror går fortare. När första hyran har kommit in ses vi i Gamla stan. Jag bjuder på lunch.';
    assert.deepEqual(subtitlePages(text, 120), [text]);
    const pages = subtitlePages(text, 60);
    assert.ok(pages.length === 2 && pages.every((p) => p.length <= 60));
    assert.equal(pages.join(' '), text);
    assert.equal(subtitleAt(pages, 0), pages[0]);
    assert.equal(subtitleAt(pages, 1), pages[1]);
});

test('pilar visas bara de sista 40 metrarna före en sväng', () => {
    const route = { points: [{ x: 0, z: 0 }, { x: 0, z: 200 }, { x: 100, z: 200 }], cumulative: [0, 200, 300], length: 300, turns: [{ at: 200, side: 'right' }] };
    assert.deepEqual(arrowSpans(route, 0), []);
    const [[a, b]] = arrowSpans(route, 150);
    assert.equal(a, 200 - ARROW_LEAD);
    assert.ok(b > 200 && b < 215);
    assert.ok(arrowPoints(route, 150).length >= 8);
    assert.deepEqual(arrowSpans(route, 0, { all: true }), [[4, 110]]);
    assert.ok(findRoute(createCar(), 'solbacken'));
});

test('story_mood tonar över stadens ljus på två sekunder', () => {
    const calls = [];
    const gfx = { mood: 'dag', setMood(m, d) { this.mood = m; calls.push([m, d]); } };
    const bus = createEventBus();
    const restore = linkMood(bus, () => gfx);
    restore('dag');
    restore('gryning');
    bus.emit('story_mood', { mood: 'regn' });
    bus.emit('story_mood', { mood: 'okänt' });
    assert.deepEqual(calls, [['gryning', 0], ['regn', 2]]);
    const fixed = createEventBus();
    linkMood(fixed, () => gfx, '?mood=dag')('regn');
    fixed.emit('story_mood', { mood: 'bla_timmen' });
    assert.equal(calls.length, 2);
    linkMood(bus, () => null)('regn');
    bus.emit('story_mood', { mood: 'dag' });
});

test('tempot väntar in bilen och sprider samtalet', () => {
    assert.equal(gapSeconds(20, 20, 1), 0);
    assert.equal(gapSeconds(200, 10, 1), 10);
    assert.equal(gapSeconds(60, 10, 0), 0);
    const call = DATA.missions[1].scenes[0];
    assert.equal(revealIndex(call, call.lines), 2);

    const pacing = new DrivePacer(() => 60);
    const engine = engineWith({ pacing });
    engine.skip();
    const at = engine.location('centralplan');
    const car = { x: at.x, z: at.z, speed: 0 };
    engine.update(0, { car, driving: true });
    engine.skip();
    assert.equal(upcomingDrive(engine).id, 'depot');
    assert.equal(engine.current.id, 'm01_drive1');
    engine.update(3, { car, driving: true });
    assert.ok(pacing.holds(engine));
    car.speed = 8;
    engine.update(0.1, { car, driving: true });
    assert.ok(!pacing.holds(engine));
    for (let i = 0; i < 3; i++) engine.advance();
    engine.update(0.1);
    assert.ok(pacing.holds(engine));
    for (let i = 0; i < 120 && pacing.holds(engine); i++) engine.update(0.1);
    assert.ok(!pacing.holds(engine));
    assert.equal(engine.current.index, 3);
});

test('typsnittet ligger lokalt med licens', () => {
    const css = readFileSync(new URL('./drive-hud.css', import.meta.url), 'utf8');
    const files = [...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]);
    assert.equal(files.length, 2);
    for (const f of [...files, 'fonts/OFL.txt']) assert.ok(existsSync(new URL(f, import.meta.url)), f);
});

test('samtalen för långa sträckor hoppas över på gamla kartan', () => {
    const engine = engineWith(storyOptions({ company: createCompany() }, createEventBus()));
    for (const id of LONG_DRIVE_SCENES) {
        const { scene, missionId } = engine.scenes.get(id);
        assert.equal(engine.enqueue(scene, missionId), false);
    }
    assert.equal(engine.enqueue(engine.scenes.get('m01_drive1').scene, 'm01'), true);
    const saved = engine.restore({ current: { id: 'm01_drive2', missionId: 'm01', index: 1 }, queue: [{ id: 'm03_tobank', missionId: 'm03' }] });
    assert.equal(saved.current, null);
    assert.deepEqual(saved.queue, []);
});
