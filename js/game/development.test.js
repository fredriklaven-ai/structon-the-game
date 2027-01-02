import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    PLOTS,
    USES,
    STARTING_CASH,
    createCompany,
    migrateCompanySave,
    buyPlot,
    chooseUse,
    orderMaterial,
    signAgreement,
    materialReady,
    noteConstructionDay,
    levelFromProject,
    materialsForProject,
    resumePlot,
    checkDevelopmentConstraints,
    developmentCost,
    settleProject,
    nearestColumnSpacing,
    columnBases
} from './development.js';

test('billigare tomter har fler problem, kortare tid och hårdare bygglov', () => {
    const cheap = PLOTS.find((plot) => plot.id === 'karrtomten');
    const dear = PLOTS.find((plot) => plot.id === 'citylaget');
    assert.ok(cheap.price < dear.price);
    assert.ok(cheap.problems.length > dear.problems.length);
    assert.ok(cheap.deadlineDays < dear.deadlineDays);
    assert.ok(cheap.maxFloors < dear.maxFloors);
    assert.ok(cheap.accidentRisk > dear.accidentRisk);
    assert.equal(cheap.foundation, 'svår');
    assert.equal(dear.foundation, 'lätt');
    assert.ok(cheap.needsPiles);
    assert.equal(dear.needsPiles, false);
});

test('större tomter kan bära köpcentrum med starkare krav och högre intäkt', () => {
    const small = PLOTS.find((plot) => plot.id === 'solbacken');
    const large = PLOTS.find((plot) => plot.id === 'hamnlaget');
    assert.equal(small.allowedUses.includes('shopping'), false);
    assert.equal(large.allowedUses.includes('shopping'), true);
    assert.ok(large.areaM2 >= USES.shopping.minPlotArea);
    assert.ok(USES.shopping.minColumnSpacing > USES.villa.minColumnSpacing);
    assert.ok(USES.shopping.incomePerM2 > USES.villa.incomePerM2);
    assert.ok(USES.shopping.costPerM2 > USES.villa.costPerM2);
    assert.equal(USES.shopping.strongStructure, true);
});

test('köp, användning och materialbeställning styr kassa och tid', () => {
    const company = createCompany();
    assert.equal(company.cash, STARTING_CASH);
    const bought = buyPlot(company, 'solbacken');
    assert.equal(bought.ok, true);
    assert.equal(company.cash, STARTING_CASH - 740000);
    assert.equal(chooseUse(company, 'villa').ok, false);
    assert.equal(signAgreement(company, 'solbacken').ok, true);
    assert.equal(company.cash, STARTING_CASH - 740000 - 180000);
    assert.equal(chooseUse(company, 'shopping').ok, false);
    assert.equal(chooseUse(company, 'villa').ok, true);
    assert.equal(materialReady(company, 'wood'), false);
    const order = orderMaterial(company, 'wood');
    assert.equal(order.ok, true);
    assert.equal(order.leadDays, 2);
    assert.equal(materialReady(company, 'wood'), true);
    noteConstructionDay(company, 1.5);
    assert.equal(company.active.daysUsed, 7.5);
});

test('exploateringstomt kräver kassa för både tomt och avtal', () => {
    const company = createCompany();
    company.cash = 740000;
    const bought = buyPlot(company, 'solbacken');
    assert.equal(bought.ok, false);
    assert.equal(company.ownedPlotIds.length, 0);
    assert.equal(company.active, null);
    company.cash = 920000;
    assert.equal(buyPlot(company, 'solbacken').ok, true);
});

test('rivningstomt i staden kräver inget exploateringsavtal', () => {
    const company = createCompany();
    assert.equal(buyPlot(company, 'karrtomten').ok, true);
    assert.equal(chooseUse(company, 'villa').ok, true);
    const plot = PLOTS.find((item) => item.id === 'karrtomten');
    assert.equal(plot.zone, 'city');
    assert.equal(plot.site, 'demolished');
});

test('byggkostnad per m2 beror på användning och tomt', () => {
    const cheap = PLOTS.find((plot) => plot.id === 'karrtomten');
    const dear = PLOTS.find((plot) => plot.id === 'citylaget');
    const villaCost = developmentCost(cheap, USES.villa, 100);
    const shopCost = developmentCost(dear, USES.shopping, 100);
    assert.equal(villaCost, Math.round(100 * USES.villa.costPerM2 * cheap.costFactor));
    assert.ok(shopCost > developmentCost(dear, USES.villa, 100));
    assert.ok(developmentCost(cheap, USES.villa, 100) > developmentCost(dear, USES.villa, 100));
});

test('användningens krav på våningar, djup och pelaravstånd prövas', () => {
    const plot = PLOTS.find((item) => item.id === 'solbacken');
    const members = [
        { materialKey: 'column_wood', nodeA: { x: -3, y: 0, z: 0 }, nodeB: { x: -3, y: 3.2, z: 0 } },
        { materialKey: 'column_wood', nodeA: { x: 0, y: 0, z: 0 }, nodeB: { x: 0, y: 3.2, z: 0 } },
        { materialKey: 'column_wood', nodeA: { x: -3, y: 0, z: 4 }, nodeB: { x: -3, y: 3.2, z: 4 } }
    ];
    assert.equal(nearestColumnSpacing(columnBases(members)), 3);
    const swayed = members.map((member) => ({
        ...member,
        nodeA: { ...member.nodeA, initialX: member.nodeA.x, initialY: member.nodeA.y, initialZ: member.nodeA.z, x: member.nodeA.x + 1.2, z: 0.4 },
        nodeB: { ...member.nodeB, initialX: member.nodeB.x, initialY: member.nodeB.y, initialZ: member.nodeB.z, x: member.nodeB.x + 1.2, z: 0.4 }
    }));
    assert.equal(nearestColumnSpacing(columnBases(swayed)), 3);
    const tight = checkDevelopmentConstraints(plot, USES.villa, {
        buildingHeight: 6.4,
        buildingDepth: 4,
        buildingWidth: 6
    }, members);
    assert.equal(tight.ok, true);

    const flatMembers = members.map((member) => ({
        ...member,
        nodeA: { ...member.nodeA, z: 0 },
        nodeB: { ...member.nodeB, z: 0 }
    }));
    const flat = checkDevelopmentConstraints(plot, USES.villa, {
        buildingHeight: 6.4,
        buildingDepth: 0.2,
        buildingWidth: 6
    }, flatMembers);
    assert.equal(flat.ok, false);
});

test('uppgörelsen ger intäkt efter kostnad, försening och risk', () => {
    const plot = PLOTS.find((item) => item.id === 'solbacken');
    const members = [
        { materialKey: 'column_wood', nodeA: { x: -3, y: 0, z: 0 }, nodeB: { x: -3, y: 6.4, z: 0 } },
        { materialKey: 'column_wood', nodeA: { x: 0, y: 0, z: 0 }, nodeB: { x: 0, y: 6.4, z: 0 } },
        { materialKey: 'column_wood', nodeA: { x: 3, y: 0, z: 4 }, nodeB: { x: 3, y: 6.4, z: 4 } }
    ];
    const stats = {
        buildingHeight: 6.4,
        buildingWidth: 6,
        buildingDepth: 4,
        brokenMembersCount: 0,
        maxStressRatio: 0.4
    };
    const settled = settleProject({
        plot,
        use: USES.villa,
        stats,
        members,
        daysUsed: 12,
        structureCost: 150000,
        rng: () => 0.99
    });
    assert.equal(settled.ok, true);
    assert.ok(settled.income > settled.totalCost);
    assert.equal(settled.accident, false);

    const late = settleProject({
        plot,
        use: USES.villa,
        stats,
        members,
        daysUsed: plot.deadlineDays + 3,
        structureCost: 150000,
        rng: () => 0.99
    });
    assert.ok(late.delayCost > 0);

    const level = levelFromProject(plot, USES.villa);
    assert.equal(level.minFloors, 2);
    assert.ok(level.allowedMaterials.includes('column_wood'));
});

test('köpt tomt kan fortsättas och svår mark kräver pålar', () => {
    const company = createCompany();
    assert.equal(buyPlot(company, 'karrtomten').ok, true);
    assert.equal(buyPlot(company, 'solbacken').ok, false);
    company.active = null;
    const resumed = resumePlot(company, 'karrtomten');
    assert.equal(resumed.ok, true);
    assert.equal(company.active.plotId, 'karrtomten');
    assert.equal(chooseUse(company, 'villa').ok, true);

    const plot = PLOTS.find((item) => item.id === 'karrtomten');
    assert.ok(materialsForProject(plot, USES.villa).includes('pile_driven'));
    const members = [
        { materialKey: 'column_wood', nodeA: { x: -3, y: 0, z: 0 }, nodeB: { x: -3, y: 6.4, z: 0 } },
        { materialKey: 'column_wood', nodeA: { x: 0, y: 0, z: 0 }, nodeB: { x: 0, y: 6.4, z: 0 } },
        { materialKey: 'column_wood', nodeA: { x: -3, y: 0, z: 4 }, nodeB: { x: -3, y: 6.4, z: 4 } }
    ];
    const stats = { buildingHeight: 6.4, buildingDepth: 4, buildingWidth: 6 };
    assert.equal(checkDevelopmentConstraints(plot, USES.villa, stats, members).ok, false);
    members.push({ materialKey: 'pile_driven', isPile: true, nodeA: { x: -3, y: 0, z: 0 }, nodeB: { x: -3, y: -4, z: 0 } });
    assert.equal(checkDevelopmentConstraints(plot, USES.villa, stats, members).ok, true);
    assert.equal(orderMaterial(company, 'pile_driven').ok, true);
});

test('en plan stomme på förskjutet byggplan räknas inte som djup', () => {
    const plot = PLOTS.find((item) => item.id === 'solbacken');
    const members = [
        { materialKey: 'column_wood', nodeA: { x: -3, y: 0, z: 4 }, nodeB: { x: -3, y: 6.4, z: 4 } },
        { materialKey: 'column_wood', nodeA: { x: 0, y: 0, z: 4 }, nodeB: { x: 0, y: 6.4, z: 4 } },
        { materialKey: 'column_wood', nodeA: { x: -3, y: 0, z: 4 }, nodeB: { x: -3, y: 6.4, z: 4 } }
    ];
    const check = checkDevelopmentConstraints(plot, USES.villa, {
        buildingHeight: 6.4,
        buildingDepth: 12,
        buildingWidth: 20
    }, members);
    assert.equal(check.ok, false);
    assert.ok(check.reasons.some((reason) => reason.includes('djup')));
});


test('legacy save migration preserves an owned active development project without retroactive costs', () => {
    const active = {
        plotId: 'solbacken',
        useId: 'villa',
        daysUsed: 7.5,
        orderedMaterials: ['wood', 'pile_driven'],
        structureCost: 123456,
        customProjectState: { stage: 'framing' }
    };
    const completed = [{ plotId: 'karrtomten', income: 456789 }];
    const migrated = migrateCompanySave({
        cash: 987654,
        ownedPlotIds: ['solbacken', 'karrtomten'],
        completed,
        active
    });

    assert.equal(migrated.schemaVersion, 1);
    assert.equal(migrated.cash, 987654);
    assert.deepEqual(migrated.ownedPlotIds, ['solbacken', 'karrtomten']);
    assert.deepEqual(migrated.completed, completed);
    assert.deepEqual(migrated.active, active);
    assert.deepEqual(migrated.agreements, ['solbacken']);
    assert.equal(migrated.active.daysUsed, 7.5);
    assert.deepEqual(migrated.active.orderedMaterials, ['wood', 'pile_driven']);
});

test('versioned save with no agreement remains subject to current agreement rules', () => {
    const migrated = migrateCompanySave({
        schemaVersion: 1,
        cash: 500000,
        ownedPlotIds: ['solbacken'],
        agreements: [],
        active: null
    });

    assert.deepEqual(migrated.agreements, []);
    assert.equal(migrated.cash, 500000);
    assert.deepEqual(migrated.ownedPlotIds, ['solbacken']);
});

test('legacy city property migrates without inventing an exploitation agreement', () => {
    const migrated = migrateCompanySave({
        cash: 125000,
        ownedPlotIds: ['karrtomten'],
        active: { plotId: 'karrtomten', daysUsed: 3 }
    });

    assert.deepEqual(migrated.agreements, []);
    assert.equal(migrated.active.daysUsed, 3);
});
