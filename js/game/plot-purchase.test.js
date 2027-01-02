import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLOTS, STARTING_CASH, createCompany } from './development.js';
import { createEventBus } from './events.js';
import { confirmPurchase, plotCardModel } from './plot-purchase.js';
import { plotCardMarkup } from './plot-card.js';

test('tomtkortet visar kalkyl för varje tomt utan att köpa något', () => {
    const company = createCompany();
    for (const plot of PLOTS) {
        const model = plotCardModel(company, plot.id);
        assert.equal(model.options.length, plot.allowedUses.length);
        assert.ok(model.soil);
        for (const option of model.options) {
            assert.ok(option.buildCost > 0 && option.rentPerSecond > 0 && option.floors > 0, `${plot.id} ${option.useId}`);
            assert.equal(option.total, plot.price + (plot.agreement?.cost || 0) + option.buildCost);
        }
        assert.equal(model.cashAfter, STARTING_CASH - model.selected.total);
    }
    assert.equal(company.cash, STARTING_CASH);
    assert.deepEqual(company.ownedPlotIds, []);
});

test('kalkylen följer vald användning', () => {
    const company = createCompany();
    assert.equal(plotCardModel(company, 'tegelkanten').selected.useId, 'apartments');
    assert.equal(plotCardModel(company, 'tegelkanten', 'villa').selected.useId, 'villa');
    assert.equal(plotCardModel(company, 'finns-inte'), null);
});

test('köpet sker när det bekräftas', () => {
    const company = createCompany();
    const events = createEventBus();
    const seen = [];
    events.on('*', (event) => seen.push(event));
    assert.equal(plotCardModel(company, 'solbacken').status, 'buyable');
    assert.equal(confirmPurchase(company, 'solbacken', events).ok, true);
    assert.equal(company.cash, STARTING_CASH - 740000);
    assert.equal(seen[0].type, 'plot_bought');
    assert.equal(plotCardModel(company, 'solbacken').status, 'owned');
});

test('för dyr tomt visar Inte än och skickar purchase_refused', () => {
    const company = createCompany();
    const events = createEventBus();
    const seen = [];
    const off = events.on('purchase_refused', (event) => seen.push(event));
    const model = plotCardModel(company, 'citylaget');
    assert.equal(model.status, 'refused');
    assert.equal(model.shortfall, 700000);
    assert.match(plotCardMarkup(model), /Inte än/);
    assert.equal(confirmPurchase(company, 'citylaget', events).ok, false);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].plotId, 'citylaget');
    assert.equal(seen[0].reason, 'insufficient_cash');
    assert.equal(seen[0].shortfall, 700000);
    assert.equal(company.cash, STARTING_CASH);
    off();
    confirmPurchase(company, 'citylaget', events);
    assert.equal(seen.length, 1);
});

test('på avstånd går kortet bara att läsa', () => {
    const html = plotCardMarkup(plotCardModel(createCompany(), 'solbacken'), { canBuyHere: false });
    assert.match(html, /data-pc="buy" disabled/);
});
