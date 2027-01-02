import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLOTS, USES, buyPlot, createCompany, plotById, resumePlot, settleProject } from './development.js';
import { assessRisk, ensureRiskRoll, isRiskRoll, setTrafficPlan } from './risk.js';

const plot = plotById('karrtomten');
const members = [[-3, 0], [0, 0], [3, 4]].map(([x, z]) => ({
    materialKey: 'column_wood', nodeA: { x, y: 0, z }, nodeB: { x, y: 6.4, z }
}));
members.push({ materialKey: 'pile_driven', nodeA: { x: -3, y: 0, z: 0 }, nodeB: { x: -3, y: -5, z: 0 } });
const stats = { buildingHeight: 6.4, brokenMembersCount: 0, maxStressRatio: 0.4 };
const calm = { overrun: 0.99, incident: 0.99 };
const hit = { overrun: 0.99, incident: 0 };
const settle = (extra) => settleProject({ plot, use: USES.villa, stats, members, daysUsed: 19, structureCost: 100000, riskRoll: calm, ...extra });

test('slumpen dras en gång per tomt', () => {
    const company = createCompany();
    buyPlot(company, 'karrtomten');
    const roll = { ...company.riskRolls.karrtomten };
    assert.ok(isRiskRoll(roll));
    buyPlot(company, 'solbacken');
    resumePlot(company, 'karrtomten');
    assert.deepEqual(ensureRiskRoll(company, 'karrtomten', () => assert.fail('ny dragning')), roll);
});

test('tillbud kostar 8 % och 2 dagar men underkänner inte', () => {
    const base = settle();
    const result = settle({ riskRoll: hit });
    assert.equal(result.ok, true);
    assert.equal(result.incident, true);
    assert.equal(result.incidentCost, Math.round(base.siteCost * 0.08));
    assert.equal(result.daysUsed, 21);
    assert.equal(result.lateDays, 2);
    assert.equal(result.totalCost, base.totalCost + result.incidentCost + 44000);
    assert.equal(settle({ riskRoll: hit, daysUsed: 27 }).ok, true);
});

test('trafikanordningsplan för 30 000 kr förebygger tillbud', () => {
    const project = {};
    assert.equal(setTrafficPlan(project, true), true);
    const base = settle();
    const result = settle({ riskRoll: hit, trafficPlan: project.trafficPlan });
    assert.equal(result.incident, false);
    assert.equal(result.lateDays, 0);
    assert.equal(result.totalCost, base.totalCost + 30000);
});

test('projekt underkänns bara för konstruktion, byggkrav eller mer än 8 sena dagar', () => {
    for (const item of PLOTS) {
        assert.equal(assessRisk(item, { siteCost: 1000, roll: { overrun: 0, incident: 0 } }).incidentCost, 80);
    }
    assert.equal(settle().failure, null);
    assert.equal(settle({ stats: { ...stats, maxStressRatio: 0.95 } }).failure, 'structure');
    assert.equal(settle({ stats: { ...stats, buildingHeight: 3 } }).failure, 'constraints');
    assert.equal(settle({ daysUsed: 27 }).ok, true);
    const late = settle({ daysUsed: 28 });
    assert.equal(late.failure, 'late');
    assert.equal(late.rentPerSecond, 0);
});
