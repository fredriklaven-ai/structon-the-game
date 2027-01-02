import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    disastersAreLive,
    historyNodeRecord,
    liveDisastersApplyIn,
    nodeLockedForDelete,
    physicsRunsInState
} from './sandbox.js';

test('sandlådan är live när någon last är på', () => {
    assert.equal(disastersAreLive({}), false);
    assert.equal(disastersAreLive({ wind: 0, rain: 0, earthquake: 0, landslide: false }), false);
    assert.equal(disastersAreLive({ wind: 12 }), true);
    assert.equal(disastersAreLive({ rain: 0.2 }), true);
    assert.equal(disastersAreLive({ earthquake: 1.5 }), true);
    assert.equal(disastersAreLive({ landslide: true }), true);
});

test('fysiken stegas i test, simulate och live-bygge', () => {
    assert.equal(physicsRunsInState('build', false), false);
    assert.equal(physicsRunsInState('build', true), true);
    assert.equal(physicsRunsInState('build', true, true), false);
    assert.equal(physicsRunsInState('test', false), true);
    assert.equal(physicsRunsInState('simulate', false), true);
    assert.equal(physicsRunsInState('drive', true), false);
    assert.equal(physicsRunsInState('cladding', true), false);
    assert.equal(liveDisastersApplyIn('build'), true);
    assert.equal(liveDisastersApplyIn('test'), false);
    assert.equal(liveDisastersApplyIn('cladding'), false);
});

test('undo sparar ritningen och live-grundlagda noder får raderas', () => {
    const moved = {
        x: 1.4,
        y: 6.9,
        z: 0.3,
        initialX: 0,
        initialY: 8,
        initialZ: 0,
        fixed: true,
        initialFixed: false,
        isBedrockPinned: true,
        initialBedrockPinned: false,
        isGroundAnchor: true,
        soilType: 'moraine',
        id: 'node_live'
    };
    const record = historyNodeRecord(moved);
    assert.equal(record.x, 0);
    assert.equal(record.y, 8);
    assert.equal(record.z, 0);
    assert.equal(record.fixed, false);
    assert.equal(record.isBedrockPinned, false);
    assert.equal(nodeLockedForDelete(moved), false);
    assert.equal(nodeLockedForDelete({ initialFixed: true, fixed: true }), true);
});
