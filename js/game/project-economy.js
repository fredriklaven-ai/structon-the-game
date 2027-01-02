/**
 * Avräkningsövergångar för ett projekt. Ingen DOM eller lagring här.
 * Hela nya företagsobjektet, inklusive kassa och aktiv rapport, skrivs i
 * samma localStorage-post innan spelet byter tillstånd.
 */
const reportNumbers = [
    'floors', 'spacing', 'area', 'siteCost', 'structureCost', 'delayCost',
    'overrun', 'lateDays', 'income', 'profit', 'totalCost'
];

export function pendingSettlement(company) {
    return company?.active?.pendingSettlement || null;
}

function validResult(result) {
    return result && typeof result.ok === 'boolean'
        && Array.isArray(result.reasons)
        && result.reasons.every(reason => typeof reason === 'string')
        && reportNumbers.every(key => Number.isFinite(result[key]))
        && result.totalCost >= 0 && result.income >= 0
        && (result.ok || result.income === 0)
        && result.profit === result.income - result.totalCost;
}

export function validSettlement(company, settlement) {
    return settlement && typeof settlement.id === 'string' && settlement.id.length > 0
        && settlement.plotId === company.active?.plotId
        && settlement.useId === company.active?.useId
        && validResult(settlement.result);
}

export function bookSettlement(company, result, id) {
    const active = company?.active;
    if (!active?.plotId || !active.useId || pendingSettlement(company)
        || company.completed.some(item => item.plotId === active.plotId)
        || typeof id !== 'string' || !id || !validResult(result)) return null;
    const cash = company.cash + result.profit;
    if (!Number.isFinite(cash)) return null;
    // Kopiera rapporten: samma utfall återvisas, ingen ny riskdragning.
    const settlement = {
        id, plotId: active.plotId, useId: active.useId,
        result: { ...result, reasons: [...result.reasons] }
    };
    return { ...company, cash, active: { ...active, pendingSettlement: settlement } };
}

export function resolveSettlement(company, id, action) {
    const settlement = pendingSettlement(company);
    if (!settlement || settlement.id !== id || !validSettlement(company, settlement)) return null;
    const { result, plotId, useId } = settlement;
    if (action === 'retry') {
        if (result.ok) return null;
        const cash = company.cash - result.profit;
        if (!Number.isFinite(cash)) return null;
        const { pendingSettlement: _removed, ...active } = company.active;
        return { ...company, cash, active };
    }
    if (action === 'exit') {
        // Nettodeltat bokades redan när rapporten skapades.
        const completed = result.ok && !company.completed.some(item => item.plotId === plotId)
            ? [...company.completed, { plotId, useId, profit: result.profit }]
            : company.completed;
        return { ...company, completed, active: null };
    }
    return null;
}
