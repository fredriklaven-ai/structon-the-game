import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITY_PLOTS } from './city.js';
import { mapBounds, plotAtMapPoint, plotMapEntries, plotStatus, projectToMap, shortPrice } from './plot-map.js';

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

test('ett klick på kartan träffar närmaste tomt', () => {
    for (const [id, site] of Object.entries(CITY_PLOTS)) {
        const p = projectToMap(site.x, site.z, 300, 248);
        assert.equal(plotAtMapPoint(p.x + 4, p.y - 3, 300, 248), id);
    }
    assert.equal(plotAtMapPoint(2, 246, 300, 248), null);
});

test('listan visar pris med avtal och om kassan räcker', () => {
    const entries = plotMapEntries({ cash: 2500000, ownedPlotIds: ['karrtomten'], completed: [] });
    const byId = Object.fromEntries(entries.map((entry) => [entry.id, entry]));
    assert.equal(byId.solbacken.cost, 920000);
    assert.equal(byId.solbacken.affordable, true);
    assert.equal(byId.citylaget.affordable, false);
    assert.equal(byId.karrtomten.cost, 0);
    assert.equal(byId.karrtomten.affordable, true);
    assert.equal(shortPrice(460000), '460 tkr');
    assert.equal(shortPrice(1280000), '1,28 mkr');
});
