import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from '../engine/physics.js';
import { TerrainEngine } from '../engine/terrain.js';
import { companyFromSave, serializeCompany } from './company-save.js';
import { CREDIT_STEPS, maxProjectCost, payCreditStep, paySafetyNet } from './credit.js';
import {
    PLOTS, USES, buyPlot, canBuyPlot, chooseUse, collectRent, createCompany, plotById, resumePlot, signAgreement, useById
} from './development.js';
import { ECONOMY, RENT_MONTH_SECONDS, charge, defaultArea, economicArea, qualityFor, refund, rentRuns } from './economy.js';
import { estimatesForPlot, referenceEstimate } from './estimate.js';
import { defaultDesign, erectDesignedFrame } from './projektering.js';
import { REFERENCE_PROJECTS, projectDays } from './schedule.js';
import { resolveSettlement, settleActiveProject } from './settlement.js';

const WORST = { overrun: 0, incident: 0 };
const SCRIPT = [
    { id: 'm02', plotId: 'solbacken' },
    { id: 'm03' },
    { id: 'm04', plotId: 'karrtomten' },
    { id: 'm05', plotId: 'tegelkanten' },
    { id: 'm06', plotId: 'flygstraket' },
    { id: 'm08', plotId: 'hamnlaget' },
    { id: 'm10', plotId: 'citylaget' }
];
const isDone = (company, id) => company.completed.some((item) => item.plotId === id);
const pickReference = (plot) => REFERENCE_PROJECTS[plot.id].useId;
const pickDearest = (plot) => estimatesForPlot(plot).sort((a, b) => b.total - a.total)[0].useId;

function develop(company, plotId, useId, { roll = WORST, stress = 0.7 } = {}) {
    const plot = plotById(plotId);
    const use = useById(useId);
    const opened = company.ownedPlotIds.includes(plotId) ? resumePlot(company, plotId) : buyPlot(company, plotId);
    assert.equal(opened.ok, true, `${plotId}: ${opened.reason}`);
    company.riskRolls[plotId] = roll;
    assert.equal(signAgreement(company, plotId).ok, true);
    assert.equal(chooseUse(company, useId).ok, true);
    const physics = new PhysicsEngine();
    physics.terrain = new TerrainEngine(plot.ground);
    erectDesignedFrame(physics, defaultDesign(plot, use), plot, use);
    company.active.daysUsed = projectDays(plot, use, {}, physics.members, (x) => physics.terrain.surfaceY(x));
    const report = settleActiveProject(company, { stats: { ...physics.stats, maxStressRatio: stress }, members: physics.members });
    resolveSettlement(company, report.id, 'close');
    assert.ok(company.cash >= 0);
    return report.result;
}

function play(company, missions, { pick = pickReference, before = () => {} } = {}) {
    for (const mission of missions) {
        before(mission);
        if (mission.plotId && !isDone(company, mission.plotId)) {
            paySafetyNet(company, mission.id, mission.plotId);
            assert.equal(develop(company, mission.plotId, pick(plotById(mission.plotId))).ok, true);
        }
        collectRent(company, RENT_MONTH_SECONDS);
        if (CREDIT_STEPS[mission.id]) assert.equal(payCreditStep(company, mission.id).paid, true);
    }
    assert.equal(company.completed.length, 6);
}

test('förvalets stommar ger tabellens kostnad och hyra', () => {
    for (const plot of PLOTS) {
        const ref = ECONOMY[plot.id];
        const estimate = referenceEstimate(plot);
        assert.equal(estimate.total - estimate.delayCost, ref.total, plot.id);
        assert.equal(estimate.rentPerMonth, ref.rent, plot.id);
        assert.equal(economicArea(plot, useById(estimate.useId), estimate.area), ref.area);
    }
});

test('kvaliteten i lastprovet ändrar hyran med tio procent', () => {
    assert.deepEqual([0.6, 0.7, 0.8, 0.85].map((s) => qualityFor(s).quality), ['high', 'normal', 'normal', 'low']);
    const company = createCompany();
    const result = develop(company, 'solbacken', 'villa', { stress: 0.4 });
    assert.equal(result.rentPerMonth, 110000);
    assert.equal(company.completed[0].quality, 'high');
    const cash = company.cash;
    assert.equal(collectRent(company, 60), 110000);
    assert.equal(company.cash, cash + 110000);
    assert.equal(develop(createCompany(), 'solbacken', 'villa', { stress: 0.85 }).rentPerMonth, 90000);
});

test('hyran löper under körning och bygge men pausar i menyer', () => {
    assert.equal(rentRuns({ gameState: 'drive' }), true);
    assert.equal(rentRuns({ gameState: 'build' }), true);
    assert.equal(rentRuns({ gameState: 'market' }), false);
    assert.equal(rentRuns({ gameState: 'report' }), false);
    assert.equal(rentRuns({ gameState: 'drive', paused: true }), false);
    assert.equal(rentRuns({ gameState: 'build', hidden: true }), false);
    assert.equal(rentRuns({ gameState: 'build', developmentMode: false }), false);
});

test('överdrag blir skuld som betalas med halva hyran', () => {
    const company = createCompany();
    company.cash = 920000 + 100000;
    const result = develop(company, 'solbacken', 'villa', { roll: { overrun: 0.99, incident: 0.99 } });
    assert.equal(company.cash, 0);
    assert.equal(company.debt, result.totalCost - 100000);
    assert.equal(collectRent(company, 60), 50000);
    assert.equal(company.debt, 180000);
    collectRent(company, 600);
    assert.equal(company.debt, 0);
    assert.equal(company.cash, 1100000 - 230000);
});

test('ett nytt försök återför både kassa och skuld', () => {
    const company = createCompany();
    buyPlot(company, 'karrtomten');
    chooseUse(company, 'villa');
    company.cash = 1000;
    const physics = new PhysicsEngine();
    physics.terrain = new TerrainEngine(plotById('karrtomten').ground);
    erectDesignedFrame(physics, defaultDesign(plotById('karrtomten'), USES.villa), plotById('karrtomten'), USES.villa);
    const report = settleActiveProject(company, { stats: { ...physics.stats, maxStressRatio: 1.2 }, members: physics.members });
    assert.ok(company.debt > 0 && report.debtAfter === company.debt);
    const loaded = companyFromSave(JSON.parse(serializeCompany(company)));
    resolveSettlement(loaded, report.id, 'retry');
    assert.equal(loaded.cash, 1000);
    assert.equal(loaded.debt, 0);

    const c = { cash: 100, debt: 0 };
    const payment = charge(c, 300);
    c.debt = 50;
    refund(c, payment);
    assert.deepEqual(c, { cash: 250, debt: 0 });
});

test('kreditsteget betalas en gång och bevarar sparad hyra', () => {
    const poor = createCompany();
    poor.cash = 100000;
    const step = payCreditStep(poor, 'm03');
    assert.equal(step.base, 600000);
    assert.equal(poor.cash, maxProjectCost(poor, 'karrtomten'));
    const loaded = companyFromSave(JSON.parse(serializeCompany(poor)));
    assert.equal(payCreditStep(loaded, 'm03').paid, false);
    assert.equal(loaded.cash, poor.cash);

    const rich = createCompany();
    rich.cash = 3000000;
    assert.equal(payCreditStep(rich, 'm05').amount, 1560000);
    assert.equal(rich.cash, 4560000);

    const empty = createCompany();
    empty.cash = 0;
    payCreditStep(empty, 'm05');
    assert.equal(empty.cash, 3050000); // Köpcentrum på Flygstråket.

    assert.equal(payCreditStep(empty, 'm99', { topUpTo: 4000000 }).amount, 950000);
});

test('skyddsnätet fyller bara på det som saknas', () => {
    const company = createCompany();
    assert.equal(paySafetyNet(company, 'm02', 'solbacken').paid, false);
    buyPlot(company, 'solbacken');
    company.cash = 0;
    assert.equal(paySafetyNet(company, 'm02', 'solbacken').amount, 510000);
    company.cash = 0;
    assert.equal(paySafetyNet(company, 'm02', 'solbacken').paid, false);
});

test('gamla hus behåller minst sin tidigare hyra', () => {
    const loaded = companyFromSave({
        schemaVersion: 1, cash: 5,
        completed: [
            { plotId: 'solbacken', useId: 'villa', area: defaultArea(USES.villa), rentPerSecond: 435 },
            { plotId: 'karrtomten', useId: 'villa', area: 32, rentPerSecond: 5000 },
            { plotId: 'citylaget', useId: 'office', profit: 1 }
        ]
    });
    assert.equal(Math.round(loaded.completed[0].rentPerSecond * 60), 100000);
    assert.equal(loaded.completed[1].rentPerSecond, 5000);
    assert.ok(loaded.completed[2].rentPerSecond >= 855 * 47000 * 0.0004);
    const again = companyFromSave(JSON.parse(serializeCompany(loaded)));
    assert.deepEqual(again.completed, loaded.completed);
});

test('simulering: alla sex tomter i manusordning', () => {
    const company = createCompany();
    play(company, SCRIPT);
    assert.ok(!Object.keys(company.credits).some((key) => key.startsWith('net:')));
    play(createCompany(), SCRIPT, { pick: pickDearest });
});

test('simulering: alla sex tomter i omvänd ordning', () => {
    const order = SCRIPT.filter((m) => m.plotId).map((m) => m.plotId).reverse();
    let i = 0;
    const reversed = SCRIPT.map((m) => (m.plotId ? { ...m, plotId: order[i++] } : m));
    play(createCompany(), reversed);
    play(createCompany(), reversed, { pick: pickDearest });
});

test('simulering: skyddsnätet hjälper den som köper i förväg', () => {
    const company = createCompany();
    const order = SCRIPT.filter((m) => m.plotId).map((m) => m.plotId).reverse();
    play(company, SCRIPT, {
        before: (mission) => {
            const ahead = order.find((id) => id !== mission.plotId && canBuyPlot(company, plotById(id)).ok);
            if (ahead) develop(company, ahead, pickReference(plotById(ahead)));
        }
    });
    assert.ok(Object.keys(company.credits).some((key) => key.startsWith('net:')));
});
