import { test } from 'node:test';
import assert from 'node:assert/strict';
import { referenceDays } from './schedule.js';
import {
    PLOTS,
    USES,
    STARTING_CASH,
    RENT_RATE,
    createCompany,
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
    columnBases,
    collectRent,
    rentPerSecond,
    portfolioRentPerSecond,
    structureSnapshot,
    structureGroundY,
    frameHeight,
    frameColumnSpacing,
    frameFloorLevels,
    frameCladdingSpec,
    playerBuildingSpec,
    normalizeCompletedItem,
    isProjectStarted
} from './development.js';

test('billigare tomter har fler problem, kortare tid och hårdare bygglov', () => {
    const cheap = PLOTS.find((plot) => plot.id === 'karrtomten');
    const dear = PLOTS.find((plot) => plot.id === 'citylaget');
    assert.ok(cheap.price < dear.price);
    assert.ok(cheap.problems.length > dear.problems.length);
    assert.ok(cheap.deadlineDays - referenceDays(cheap) < dear.deadlineDays - referenceDays(dear));
    assert.ok(cheap.maxFloors < dear.maxFloors);
    assert.ok(cheap.incidentRisk > dear.incidentRisk);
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
    assert.equal(order.leadDays, 1);
    assert.equal(materialReady(company, 'wood'), true);
    noteConstructionDay(company, 1.5);
    assert.equal(company.active.daysUsed, 6.5);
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
    const byId = (id) => PLOTS.find((plot) => plot.id === id);
    // Förvalets stomme (32 m²) motsvarar hela referensprojektet, och 60 % är utveckling.
    assert.equal(developmentCost(byId('karrtomten'), USES.villa, 32), 540000 * 0.6);
    assert.equal(developmentCost(byId('solbacken'), USES.villa, 32), 330000 * 0.6);
    assert.ok(developmentCost(byId('tegelkanten'), USES.apartments, 48) > developmentCost(byId('tegelkanten'), USES.villa, 48));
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

test('uppgörelsen tar kostnad och startar hyra i stället för engångsintäkt', () => {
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
    assert.equal(settled.income, 0);
    assert.equal(settled.incident, false);
    assert.ok(settled.rentPerSecond > 0);
    assert.equal(settled.rentPerSecond, 165000 / 60); // 1,5 gånger förvalet och god marginal
    assert.equal(settled.structure.length, 3);
    assert.ok(settled.profit < 0);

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
    const second = buyPlot(company, 'solbacken');
    assert.equal(second.ok, true);
    assert.equal(second.opened, true);
    assert.equal(company.active.plotId, 'solbacken');
    assert.equal(company.ownedPlotIds.includes('karrtomten'), true);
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

test('bolaget kan äga flera tomter men bara ett påbörjat bygge', () => {
    const company = createCompany();
    assert.equal(buyPlot(company, 'karrtomten').ok, true);
    assert.equal(chooseUse(company, 'villa').ok, true);
    assert.equal(isProjectStarted(company.active), true);
    const bought = buyPlot(company, 'solbacken');
    assert.equal(bought.ok, true);
    assert.equal(bought.opened, false);
    assert.equal(company.active.plotId, 'karrtomten');
    assert.equal(company.ownedPlotIds.includes('solbacken'), true);
    const blocked = resumePlot(company, 'solbacken');
    assert.equal(blocked.ok, false);
    company.active.useId = null;
    company.active.orderedMaterials = [];
    assert.equal(resumePlot(company, 'solbacken').ok, true);
    assert.equal(company.active.plotId, 'solbacken');
});

test('hyra tickar från färdiga hus medan kassan bara ökar i hela kronor', () => {
    const company = createCompany();
    const start = company.cash;
    company.completed = [
        normalizeCompletedItem({
            plotId: 'solbacken',
            useId: 'villa',
            area: 48,
            floors: 2,
            rentPerSecond: 48 * USES.villa.incomePerM2 * RENT_RATE
        })
    ];
    assert.ok(portfolioRentPerSecond(company) > 10);
    const paid = collectRent(company, 2.4);
    assert.ok(paid >= 1);
    assert.equal(company.cash, start + paid);
    assert.ok(company.rentBank < 1);
    assert.ok(company.completed[0].collectedRent > 0);
});

test('stommen sparas och skalas till stadstomten', () => {
    const members = [
        { materialKey: 'wood', nodeA: { x: -6, y: 0, z: -4 }, nodeB: { x: 6, y: 0, z: -4 } },
        { materialKey: 'wood', nodeA: { x: -6, y: 0, z: 4 }, nodeB: { x: 6, y: 6.4, z: 4 } }
    ];
    const snap = structureSnapshot(members);
    assert.equal(snap.length, 2);
    const spec = playerBuildingSpec({
        plotId: 'karrtomten',
        useId: 'villa',
        floors: 2,
        area: 48,
        structure: snap
    }, { site: 'demolished' });
    assert.equal(spec.kind, 'plaster');
    assert.ok(spec.width <= 7.2);
    assert.ok(spec.depth <= 6.4);
    assert.ok(spec.bars.length === 2);
    const office = playerBuildingSpec({ useId: 'office', floors: 5, area: 200, structure: [] }, { site: 'exploatering' });
    assert.equal(office.kind, 'glass');
    assert.ok(office.width >= 3.2);
});

test('stadshuset följer den resta stommens höjd, djup och pelaravstånd', () => {
    const low = [];
    const high = [];
    const addBox = (bars, spacing, depth, floors) => {
        const xs = [-spacing / 2, spacing / 2];
        const zs = [0, depth];
        for (const x of xs) {
            for (const z of zs) {
                for (let floor = 0; floor < floors; floor++) {
                    bars.push({
                        materialKey: 'column_wood',
                        nodeA: { x, y: floor * 3.2, z },
                        nodeB: { x, y: (floor + 1) * 3.2, z }
                    });
                }
            }
        }
        for (let floor = 0; floor <= floors; floor++) {
            const y = floor * 3.2;
            for (const z of zs) {
                bars.push({ materialKey: 'wood', nodeA: { x: xs[0], y, z }, nodeB: { x: xs[1], y, z } });
            }
            for (const x of xs) {
                bars.push({ materialKey: 'wood', nodeA: { x, y, z: zs[0] }, nodeB: { x, y, z: zs[1] } });
            }
        }
    };
    addBox(low, 4, 4, 2);
    addBox(high, 6, 5.5, 3);
    const lowSnap = structureSnapshot(low);
    const highSnap = structureSnapshot(high);
    assert.equal(frameHeight(lowSnap), 6.4);
    assert.equal(frameHeight(highSnap), 9.6);
    assert.equal(frameColumnSpacing(lowSnap), 4);
    assert.equal(frameColumnSpacing(highSnap), 5.5);
    const lowSpec = playerBuildingSpec({ useId: 'villa', floors: 2, area: 48, structure: lowSnap }, { site: 'exploatering' });
    const highSpec = playerBuildingSpec({ useId: 'villa', floors: 2, area: 48, structure: highSnap }, { site: 'exploatering' });
    assert.equal(lowSpec.fromFrame, true);
    assert.equal(highSpec.fromFrame, true);
    assert.ok(highSpec.height > lowSpec.height + 2);
    assert.ok(highSpec.depth > lowSpec.depth + 1);
    assert.ok(highSpec.spacing > lowSpec.spacing + 1);
    assert.equal(lowSpec.bars.length, lowSnap.length);
    assert.equal(highSpec.bars.length, highSnap.length);
    const generic = playerBuildingSpec({ useId: 'villa', floors: 2, area: 48, structure: [] }, { site: 'exploatering' });
    assert.equal(generic.fromFrame, false);
});

test('sparad stomme behåller senare balkar och tak', () => {
    const members = [];
    for (let i = 0; i < 180; i++) {
        members.push({
            materialKey: i === 179 ? 'wood' : 'column_wood',
            nodeA: { x: i, y: 0, z: 0 },
            nodeB: { x: i, y: i === 179 ? 0 : 3.2, z: 0 }
        });
    }
    const snap = structureSnapshot(members);
    assert.equal(snap.length, 180);
    assert.equal(snap[179].ay, 0);
    assert.equal(snap[179].by, 0);
    assert.equal(snap[179].materialKey, 'wood');
});

test('bjälklag läggs bara där stommen har balkar i båda riktningarna', () => {
    const bars = [
        { ax: -2, ay: 3.2, az: 0, bx: 2, by: 3.2, bz: 0, materialKey: 'wood' },
        { ax: -2, ay: 3.2, az: 0, bx: -2, by: 3.2, bz: 4, materialKey: 'wood' },
        { ax: -2, ay: 6.4, az: 0, bx: 2, by: 6.4, bz: 0, materialKey: 'wood' },
        { ax: -2, ay: 6.4, az: 0, bx: -2, by: 6.4, bz: 4, materialKey: 'wood' },
        { ax: -0.6, ay: 2.1, az: 0, bx: 0.6, by: 2.1, bz: 0, materialKey: 'wood' },
        { ax: -2, ay: 4.8, az: 0, bx: 2, by: 4.8, bz: 0, materialKey: 'wood' },
        { ax: -2, ay: 3.2, az: 4, bx: 2, by: 3.5, bz: 4, materialKey: 'wood' },
        { ax: 2, ay: 3.5, az: 0, bx: 2, by: 3.5, bz: 4, materialKey: 'wood' }
    ];
    assert.deepEqual(frameFloorLevels(bars), [0, 3.3, 6.4]);
});

test('smal stomme får inte bredare bjälklag än de resta medlemmarna', () => {
    const structure = [
        { ax: -3, ay: 0, az: 0, bx: 3, by: 0, bz: 0, materialKey: 'wood' },
        { ax: -3, ay: 0, az: 0.8, bx: 3, by: 0, bz: 0.8, materialKey: 'wood' },
        { ax: -3, ay: 0, az: 0, bx: -3, by: 3.2, bz: 0, materialKey: 'column_wood' },
        { ax: 3, ay: 0, az: 0.8, bx: 3, by: 3.2, bz: 0.8, materialKey: 'column_wood' },
        { ax: -3, ay: 3.2, az: 0, bx: 3, by: 3.2, bz: 0, materialKey: 'wood' },
        { ax: -3, ay: 3.2, az: 0, bx: -3, by: 3.2, bz: 0.8, materialKey: 'wood' }
    ];
    const spec = playerBuildingSpec({ useId: 'villa', floors: 2, area: 48, structure }, { site: 'exploatering' });
    assert.equal(spec.fromFrame, true);
    assert.equal(spec.width, 6);
    assert.equal(spec.depth, 0.8);
    const barDepth = Math.max(...spec.bars.flatMap((bar) => [bar.az, bar.bz])) - Math.min(...spec.bars.flatMap((bar) => [bar.az, bar.bz]));
    assert.equal(spec.depth, barDepth);
});

test('fasaden på en klar tomt följer den sparade stommen', () => {
    const structure = [
        { ax: -2, ay: 0, az: 0, bx: -2, by: 6.4, bz: 0, materialKey: 'column_wood' },
        { ax: 2, ay: 0, az: 0, bx: 2, by: 6.4, bz: 0, materialKey: 'column_wood' },
        { ax: -2, ay: 0, az: 4, bx: -2, by: 6.4, bz: 4, materialKey: 'column_wood' },
        { ax: 2, ay: 0, az: 4, bx: 2, by: 6.4, bz: 4, materialKey: 'column_wood' },
        { ax: -2, ay: 3.2, az: 0, bx: 2, by: 3.2, bz: 0, materialKey: 'wood' },
        { ax: -2, ay: 3.2, az: 0, bx: -2, by: 3.2, bz: 4, materialKey: 'wood' },
        { ax: -2, ay: 6.4, az: 0, bx: 2, by: 6.4, bz: 0, materialKey: 'wood' },
        { ax: -2, ay: 6.4, az: 0, bx: -2, by: 6.4, bz: 4, materialKey: 'wood' },
        { ax: 2, ay: 6.4, az: 0, bx: 2, by: 6.4, bz: 4, materialKey: 'wood' },
        { ax: -2, ay: 6.4, az: 4, bx: 2, by: 6.4, bz: 4, materialKey: 'wood' }
    ];
    const spec = playerBuildingSpec({ useId: 'villa', floors: 2, area: 48, structure }, { site: 'exploatering' });
    const clad = frameCladdingSpec(spec, 'villa');
    assert.equal(spec.fromFrame, true);
    assert.equal(clad.width, spec.width);
    assert.equal(clad.depth, spec.depth);
    assert.equal(clad.height, spec.height);
    assert.equal(clad.pitched, true);
    assert.ok(clad.floors >= 2);
    const office = frameCladdingSpec(playerBuildingSpec({ useId: 'office', floors: 4, area: 80, structure }, { site: 'exploatering' }), 'office');
    assert.equal(office.pitched, false);
    assert.equal(office.kind, 'glass');
    assert.equal(frameCladdingSpec(playerBuildingSpec({ useId: 'villa', floors: 2, area: 48, structure: [] }, { site: 'exploatering' }), 'villa'), null);
});

test('pålad stomme lyfts inte ovanför fasaden', () => {
    const members = [
        { materialKey: 'column_rc', nodeA: { x: 0, y: 4.9, z: 0 }, nodeB: { x: 0, y: 8.1, z: 0 } },
        { materialKey: 'pile_driven', nodeA: { x: 0, y: 4.9, z: 0 }, nodeB: { x: 0, y: -3.1, z: 0 } }
    ];
    const snap = structureSnapshot(members);
    assert.equal(structureGroundY(snap), 4.9);
    const spec = playerBuildingSpec({
        plotId: 'karrtomten',
        useId: 'villa',
        floors: 2,
        area: 48,
        structure: snap
    }, { site: 'demolished' });
    const column = spec.bars.find((bar) => bar.materialKey === 'column_rc');
    const pile = spec.bars.find((bar) => bar.materialKey === 'pile_driven');
    assert.ok(Math.min(column.ay, column.by) < 0.2);
    assert.ok(Math.max(column.ay, column.by) > 2);
    assert.ok(Math.min(pile.ay, pile.by) < -2);
});
