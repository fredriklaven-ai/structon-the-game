/**
 * Avräkning en gång per försök. Kassa, färdigt hus och en fryst rapport
 * ändras tillsammans och sparas i samma post. Rapporten ligger kvar i
 * company.pendingSettlement tills spelaren har valt, även efter omladdning.
 */

import { normalizeCompletedItem, persistActive, plotById, settleProject, useById } from './development.js';
import { ensureRiskRoll } from './risk.js';
import { charge, refund } from './economy.js';

let counter = 0;

export function newAttemptId() {
    counter += 1;
    return globalThis.crypto?.randomUUID?.()
        || `${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2)}`;
}

function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        Object.values(value).forEach(deepFreeze);
    }
    return value;
}

export function pendingSettlement(company) {
    return company?.pendingSettlement || null;
}

const REPORT_NUMBERS = ['floors', 'spacing', 'area', 'siteCost', 'structureCost', 'delayCost', 'overrun', 'lateDays', 'rentPerSecond', 'profit', 'totalCost'];

/** Läser en sparad rapport. Oläsliga eller inaktuella rapporter ger null. */
export function restoreSettlement(company, saved) {
    if (!saved || typeof saved.id !== 'string' || !saved.id) return null;
    const { result, plotId, useId } = saved;
    if (!plotById(plotId) || !useById(useId) || !Number.isFinite(saved.cashDelta)) return null;
    if (!result || typeof result.ok !== 'boolean' || !Array.isArray(result.reasons)) return null;
    if (!REPORT_NUMBERS.every((key) => Number.isFinite(result[key]))) return null;
    const done = (company.completed || []).some((item) => item.plotId === plotId);
    if (result.ok ? !done : (done || company.active?.plotId !== plotId)) return null;
    return deepFreeze(structuredClone(saved));
}

/**
 * Bokför ett försök. Returnerar rapporten, eller null om en rapport redan
 * väntar, tomten är klar eller samma försök redan har avräknats.
 */
export function bookSettlement(company, result, id = newAttemptId()) {
    const active = company?.active;
    if (!active?.plotId || !active.useId || !result || !id) return null;
    if (pendingSettlement(company) || company.lastSettlementId === id) return null;
    if (company.completed.some((item) => item.plotId === active.plotId)) return null;
    const cashDelta = result.profit;
    if (!Number.isFinite(cashDelta)) return null;

    const { plotId, useId } = active;
    const payment = charge(company, -cashDelta);
    if (cashDelta > 0) company.cash += cashDelta;
    if (result.ok) {
        company.completed.push(normalizeCompletedItem({
            plotId,
            useId,
            profit: result.profit,
            area: result.area,
            floors: result.floors,
            rentPerSecond: result.rentPerSecond,
            quality: result.quality,
            structure: structuredClone(result.structure || []),
            collectedRent: 0
        }));
        if (company.projects) delete company.projects[plotId];
        company.ownedPlotIds = company.ownedPlotIds.filter((owned) => owned !== plotId);
        company.active = null;
    } else {
        persistActive(company);
    }
    company.pendingSettlement = deepFreeze({
        id,
        plotId,
        useId,
        cashDelta,
        payment,
        cashAfter: company.cash,
        debtAfter: Math.round(company.debt || 0),
        result: structuredClone(result)
    });
    return company.pendingSettlement;
}

/** Räknar och bokför det aktiva projektet med tomtens sparade slump. */
export function settleActiveProject(company, { stats, members, id }) {
    const active = company?.active;
    const plot = plotById(active?.plotId);
    const use = useById(active?.useId);
    if (!plot || !use || pendingSettlement(company)) return null;
    const result = settleProject({
        plot,
        use,
        stats,
        members,
        daysUsed: active.daysUsed || 0,
        structureCost: stats?.totalCost || 0,
        riskRoll: ensureRiskRoll(company, plot.id),
        trafficPlan: !!active.trafficPlan
    });
    return bookSettlement(company, result, id);
}

/**
 * Stänger rapporten. 'retry' återför kostnaden för ett underkänt försök,
 * 'close' behåller utfallet. Ett gammalt eller redan stängt id ger null.
 */
export function resolveSettlement(company, id, action) {
    const settlement = pendingSettlement(company);
    if (!settlement || settlement.id !== id) return null;
    if (action === 'retry') {
        if (settlement.result.ok) return null;
        if (settlement.payment && settlement.cashDelta <= 0) refund(company, settlement.payment);
        else company.cash -= settlement.cashDelta;
    } else if (action === 'close') {
        persistActive(company);
        company.active = null;
    } else {
        return null;
    }
    company.pendingSettlement = null;
    company.lastSettlementId = id;
    return settlement;
}
