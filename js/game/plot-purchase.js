/**
 * Tomtkortets innehåll och det bekräftade köpet.
 */

import { getSoil } from '../engine/materials.js';
import { plotSite } from './city.js';
import { buyPlot, canBuyPlot, needsAgreement, plotById, useById } from './development.js';
import { estimatesForPlot, landCost, referenceEstimate } from './estimate.js';
import { gameEvents } from './events.js';

function soilText(plot) {
    const layers = (plot.ground?.soilLayers || []).map((layer) => layer.type);
    const names = [...new Set((layers.length ? layers : [plot.ground?.soilType]).filter(Boolean).map((id) => getSoil(id)?.name || id))];
    return names.map((name, i) => (i ? name.toLowerCase() : name)).join(', ');
}

export function plotCardModel(company, plotId, useId = null) {
    const plot = plotById(plotId);
    if (!plot) return null;
    const options = estimatesForPlot(plot, company).map((item) => ({ ...item, useName: useById(item.useId).name }));
    const selected = options.find((item) => item.useId === useId)
        || options.find((item) => item.useId === referenceEstimate(plot, company).useId);
    const land = landCost(plot, company);
    const due = land.price + land.agreement;
    const check = canBuyPlot(company, plot);
    const done = company.completed.some((item) => item.plotId === plot.id);
    const owned = company.ownedPlotIds.includes(plot.id);
    return {
        plotId: plot.id,
        name: plot.name,
        district: plotSite(plot.id)?.district || '',
        price: plot.price,
        areaM2: plot.areaM2,
        agreement: needsAgreement(plot) ? { cost: land.agreement, days: plot.agreement?.days || 0, includes: plot.agreement?.includes || [] } : null,
        soil: soilText(plot),
        foundation: plot.foundation,
        needsPiles: !!plot.needsPiles,
        maxFloors: plot.maxFloors,
        deadlineDays: plot.deadlineDays,
        incidentRisk: plot.incidentRisk,
        problems: plot.problems,
        options,
        selected,
        cash: company.cash,
        due,
        cashAfter: company.cash - selected.total,
        status: done ? 'done' : owned ? 'owned' : check.ok ? 'buyable' : 'refused',
        shortfall: check.ok ? 0 : Math.max(0, due - company.cash)
    };
}

/** Köper tomten efter bekräftelse. Nekas köpet skickas `purchase_refused`. */
export function confirmPurchase(company, plotId, events = gameEvents) {
    const plot = plotById(plotId);
    if (!plot) return { ok: false, reason: 'Tomten finns inte.' };
    const land = landCost(plot, company);
    const due = land.price + land.agreement;
    const result = buyPlot(company, plotId);
    if (result.ok) {
        events.emit('plot_bought', { plotId, price: plot.price, opened: result.opened });
    } else {
        const taken = company.ownedPlotIds.includes(plotId) || company.completed.some((item) => item.plotId === plotId);
        events.emit('purchase_refused', {
            plotId,
            reason: taken ? 'unavailable' : 'insufficient_cash',
            message: result.reason,
            due,
            cash: company.cash,
            shortfall: taken ? 0 : Math.max(0, due - company.cash)
        });
    }
    return result;
}
