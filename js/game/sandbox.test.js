import { test } from 'node:test';
import assert from 'node:assert/strict';
import { disastersAreLive, physicsRunsInState } from './sandbox.js';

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
    assert.equal(physicsRunsInState('test', false), true);
    assert.equal(physicsRunsInState('simulate', false), true);
    assert.equal(physicsRunsInState('drive', true), false);
    assert.equal(physicsRunsInState('cladding', true), false);
});
