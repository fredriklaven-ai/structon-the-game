import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGuide, classifyFrame } from './build-guide.js';
import { PLOTS, USES } from './development.js';

function node(x, y, z = 0) {
    return { x, y, z };
}

function member(a, b) {
    return { nodeA: a, nodeB: b, isBroken: false };
}

const plot = PLOTS.find((item) => item.id === 'tegelkanten');
const villa = USES.villa;

test('tom tomt ber om material och förklarar noder, balkar och pelare', () => {
    const guide = buildGuide({
        developmentMode: true,
        orderedMaterials: [],
        members: [],
        buildingHeight: 0,
        targetHeight: 6.4
    });
    assert.equal(guide.id, 'order');
    assert.equal(guide.ready, false);
    assert.match(guide.next, /Beställ/);
    assert.equal(guide.how.length, 4);
    assert.match(guide.how[0], /Nod/);
    assert.match(guide.how[1], /Pelare/);
    assert.match(guide.how[2], /Balk/);
    assert.match(guide.how[3], /Analys/);
});

test('efter beställning är nästa steg att resa en pelare', () => {
    const guide = buildGuide({
        developmentMode: true,
        orderedMaterials: ['column_wood', 'wood'],
        members: [],
        buildingHeight: 0,
        targetHeight: 6.4
    });
    assert.equal(guide.id, 'column');
    assert.equal(guide.recommendTool, 'column');
    assert.match(guide.next, /dra rakt upp/i);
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
    assert.match(guide.next, /samma höjd/);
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

test('en stomme som når villa-kraven är redo att analyseras', () => {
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
        orderedMaterials: ['column_wood', 'wood'],
        members,
        buildingHeight: 6.4,
        buildingDepth: 4,
        targetHeight: 6.4,
        plot,
        use: villa
    });
    assert.equal(guide.id, 'ready');
    assert.equal(guide.ready, true);
    assert.equal(guide.recommendTool, 'inspect');
    assert.match(guide.next, /Analys/);
});

test('saknat djup pekar på byggplanet innan analys', () => {
    const members = [
        member(node(0, 0, 0), node(0, 6.4, 0)),
        member(node(4, 0, 0), node(4, 6.4, 0)),
        member(node(0, 6.4, 0), node(4, 6.4, 0))
    ];
    const guide = buildGuide({
        developmentMode: true,
        orderedMaterials: ['column_wood', 'wood'],
        members,
        buildingHeight: 6.4,
        buildingDepth: 0,
        targetHeight: 6.4,
        plot,
        use: villa
    });
    assert.equal(guide.ready, false);
    assert.equal(guide.id, 'raise');
    assert.match(guide.next, /djup/i);
    assert.match(guide.next, /byggplanet/);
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
