import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITY_PLOTS } from './city.js';
import { mapBounds, plotMapEntries, plotStatus, projectToMap } from './plot-map.js';

test('kartan skiljer ledig, köpt och klar tomt', () => {
    const company = {
        ownedPlotIds: ['karrtomten', 'citylaget'],
        completed: [{ plotId: 'citylaget', useId: 'apartments' }]
    };
    assert.equal(plotStatus(company, 'tegelkanten'), 'ledig');
    assert.equal(plotStatus(company, 'karrtomten'), 'köpt');
    assert.equal(plotStatus(company, 'citylaget'), 'klar');
});

test('kartan tar med varje tomt', () => {
    const entries = plotMapEntries({ ownedPlotIds: [], completed: [] });
    assert.equal(entries.length, Object.keys(CITY_PLOTS).length);
    assert.deepEqual(entries.map((entry) => entry.id).sort(), Object.keys(CITY_PLOTS).sort());
    assert.ok(entries.every((entry) => entry.label === 'Ledig'));
    assert.ok(entries.some((entry) => entry.name === 'Cityläget'));
});

test('norr ligger uppåt och öster åt höger på kartan', () => {
    const bounds = mapBounds();
    const south = projectToMap(0, bounds.minZ + 10, 300, 240, bounds);
    const north = projectToMap(0, bounds.maxZ - 10, 300, 240, bounds);
    const west = projectToMap(bounds.minX + 10, 0, 300, 240, bounds);
    const east = projectToMap(bounds.maxX - 10, 0, 300, 240, bounds);
    assert.ok(north.y < south.y);
    assert.ok(east.x > west.x);
});
