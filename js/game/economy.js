/**
 * Ekonomi: kostnader och hyror ur referenstabellen, kvalitet och skuld.
 * Rena regler utan beroenden till development.js.
 */

import { REFERENCE_PROJECTS, nominalBayArea } from './schedule.js';

/** En hyresmånad är 60 sekunder speltid. */
export const RENT_MONTH_SECONDS = 60;
export const DEBT_REPAYMENT_SHARE = 0.5;
const FRAME_SHARE = 0.4;

/** Referensprojekt: total kostnad med tomt och avtal, hyra per månad. */
export const ECONOMY = {
    solbacken: { area: 128, total: 1250000, rent: 100000 },
    karrtomten: { area: 128, total: 1000000, rent: 90000 },
    tegelkanten: { area: 288, total: 2000000, rent: 170000 },
    flygstraket: { area: 288, total: 2600000, rent: 230000 },
    hamnlaget: { area: 432, total: 3800000, rent: 300000 },
    citylaget: { area: 540, total: 4800000, rent: 380000 }
};

/** Relativa nivåer mellan användningar på samma tomt. */
const USE_LEVEL = {
    villa: { cost: 0.75, rent: 0.85, size: 1, floors: 2 },
    apartments: { cost: 1, rent: 1, size: 1, floors: 3 },
    office: { cost: 1.25, rent: 1.15, size: 1, floors: 4 },
    shopping: { cost: 1.6, rent: 1.4, size: 1.25, floors: 2 }
};

/** Uppmätt materialkostnad för förvalets stomme. Används för att skala stommens andel. */
const BASE_FRAME_COST = {
    'solbacken:villa': 118384,
    'karrtomten:villa': 181240,
    'tegelkanten:villa': 118378,
    'tegelkanten:apartments': 167954,
    'flygstraket:apartments': 262502,
    'flygstraket:shopping': 680714,
    'hamnlaget:apartments': 168132,
    'hamnlaget:office': 897146,
    'hamnlaget:shopping': 582450,
    'citylaget:office': 897146,
    'citylaget:shopping': 582450
};

const volume = (level) => level.floors * level.size;

/** Byggd yta för förvalets stomme. */
export const defaultArea = (use) => nominalBayArea(use) * (use?.minFloors || 1);

/**
 * Tills projekteringen får fler fack motsvarar förvalets stomme hela
 * referensprojektets yta. Returnerar ytan som ekonomin räknar på.
 */
export function economicArea(plot, use, builtArea) {
    const ref = ECONOMY[plot?.id];
    const level = USE_LEVEL[use?.id];
    if (!ref || !level) return builtArea || 0;
    const refLevel = USE_LEVEL[REFERENCE_PROJECTS[plot.id].useId];
    const floorEquivalents = (builtArea || 0) / nominalBayArea(use);
    return ref.area * (floorEquivalents * level.size) / volume(refLevel);
}

function rates(plot, use) {
    const ref = ECONOMY[plot?.id];
    const level = USE_LEVEL[use?.id];
    if (!ref || !level) return null;
    const refLevel = USE_LEVEL[REFERENCE_PROJECTS[plot.id].useId];
    const land = plot.price + (plot.zone === 'development' ? (plot.agreement?.cost || 0) : 0);
    return {
        cost: ((ref.total - land) / ref.area) * (level.cost / refLevel.cost),
        rent: (ref.rent / ref.area) * (level.rent / refLevel.rent)
    };
}

/** Byggkostnad uppdelad på stomme och övrig utveckling. */
export function buildCosts(plot, use, builtArea, frameCost = 0) {
    const r = rates(plot, use);
    if (!r) return { structureCost: Math.round(frameCost || 0), siteCost: Math.round((builtArea || 0) * (use?.costPerM2 || 0) * (plot?.costFactor || 1)) };
    const budget = economicArea(plot, use, builtArea) * r.cost;
    const level = USE_LEVEL[use.id];
    const base = BASE_FRAME_COST[`${plot.id}:${use.id}`];
    const baseBudget = economicArea(plot, use, nominalBayArea(use) * level.floors) * r.cost;
    const structureCost = base ? (frameCost || 0) * (baseBudget * FRAME_SHARE) / base : (frameCost || 0);
    const siteCost = base ? budget * (1 - FRAME_SHARE) : budget;
    return { structureCost: Math.round(structureCost), siteCost: Math.round(siteCost) };
}

/** Skalar stommens materialkostnad till ekonomins nivå. */
export function scaledFrameCost(plot, use, frameCost) {
    return buildCosts(plot, use, 0, frameCost).structureCost;
}

export function qualityFor(maxStress) {
    if (!Number.isFinite(maxStress)) return { quality: 'normal', factor: 1 };
    if (maxStress <= 0.6) return { quality: 'high', factor: 1.1 };
    if (maxStress > 0.8) return { quality: 'low', factor: 0.9 };
    return { quality: 'normal', factor: 1 };
}

export function rentPerMonth(plot, use, builtArea, factor = 1) {
    const r = rates(plot, use);
    if (!r) return 0;
    return Math.round(economicArea(plot, use, builtArea) * r.rent * factor);
}

export const toPerSecond = (perMonth) => (perMonth || 0) / RENT_MONTH_SECONDS;
export const toPerMonth = (perSecond) => Math.round((perSecond || 0) * RENT_MONTH_SECONDS);

/** Betalar en kostnad. Det kassan inte täcker blir skuld. */
export function charge(company, amount) {
    const fromCash = Math.min(Math.max(0, company.cash), Math.max(0, amount));
    const toDebt = Math.max(0, amount - fromCash);
    company.cash -= fromCash;
    if (toDebt > 0) company.debt = (company.debt || 0) + toDebt;
    return { fromCash, toDebt };
}

export function refund(company, { fromCash = 0, toDebt = 0 }) {
    company.cash += fromCash;
    if (toDebt > 0) {
        const left = (company.debt || 0) - toDebt;
        company.debt = Math.max(0, left);
        if (left < 0) company.cash -= left;
    }
}

/** Fördelar inkommen hyra mellan skuld och kassa. Returnerar beloppet till kassan. */
export function applyRent(company, amount) {
    const debt = company.debt || 0;
    if (debt <= 0 || amount <= 0) return amount;
    const repaid = Math.min(debt, amount * DEBT_REPAYMENT_SHARE);
    company.debt = debt - repaid < 0.005 ? 0 : debt - repaid;
    return amount - repaid;
}

/** Hyran löper under körning och bygge, och pausar i menyer, scener och dold flik. */
export function rentRuns({ gameState, developmentMode = true, paused = false, hidden = false }) {
    if (paused || hidden) return false;
    if (gameState === 'drive') return true;
    return !!developmentMode && (gameState === 'build' || gameState === 'cladding' || gameState === 'test');
}
