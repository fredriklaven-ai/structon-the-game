import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCar } from './city.js';
import { createCompany } from './development.js';
import { MissionEngine } from './mission-engine.js';
import { choiceLog, objectiveMarkup, objectiveModel, phoneMarkup, rewardNotice, routeGoal, sceneMarkup, subtitleMarkup, waitingForTalk } from './mission-hud.js';
import { findRoute, hasArrived, startNavigation, updateNavigation } from './navigation.js';

const DATA = JSON.parse(readFileSync(new URL('../../data/missions.json', import.meta.url), 'utf8'));
const engineAt = (story) => {
    const company = createCompany();
    company.car = createCar();
    if (story) company.story = { started: true, ...story };
    const engine = new MissionEngine(DATA, company);
    engine.start();
    return engine;
};
const flush = (e) => { while (e.current) e.current.choice ? e.choose(e.current.choice.options[0].id) : e.skip(); };

test('vägvisning fungerar till valfri plats', () => {
    const e = engineAt();
    const car = createCar();
    const { goal } = routeGoal(e);
    assert.equal(goal.landmarkId, 'centralplan');
    const nav = startNavigation(car, goal);
    assert.equal(nav.plotId, null);
    assert.equal(nav.place, goal);
    const off = updateNavigation(nav, { x: 94, z: 94, heading: 0 });
    assert.equal(off.rerouted, true);
    assert.equal(off.place, goal);
    assert.equal(updateNavigation({ ...nav, story: true }, { x: 94, z: 94, heading: 0 }).story, true);
    assert.equal(updateNavigation(nav, { x: goal.x, z: goal.z }).arrived, true);
    assert.equal(startNavigation({ x: goal.x, z: goal.z }, goal), null);
    assert.ok(findRoute(car, { x: 60, z: 94, radius: 6 }).length > 0);
});

test('varje körsträcka i akt I har en väg fram till målet', () => {
    const e = engineAt();
    let from = createCar();
    for (const m of DATA.missions) for (const o of m.objectives) {
        if (o.type !== 'drive_to') continue;
        const at = e.location(o.locationId);
        const goal = at.plotId || at;
        if (!hasArrived(from, goal)) {
            const route = findRoute(from, goal);
            assert.ok(route, at.id);
            const end = route.points.at(-1);
            assert.ok(hasArrived(end, goal), at.id);
            from = { ...end, heading: 0 };
        }
    }
});

test('målraden visar sväng, ankomst och hyra', () => {
    const e = engineAt();
    const car = createCar();
    const nav = startNavigation(car, routeGoal(e).goal);
    const model = objectiveModel(e, { car, nav });
    assert.equal(model.kicker, 'Uppdrag 1 · Nycklarna');
    assert.ok(model.icon && model.hint.includes('m'));
    assert.match(objectiveMarkup(objectiveModel(e, { car })), /Visa väg/);
    assert.match(objectiveModel(e, { car: { x: -3, z: 44 } }).hint, /stanna/);

    const company = createCompany();
    company.completed.push({ plotId: 'solbacken', useId: 'villa', rentPerSecond: 1000, collectedRent: 0 });
    company.story = { started: true, completed: ['m01', 'm02'] };
    const m3 = new MissionEngine(DATA, company);
    m3.start();
    company.completed[0].collectedRent = 5000;
    assert.equal(objectiveModel(m3).progress, 0.5);
});

test('ett pågående bygge någon annanstans går först', () => {
    const e = engineAt({ completed: ['m01'] });
    flush(e);
    e.company.active = { plotId: 'tegelkanten', useId: 'villa' };
    e.update(0, { car: { x: 28, z: 158, speed: 0 } });
    flush(e);
    assert.equal(routeGoal(e).goal, 'tegelkanten');
    assert.match(objectiveModel(e, { car: { x: 28, z: 158 } }).hint, /Tegelkanten först/);
    assert.match(objectiveModel(e, { driving: false }).text, /Solbacken/);
});

test('avståndet upprepas inte i målrutan', () => {
    const e = engineAt();
    const car = createCar();
    const hint = (text) => objectiveModel(e, { car, nav: { remaining: 100, maneuver: { kind: 'straight', text } } }).hint;
    assert.equal(hint('Rakt fram 100\u00a0m'), 'Rakt fram 100\u00a0m');
    assert.equal(hint('Sväng höger om 20 m'), 'Sväng höger om 20 m · 100\u00a0m kvar');
});

test('scen, undertext och telefon', () => {
    const e = engineAt();
    assert.match(subtitleMarkup(e.current), /Samtal · Birger Strand/);
    flush(e);
    e.update(0, { car: { x: -3, z: 44, speed: 0 } });
    assert.match(sceneMarkup(e.current), /Du kom\./);
    flush(e);
    e.update(0, { car: { x: 150, z: 36, speed: 0 } });
    e.skip();
    assert.match(sceneMarkup(e.current), /data-id="tvekar"/);
    flush(e);
    assert.equal(choiceLog(e).length, 1);
    e.state.inbox.push({ id: 'x', from: 'amira', text: '<b>hej</b>' });
    const phone = phoneMarkup(e);
    assert.match(phone, /&lt;b&gt;hej/);
    assert.match(phone, /Jag lyssnar/);
    assert.match(rewardNotice({ label: 'Kredit', amount: 600000, kind: 'credit' }).title, /600/);
});

test('målet visas när samtalet har sagt vart bilen ska', () => {
    const company = createCompany();
    company.car = createCar();
    const e = new MissionEngine(DATA, company, { awaitBriefing: true });
    e.start();
    assert.equal(e.objective, null);
    assert.equal(routeGoal(e), null);
    assert.ok(waitingForTalk(e));
    assert.match(objectiveMarkup(objectiveModel(e)), /Lyssna på Birger.*data-story="skip"/);
    for (let i = 0; i < 4; i++) e.advance();
    assert.equal(e.objective.id, 'pickup');
    assert.ok(!waitingForTalk(e));
    e.update(0, { car: { x: -3, z: 44, speed: 0 } });
    assert.ok(waitingForTalk(e));
    e.advance();
    assert.equal(e.current.id, 'm01_pickup');
});

test('står bilen redan vid målet spelas samtalet klart först', () => {
    const company = createCompany();
    company.car = { x: -17, z: -43, heading: 0, speed: 0 };
    company.story = { started: true, completed: ['m01', 'm02', 'm03'] };
    const e = new MissionEngine(DATA, company, { awaitBriefing: true });
    e.start();
    e.advance(); e.advance();
    assert.equal(e.current.id, 'm04_call');
    assert.ok(waitingForTalk(e));
    e.advance();
    assert.equal(e.current.id, 'm04_arrive');
});
