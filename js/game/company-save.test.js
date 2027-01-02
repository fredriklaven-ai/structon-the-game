import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STARTING_CASH, buyPlot, chooseUse, createCompany, resumePlot } from './development.js';
import {
    COMPANY_BACKUP_KEY, COMPANY_SAVE_KEY, COMPANY_SAVE_VERSION, companyFromSave, readCompany, writeCompany
} from './company-save.js';

function memory(initial) {
    const data = new Map(initial === undefined ? [] : [[COMPANY_SAVE_KEY, initial]]);
    return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}
const quiet = (t) => t.mock.method(console, 'warn', () => {});

test('ny sparfil får versionsnummer och läses tillbaka oförändrad', () => {
    const storage = memory();
    const company = readCompany(storage);
    assert.equal(company.cash, STARTING_CASH);
    buyPlot(company, 'karrtomten');
    chooseUse(company, 'villa');
    company.active.trafficPlan = true;
    company.futureField = { step: 3 };
    assert.equal(writeCompany(company, storage), true);
    assert.equal(JSON.parse(storage.getItem(COMPANY_SAVE_KEY)).schemaVersion, COMPANY_SAVE_VERSION);
    const loaded = readCompany(storage);
    assert.equal(loaded.cash, company.cash);
    assert.deepEqual(loaded.riskRolls, company.riskRolls);
    assert.deepEqual(loaded.active, company.active);
    assert.equal(loaded.projects.karrtomten, loaded.active);
    assert.deepEqual(loaded.futureField, { step: 3 });
});

test('sparfil från tiden före exploateringsavtal laddas', () => {
    const loaded = readCompany(memory(JSON.stringify({
        cash: 987654,
        ownedPlotIds: ['solbacken', 'karrtomten'],
        completed: [{ plotId: 'karrtomten', useId: 'villa', profit: 456789 }],
        active: { plotId: 'solbacken', useId: 'villa', daysUsed: 17.5, orderedMaterials: ['wood', 'column_wood'], structureCost: 0 }
    })));
    assert.equal(loaded.schemaVersion, COMPANY_SAVE_VERSION);
    assert.equal(loaded.cash, 987654);
    assert.deepEqual(loaded.agreements, ['solbacken']);
    assert.equal(loaded.completed[0].profit, 456789);
    assert.ok(loaded.completed[0].rentPerSecond > 0);
    assert.equal(loaded.active.useId, 'villa');
    assert.deepEqual(loaded.active.orderedMaterials, ['wood', 'column_wood']);
    assert.equal(loaded.active.daysUsed, 6);
    assert.deepEqual(loaded.riskRolls, {});
    assert.equal(loaded.pendingSettlement, null);
});

test('sparfil utan version men med avtal behåller avtal, hyra och projektering', () => {
    const design = { frame: 'wood', floors: 2, spacing: 4, depth: 4, floorBeams: true, struts: 'strut_wood', piles: true };
    const active = { plotId: 'karrtomten', useId: 'villa', daysUsed: 26, orderedMaterials: ['wood'], structureCost: 0, design, designed: true };
    const loaded = companyFromSave({
        cash: -5000,
        ownedPlotIds: ['karrtomten', 'flygstraket'],
        completed: [{ plotId: 'solbacken', useId: 'villa', profit: -300000, area: 32, floors: 2, rentPerSecond: 435.2, structure: [], collectedRent: 1200 }],
        agreements: ['solbacken'],
        projects: { karrtomten: active, flygstraket: { plotId: 'flygstraket', useId: null, daysUsed: 0, orderedMaterials: [], structureCost: 0 } },
        rentBank: 0.4,
        active
    });
    assert.equal(loaded.cash, 0);
    assert.equal(loaded.debt, 5000);
    assert.deepEqual(loaded.agreements, ['solbacken']);
    assert.equal(Math.round(loaded.completed[0].rentPerSecond * 60), 100000);
    assert.equal(loaded.completed[0].collectedRent, 1200);
    assert.equal(loaded.rentBank, 0.4);
    assert.deepEqual(loaded.active.design, design);
    assert.equal(loaded.active.designed, true);
    assert.equal(loaded.projects.flygstraket.daysUsed, 0);
    assert.equal(resumePlot(loaded, 'karrtomten').ok, true);
});

test('ofullständiga fält fylls i och ett avslutat aktivt projekt släpps', () => {
    const loaded = companyFromSave({ cash: 'x', ownedPlotIds: null, completed: [null, { plotId: 'solbacken', useId: 'villa' }], active: { plotId: 'solbacken' }, riskRolls: { a: { overrun: 7 } } });
    assert.equal(loaded.cash, STARTING_CASH);
    assert.deepEqual(loaded.ownedPlotIds, []);
    assert.equal(loaded.completed.length, 1);
    assert.equal(loaded.active, null);
    assert.deepEqual(loaded.riskRolls, {});
});

test('oläslig eller nyare sparfil kopieras undan', (t) => {
    quiet(t);
    const broken = memory('{trasig');
    assert.deepEqual(readCompany(broken), createCompany());
    assert.equal(broken.getItem(COMPANY_BACKUP_KEY), '{trasig');

    const raw = JSON.stringify({ schemaVersion: 99, cash: 10 });
    const newer = memory(raw);
    assert.equal(readCompany(newer).cash, 10);
    assert.equal(newer.getItem(COMPANY_BACKUP_KEY), raw);

    const blocked = { getItem() { throw new Error('nej'); }, setItem() { throw new Error('nej'); } };
    assert.equal(readCompany(blocked).cash, STARTING_CASH);
    assert.equal(writeCompany(createCompany(), blocked), false);
});
