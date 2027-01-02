/**
 * Fjärdbankens kreditsteg och skyddsnät. Varje utbetalning sker en gång
 * och bokförs i company.credits.
 */

import { plotById } from './development.js';
import { ECONOMY } from './economy.js';
import { estimatesForPlot, referenceEstimate } from './estimate.js';

export const CREDIT_SHARE = 0.6;

/** Kreditsteg efter ett uppdrag, projektet det gäller och reservnivå för kassan. */
export const CREDIT_STEPS = {
    m03: { plotId: 'karrtomten', topUpTo: 1300000 },
    m04: { plotId: 'tegelkanten', topUpTo: 2200000 },
    m05: { plotId: 'flygstraket', topUpTo: 3000000 },
    m06: { plotId: 'hamnlaget', topUpTo: 4300000 },
    m08: { plotId: 'citylaget', topUpTo: 5300000 }
};

const isDone = (company, plotId) => company.completed.some((item) => item.plotId === plotId);
const ledger = (company) => (company.credits ||= {});

function pay(company, key, entry) {
    company.cash += entry.amount;
    ledger(company)[key] = entry;
    return { ...entry, paid: true };
}

/** Det dyraste tillåtna projektet på tomten, räknat på det som återstår att betala. */
export function maxProjectCost(company, plotId) {
    const plot = plotById(plotId);
    if (!plot || isDone(company, plotId)) return 0;
    return Math.max(0, ...estimatesForPlot(plot, company).map((item) => item.total));
}

/**
 * Betalar kreditsteget efter `missionId`: 60 % av nästa referensprojekt,
 * och därefter påfyllning upp till den dyraste tillåtna användningen.
 */
export function payCreditStep(company, missionId, { plotId, topUpTo } = {}) {
    const key = `step:${missionId}`;
    if (ledger(company)[key]) return { ...company.credits[key], paid: false };
    const step = CREDIT_STEPS[missionId] || {};
    const target = plotId || step.plotId;
    const ref = ECONOMY[target];
    if (!ref || !plotById(target)) {
        const floor = Number(topUpTo ?? step.topUpTo) || 0;
        const amount = Math.max(0, Math.round(floor - company.cash));
        return pay(company, key, { plotId: target || null, base: 0, topUp: amount, amount, fallback: true });
    }
    const base = Math.round(ref.total * CREDIT_SHARE);
    const topUp = Math.max(0, Math.ceil(maxProjectCost(company, target) - (company.cash + base)));
    return pay(company, key, { plotId: target, base, topUp, amount: base + topUp, fallback: false });
}

/** Skyddsnät när ett uppdrag startar: fyller på det som saknas till referensprojektet. */
export function paySafetyNet(company, missionId, plotId) {
    const key = `net:${missionId}`;
    const plot = plotById(plotId);
    if (!plot || ledger(company)[key] || isDone(company, plotId)) return { amount: 0, paid: false };
    const amount = Math.max(0, Math.ceil(referenceEstimate(plot, company).total - company.cash));
    if (!amount) return { amount: 0, paid: false };
    return pay(company, key, { plotId, amount });
}
