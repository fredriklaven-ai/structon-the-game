import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGuide, classifyFrame } from './build-guide.js';
import { PLOTS, USES } from './development.js';
import { SANDBOX_LEVEL } from './levels.js';

function node(x, y, z = 0) {
    return { x, y, z };
}

function member(a, b) {
    return { nodeA: a, nodeB: b, isBroken: false };
}

const plot = PLOTS.find((item) => item.id === 'tegelkanten');
const villa = USES.villa;

test('tom tomt ber om komponentval och förklarar projekteringen', () => {
    const guide = buildGuide({
        developmentMode: true,
        members: [],
        buildingHeight: 0,
        targetHeight: 6.4,
        plot,
        use: villa
    });
    assert.equal(guide.id, 'choose');
    assert.equal(guide.ready, false);
    assert.match(guide.next, /komponenter/i);
    assert.equal(guide.how.length, 4);
    assert.match(guide.how[0], /Komponenter/);
    assert.match(guide.how[1], /Bjälklag/);
    assert.match(guide.how[2], /Strävor/);
    assert.match(guide.how[3], /Projekteringsgruppen/);
});

test('valda komponenter ber om uppdrag till projekteringsgruppen', () => {
    const guide = buildGuide({
        developmentMode: true,
        members: [],
        targetHeight: 6.4,
        plot,
        use: villa,
        design: {
            frame: 'wood',
            floors: 2,
            spacing: 4,
            depth: 4,
            floorBeams: true,
            struts: 'strut_wood',
            piles: false
        },
        designed: false
    });
    assert.equal(guide.id, 'assign');
    assert.match(guide.next, /projekteringsgruppen/i);
    assert.doesNotMatch(guide.next, /dra rakt upp/i);
});

test('en rest pelare ber om en balk mellan noder', () => {
    const members = [member(node(0, 0), node(0, 3))];
    assert.deepEqual(classifyFrame(members), { columns: 1, beams: 0 });
    const guide = buildGuide({
        members,
        buildingHeight: 3,
        targetHeight: 6.4,
        orderedMaterials: ['column_wood', 'wood']
    });
    assert.equal(guide.id, 'beam');
    assert.equal(guide.recommendTool, 'build');
    assert.match(guide.next, /Dra från en nod/);
});

test('en låg stomme säger att huset inte är redo än', () => {
    const members = [
        member(node(0, 0), node(0, 3)),
        member(node(4, 0), node(4, 3)),
        member(node(0, 3), node(4, 3))
    ];
    const guide = buildGuide({
        members,
        buildingHeight: 3,
        targetHeight: 6.4
    });
    assert.equal(guide.id, 'raise');
    assert.equal(guide.ready, false);
    assert.match(guide.next, /6\.4/);
});

test('en öppen stomme utan bjälklag är inte redo', () => {
    const members = [
        member(node(0, 0, 0), node(0, 6.4, 0)),
        member(node(4, 0, 0), node(4, 6.4, 0)),
        member(node(0, 0, 4), node(0, 6.4, 4)),
        member(node(4, 0, 4), node(4, 6.4, 4)),
        member(node(0, 6.4, 0), node(4, 6.4, 0)),
        member(node(0, 6.4, 4), node(4, 6.4, 4)),
        member(node(0, 6.4, 0), node(0, 6.4, 4)),
        member(node(4, 6.4, 0), node(4, 6.4, 4))
    ];
    const guide = buildGuide({
        developmentMode: true,
        members,
        buildingHeight: 6.4,
        buildingDepth: 4,
        targetHeight: 6.4,
        plot,
        use: villa,
        design: {
            frame: 'wood',
            floors: 2,
            spacing: 4,
            depth: 4,
            floorBeams: false,
            struts: 'strut_wood',
            piles: false
        },
        designed: true
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'floors');
    assert.match(guide.next, /bjälklag/i);
});

test('saknat djup ber om att ändra projekteringen', () => {
    const guide = buildGuide({
        developmentMode: true,
        members: [],
        targetHeight: 6.4,
        plot,
        use: villa,
        design: {
            frame: 'wood',
            floors: 2,
            spacing: 4,
            depth: 2,
            floorBeams: true,
            struts: 'strut_wood',
            piles: false
        }
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'choose');
    assert.match(guide.next, /djup/i);
});

test('grund och påle räknas inte som balk eller pelare', () => {
    const foundation = {
        ...member(node(0, 0), node(4, 0)),
        materialKey: 'concrete_cast',
        material: { isFoundation: true }
    };
    const pile = {
        ...member(node(0, 0), node(0, -2)),
        materialKey: 'pile_driven',
        material: { isPile: true }
    };
    const column = member(node(0, 0), node(0, 3));
    assert.deepEqual(classifyFrame([foundation, pile]), { columns: 0, beams: 0 });
    const afterColumn = buildGuide({
        members: [column, foundation, pile],
        targetHeight: 6.4,
        orderedMaterials: ['column_wood', 'wood']
    });
    assert.equal(afterColumn.id, 'beam');
});

test('en upphöjd betongkoppling räknas som balk', () => {
    const members = [
        { ...member(node(0, 0), node(0, 3)), materialKey: 'column_wood', material: { isColumn: true } },
        { ...member(node(4, 0), node(4, 3)), materialKey: 'column_wood', material: { isColumn: true } },
        { ...member(node(0, 3), node(4, 3)), materialKey: 'concrete_cast', material: { isFoundation: true } }
    ];
    assert.equal(classifyFrame(members).beams, 1);
    const guide = buildGuide({
        members,
        targetHeight: 6.4,
        orderedMaterials: ['column_wood', 'wood', 'concrete_cast']
    });
    assert.notEqual(guide.id, 'beam');
});

test('för tätt pelaravstånd ber om att riva och resa om', () => {
    const members = [
        member(node(0, 0, 0), node(0, 6.4, 0)),
        member(node(2, 0, 0), node(2, 6.4, 0)),
        member(node(0, 0, 4), node(0, 6.4, 4)),
        member(node(2, 0, 4), node(2, 6.4, 4)),
        member(node(0, 6.4, 0), node(2, 6.4, 0)),
        member(node(0, 6.4, 4), node(2, 6.4, 4)),
        member(node(0, 6.4, 0), node(0, 6.4, 4)),
        member(node(2, 6.4, 0), node(2, 6.4, 4))
    ];
    const guide = buildGuide({
        developmentMode: true,
        members,
        targetHeight: 6.4,
        plot,
        use: villa,
        design: {
            frame: 'wood',
            floors: 2,
            spacing: 2,
            depth: 4,
            floorBeams: true,
            struts: 'strut_wood',
            piles: false
        }
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'choose');
    assert.match(guide.next, /pelare/);
});

test('en lodrät betonggrund räknas inte som pelare', () => {
    const wall = {
        ...member(node(0, 0), node(0, 2)),
        materialKey: 'concrete_cast',
        material: { isFoundation: true }
    };
    assert.deepEqual(classifyFrame([wall]), { columns: 0, beams: 0 });
    const guide = buildGuide({
        members: [wall],
        targetHeight: 6.4,
        orderedMaterials: ['column_wood', 'wood', 'concrete_cast']
    });
    assert.equal(guide.id, 'column');
});

test('en enda pelare ber om en pelare till, inte om rivning', () => {
    const members = [
        member(node(0, 0, 0), node(0, 6.4, 0)),
        member(node(0, 6.4, 0), node(0, 6.4, 4))
    ];
    const guide = buildGuide({
        developmentMode: true,
        members,
        targetHeight: 6.4,
        plot,
        use: villa,
        design: {
            frame: 'wood',
            floors: 2,
            spacing: 4,
            depth: 4,
            floorBeams: true,
            struts: 'none',
            piles: false
        },
        designed: true
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'struts');
    assert.match(guide.next, /strävor/i);
});

test('en balk som lutar en meter räknas ändå som balk', () => {
    const members = [
        member(node(0, 0), node(0, 3)),
        member(node(4, 0), node(4, 4)),
        member(node(0, 3), node(4, 4))
    ];
    assert.equal(classifyFrame(members).beams, 1);
    const guide = buildGuide({ members, targetHeight: 6.4 });
    assert.notEqual(guide.id, 'beam');
});

test('en lös nod under drag gör inte huset redo', () => {
    const members = [
        member(node(0, 0, 0), node(0, 3, 0)),
        member(node(4, 0, 0), node(4, 3, 0)),
        member(node(0, 3, 0), node(4, 3, 0))
    ];
    const guide = buildGuide({
        members,
        buildingHeight: 8,
        targetHeight: 6.4,
        dragging: true,
        activeTool: 'column'
    });
    assert.equal(guide.ready, false);
    assert.notEqual(guide.id, 'ready');
});

test('saknade pålar ber om pålverktyget', () => {
    const karr = PLOTS.find((item) => item.id === 'karrtomten');
    const members = [
        member(node(0, 0, 0), node(0, 6.4, 0)),
        member(node(4, 0, 0), node(4, 6.4, 0)),
        member(node(0, 0, 4), node(0, 6.4, 4)),
        member(node(4, 0, 4), node(4, 6.4, 4)),
        member(node(0, 6.4, 0), node(4, 6.4, 0)),
        member(node(0, 6.4, 4), node(4, 6.4, 4)),
        member(node(0, 6.4, 0), node(0, 6.4, 4)),
        member(node(4, 6.4, 0), node(4, 6.4, 4))
    ];
    const guide = buildGuide({
        developmentMode: true,
        members,
        targetHeight: 6.4,
        plot: karr,
        use: villa,
        design: {
            frame: 'wood',
            floors: 2,
            spacing: 4,
            depth: 4,
            floorBeams: true,
            struts: 'strut_wood',
            piles: false
        }
    });
    assert.equal(guide.ready, false);
    assert.match(guide.next, /pålning/i);
});

test('kontor projekteras med stark stomme, inte trästomme', () => {
    const officePlot = PLOTS.find((item) => item.id === 'citylaget');
    const guide = buildGuide({
        developmentMode: true,
        members: [],
        targetHeight: 12.8,
        plot: officePlot,
        use: USES.office,
        design: {
            frame: 'wood',
            floors: 4,
            spacing: 4,
            depth: 4.5,
            floorBeams: true,
            struts: 'strut_steel',
            piles: false
        }
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'choose');
    assert.match(guide.next, /stål|betong|stomme/i);
});

test('sandlådans öppna lastprov räknas inte som godkänt', () => {
    const members = [
        member(node(0, 0, 0), node(0, 6.4, 0)),
        member(node(4, 0, 0), node(4, 6.4, 0)),
        member(node(0, 0, 4), node(0, 6.4, 4)),
        member(node(4, 0, 4), node(4, 6.4, 4)),
        member(node(0, 3.2, 0), node(4, 3.2, 0)),
        member(node(0, 3.2, 4), node(4, 3.2, 4)),
        member(node(0, 3.2, 0), node(0, 3.2, 4)),
        member(node(4, 3.2, 0), node(4, 3.2, 4)),
        member(node(0, 6.4, 0), node(4, 6.4, 0)),
        member(node(0, 6.4, 4), node(4, 6.4, 4)),
        member(node(0, 6.4, 0), node(0, 6.4, 4)),
        member(node(4, 6.4, 0), node(4, 6.4, 4)),
        { ...member(node(0, 0, 0), node(4, 3.2, 0)), materialKey: 'strut_wood', material: { isStrut: true } },
        { ...member(node(0, 0, 0), node(0, 3.2, 4)), materialKey: 'strut_wood', material: { isStrut: true } }
    ];
    const guide = buildGuide({
        members,
        buildingHeight: 6.4,
        targetHeight: 0,
        minFloors: 0,
        testScenario: SANDBOX_LEVEL.testScenario,
        ground: SANDBOX_LEVEL.ground
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'load');
    assert.match(guide.next, /Starta testet själv/);
    assert.doesNotMatch(guide.next, /klarar lastprovet/);
});

test('pågående pelardrag säger hur draget ska göras', () => {
    const guide = buildGuide({
        members: [],
        buildingHeight: 0,
        targetHeight: 6.4,
        activeTool: 'column',
        dragging: true
    });
    assert.equal(guide.id, 'column');
    assert.match(guide.next, /lodlinjen/);
});
