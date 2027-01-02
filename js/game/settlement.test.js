import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyPlot, chooseUse, createCompany } from './development.js';
import { companyFromSave, serializeCompany } from './company-save.js';
import { bookSettlement, pendingSettlement, resolveSettlement, settleActiveProject } from './settlement.js';
import { reportMarkup } from './project-view.js';

const members = [[-3, 0], [0, 0], [3, 4]].map(([x, z]) => ({
    materialKey: 'column_wood', nodeA: { x, y: 0, z }, nodeB: { x, y: 6.4, z }
}));
const pass = { buildingHeight: 6.4, brokenMembersCount: 0, maxStressRatio: 0.4, totalCost: 100000 };
const fail = { ...pass, brokenMembersCount: 2 };

function company() {
    const c = createCompany();
    buyPlot(c, 'tegelkanten');
    chooseUse(c, 'villa');
    c.active.daysUsed = 12;
    c.riskRolls.tegelkanten = { overrun: 0, incident: 0 };
    return c;
}
const reload = (c) => companyFromSave(JSON.parse(serializeCompany(c)));

test('ett försök avräknas en gång och rapporten är fryst', () => {
    const c = company();
    const before = c.cash;
    const s = settleActiveProject(c, { stats: pass, members, id: 'a' });
    assert.equal(s.result.ok, true);
    assert.equal(c.cash, before - s.result.totalCost);
    assert.equal(c.completed.length, 1);
    assert.deepEqual(c.ownedPlotIds, []);
    assert.equal(c.projects.tegelkanten, undefined);
    assert.throws(() => { s.result.totalCost = 0; }, TypeError);
    assert.equal(settleActiveProject(c, { stats: pass, members, id: 'b' }), null);
    assert.equal(bookSettlement(c, s.result, 'b'), null);
    assert.equal(c.cash, before - s.result.totalCost);
});

test('rapporten överlever omladdning och stängs en gång', () => {
    const c = company();
    const s = settleActiveProject(c, { stats: pass, members, id: 'a' });
    const loaded = reload(c);
    assert.deepEqual(pendingSettlement(loaded), s);
    assert.ok(Object.isFrozen(pendingSettlement(loaded).result));
    assert.equal(resolveSettlement(loaded, 'a', 'retry'), null);
    assert.ok(resolveSettlement(loaded, 'a', 'close'));
    assert.equal(resolveSettlement(loaded, 'a', 'close'), null);
    assert.equal(loaded.cash, c.cash);
    assert.equal(loaded.completed.length, 1);
});

test('omförsök återför kostnaden en gång och ger samma riskutfall', () => {
    const c = company();
    const before = c.cash;
    const first = settleActiveProject(c, { stats: fail, members, id: 'a' });
    assert.equal(first.result.failure, 'structure');
    const loaded = reload(c);
    assert.ok(resolveSettlement(loaded, 'a', 'retry'));
    assert.equal(resolveSettlement(loaded, 'a', 'retry'), null);
    assert.equal(loaded.cash, before);
    assert.equal(settleActiveProject(loaded, { stats: fail, members, id: 'a' }), null);

    const second = settleActiveProject(loaded, { stats: fail, members, id: 'b' });
    assert.deepEqual(second.result, first.result);
    assert.equal(resolveSettlement(loaded, 'a', 'retry'), null);
    assert.ok(resolveSettlement(loaded, 'b', 'close'));
    assert.equal(loaded.cash, before - second.result.totalCost);
    assert.equal(loaded.active, null);
    assert.equal(loaded.projects.tegelkanten.useId, 'villa');
});

test('oläslig rapport spärrar inte sparfilen', () => {
    const c = company();
    settleActiveProject(c, { stats: fail, members, id: 'a' });
    const raw = JSON.parse(serializeCompany(c));
    raw.pendingSettlement.result.area = 'x';
    const loaded = companyFromSave(raw);
    assert.equal(pendingSettlement(loaded), null);
    assert.equal(loaded.cash, c.cash);
});

test('rapporten visar tillbud och skyddar text', () => {
    const c = company();
    const s = settleActiveProject(c, { stats: fail, members, id: 'a' });
    const html = reportMarkup({ ...s, result: { ...s.result, reasons: ['<b>fel</b>'] } }, { name: 'Tegelkanten' }, { name: 'Villa' });
    assert.match(html, /Tillbud under bygget/);
    assert.match(html, /&lt;b&gt;fel/);
    assert.match(html, /report-retry-btn/);
});
