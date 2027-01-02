import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { PLOTS, USES, settleProject } from './development.js';
import { pendingSettlement, bookSettlement, resolveSettlement } from './project-economy.js';

const plot = PLOTS.find(item => item.id === 'solbacken');
const use = USES.villa;
const members = [[-3, 0], [0, 0], [3, 4]].map(([x, z]) => ({
    materialKey: 'column_wood', nodeA: { x, y: 0, z }, nodeB: { x, y: 6.4, z }
}));
const stats = {
    buildingHeight: 6.4, buildingWidth: 6, buildingDepth: 4,
    brokenMembersCount: 0, maxStressRatio: 0.4, totalCost: 150000
};
function evaluate({ late = 0, overrides = {}, rng = () => 0.99 } = {}) {
    return settleProject({
        plot, use, stats: { ...stats, ...overrides }, members,
        daysUsed: plot.deadlineDays + late, structureCost: stats.totalCost, rng
    });
}
const company = () => ({
    schemaVersion: 1, cash: 1580000, ownedPlotIds: [plot.id], completed: [], agreements: [plot.id],
    active: { plotId: plot.id, useId: use.id, daysUsed: 20, designed: true,
        design: { floors: 2 }, orderedMaterials: ['column_wood'], structureCost: 0 }
});
const roundTrip = value => JSON.parse(JSON.stringify(value));

test('godkänt eller högst åtta dagar sent får samma intäkt; nio dagar ger kostnad men noll intäkt', () => {
    const onTime = evaluate();
    const eight = evaluate({ late: 8 });
    const nine = evaluate({ late: 9 });
    assert.equal(onTime.ok, true);
    assert.equal(eight.ok, true);
    assert.equal(eight.income, onTime.income);
    assert.equal(eight.income, 1632000);
    assert.equal(eight.profit, 993520);
    assert.equal(nine.ok, false);
    assert.equal(nine.income, 0);
    assert.equal(nine.profit, -660480);
    assert.equal(nine.delayCost - eight.delayCost, 22000);
    assert.match(nine.reasons.join(' '), /Tidsfristen/);
});

test('olycka, för hög spänning eller brott och otillåtet byggande ger ingen försäljningsintäkt', () => {
    for (const result of [
        evaluate({ rng: () => 0 }),
        evaluate({ overrides: { maxStressRatio: 0.95 } }),
        evaluate({ overrides: { brokenMembersCount: 1 } }),
        evaluate({ overrides: { buildingHeight: 2 } })
    ]) {
        assert.equal(result.ok, false);
        assert.equal(result.income, 0);
        assert.equal(result.profit, -result.totalCost);
        assert.ok(result.reasons.length > 0);
    }
});

test('avräkning och rapport är ett tillstånd; samma försök kan inte bokas två gånger', () => {
    const initial = company();
    const result = evaluate({ late: 9 });
    const booked = bookSettlement(initial, result, 'first');
    assert.equal(initial.cash, 1580000);
    assert.equal(booked.cash, initial.cash + result.profit);
    assert.equal(booked.active.pendingSettlement.id, 'first');
    assert.deepEqual(booked.active.pendingSettlement.result, result);
    assert.equal(bookSettlement(booked, result, 'second'), null);
    result.reasons.push('mutation');
    assert.notDeepEqual(booked.active.pendingSettlement.result.reasons, result.reasons);
});

test('efter omladdning återbetalar Bygg om exakt en gång utan att ändra äldre eller övriga projektdata', () => {
    const initial = company();
    const stored = roundTrip(bookSettlement(initial, evaluate({ late: 9 }), 'first'));
    const retry = resolveSettlement(stored, 'first', 'retry');
    assert.deepEqual(retry, initial);
    assert.equal(resolveSettlement(retry, 'first', 'retry'), null);
    assert.equal(resolveSettlement(retry, 'first', 'exit'), null);
    const second = bookSettlement(retry, evaluate({ late: 9 }), 'second');
    assert.equal(resolveSettlement(second, 'first', 'retry'), null);
    assert.equal(resolveSettlement(second, 'first', 'exit'), null);
    assert.deepEqual(resolveSettlement(second, 'second', 'retry'), initial);
});

test('Nästa fastighet behåller bokad kassa, registrerar godkänd tomt en gång, men inte underkänd', () => {
    const initial = company();
    for (const result of [evaluate(), evaluate({ late: 9 })]) {
        const saved = roundTrip(bookSettlement(initial, result, 'one'));
        if (result.ok) assert.equal(resolveSettlement(saved, 'one', 'retry'), null);
        const exit = resolveSettlement(saved, 'one', 'exit');
        assert.equal(exit.cash, saved.cash);
        assert.equal(exit.active, null);
        assert.equal(exit.completed.length, result.ok ? 1 : 0);
        assert.equal(resolveSettlement(exit, 'one', 'exit'), null);
        assert.equal(resolveSettlement(exit, 'one', 'retry'), null);
    }
});

// Node använder samma vendorerade Three.js-modul som HTML:s importmap.
// Testa verkliga StructonGame-metoder med minimal DOM och lokalStorage-dubbel,
// utan WebGL, konton eller verkliga sparfiler.
const hooks = registerHooks({
    resolve(specifier, context, next) {
        return next(specifier === 'three'
            ? new URL('../vendor/three.module.js', import.meta.url).href
            : specifier, context);
    }
});
globalThis.window = { addEventListener() {} };
const { StructonGame } = await import('./game.js');
hooks.deregister();

function harness(initial = company()) {
    const ids = new Map();
    const get = id => {
        if (!ids.has(id)) ids.set(id, { style: {}, addEventListener(type, cb) { this[type] = cb; } });
        return ids.get(id);
    };
    globalThis.document = { getElementById: get };
    let saved = JSON.stringify(initial);
    let writes = 0;
    let blocked = false;
    globalThis.localStorage = {
        getItem() { return saved; },
        setItem(_key, value) {
            if (blocked) throw new Error('test: storage unavailable');
            saved = value;
            writes++;
        }
    };
    function instance() {
        const game = Object.create(StructonGame.prototype);
        game.company = game.loadCompany();
        game.gameState = 'build';
        game.currentLevel = null;
        game.setDriveChrome = () => {};
        game.showToast = message => { game.toast = message; };
        game.stopTest = () => { game.gameState = 'build'; };
        game.enterCity = () => { game.gameState = 'drive'; };
        game.beginPropertyProject = (plotId, useId) => {
            game.resumed = { plotId, useId };
            game.gameState = 'build';
        };
        return game;
    }
    return { get, instance, writes: () => writes, storage: () => JSON.parse(saved),
        block: value => { blocked = value; } };
}

test('verklig start- och rapportcallback: återladdad rapport återför en gång och gammal knapp kan inte ändra nytt försök', () => {
    const original = roundTrip(bookSettlement(company(), evaluate({ late: 9 }), 'first'));
    const h = harness(original);
    const first = h.instance();
    first.showStartScreen();
    assert.equal(first.gameState, 'report');
    assert.equal(h.get('start-modal').style.display, 'none');
    assert.match(h.get('report-modal').innerHTML, /Tidsfristen överskreds/);
    const stale = h.get('report-retry-btn').click;
    stale();
    assert.equal(h.writes(), 1);
    assert.equal(first.company.cash, company().cash);
    assert.deepEqual(first.resumed, { plotId: plot.id, useId: use.id });
    assert.equal(h.storage().schemaVersion, 1);
    stale();
    assert.equal(h.writes(), 1);
    const second = bookSettlement(first.company, evaluate({ late: 9 }), 'second');
    assert.ok(first.commitSettlementState(second));
    const cash = first.company.cash;
    stale();
    assert.equal(first.company.cash, cash);
    assert.equal(pendingSettlement(first.company).id, 'second');
    const reloaded = h.instance();
    reloaded.showStartScreen();
    h.get('report-market-btn').click();
    assert.equal(reloaded.gameState, 'drive');
    assert.equal(h.storage().cash, cash);
    assert.equal(h.storage().active, null);
    assert.equal(h.storage().completed.length, 0);
});

test('godkänd återladdad rapport bokas inte igen och fastigheten registreras exakt en gång vid exit', () => {
    const h = harness(roundTrip(bookSettlement(company(), evaluate(), 'passed')));
    const reloaded = h.instance();
    reloaded.showStartScreen();
    assert.match(h.get('report-modal').innerHTML, /Fastigheten är klar/);
    const cash = reloaded.company.cash;
    const exit = h.get('report-market-btn').click;
    exit();
    exit();
    assert.equal(h.writes(), 1);
    assert.equal(h.storage().cash, cash);
    assert.deepEqual(h.storage().completed, [{ plotId: plot.id, useId: use.id, profit: evaluate().profit }]);
    assert.equal(h.storage().active, null);
});

test('skrivfel vid rapportval ändrar varken minne, lagrad kassa eller aktiv rapport', () => {
    const original = roundTrip(bookSettlement(company(), evaluate({ late: 9 }), 'first'));
    const h = harness(original);
    const game = h.instance();
    game.showStartScreen();
    h.block(true);
    h.get('report-retry-btn').click();
    assert.equal(h.writes(), 0);
    assert.deepEqual(h.storage(), original);
    assert.equal(game.company.cash, original.cash);
    assert.equal(pendingSettlement(game.company).id, 'first');
    assert.equal(game.gameState, 'report');
    h.block(false);
    h.get('report-retry-btn').click();
    assert.equal(h.writes(), 1);
    assert.equal(game.company.cash, company().cash);
});

test('äldre aktiv sparfil utan rapportmeta behåller kassa, avtal och projekt utan retroaktiv ändring', () => {
    const initial = company();
    const h = harness(initial);
    const game = h.instance();
    game.showStartScreen();
    assert.equal(h.get('start-modal').style.display, 'flex');
    assert.equal(game.company.cash, initial.cash);
    assert.deepEqual(game.company.active, initial.active);
    assert.equal(h.writes(), 0);
});

test('finishTest bokar endast ett resultat och ett skrivfel före första rapporten ändrar inte kassan', () => {
    const initial = company();
    initial.active.daysUsed = plot.deadlineDays + 9;
    const h = harness(initial);
    const game = h.instance();
    game.developmentMode = true;
    game.physics = { stats, members };
    game.environment = { reset() {} };
    game.audio = { updateWind() {}, updateEarthquake() {}, playVictory() {}, playAlarm() {} };
    game.gameState = 'test';
    h.block(true);
    game.finishTest();
    assert.equal(game.company.cash, initial.cash);
    assert.equal(h.storage().cash, initial.cash);
    assert.equal(pendingSettlement(game.company), null);
    assert.equal(game.gameState, 'build');
    h.block(false);
    game.gameState = 'test';
    game.finishTest();
    const saved = h.storage();
    assert.equal(saved.active.pendingSettlement.result.income, 0);
    assert.equal(saved.cash, initial.cash + saved.active.pendingSettlement.result.profit);
    assert.equal(game.gameState, 'report');
    game.finishTest();
    assert.equal(h.writes(), 1);
    assert.deepEqual(h.storage(), saved);
    h.get('report-market-btn').click();
    const afterExit = h.storage();
    game.finishTest();
    assert.deepEqual(h.storage(), afterExit);
    assert.equal(h.writes(), 2);
});
