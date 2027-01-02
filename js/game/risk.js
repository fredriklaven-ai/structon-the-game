/**
 * Risk i ett byggprojekt. Slumpen dras en gång per tomt och sparas i
 * company.riskRolls, så att ett nytt försök eller en omladdning ger samma utfall.
 */

export const OVERRUN_SHARE = 0.14;
export const INCIDENT_SHARE = 0.08;
export const INCIDENT_DAYS = 2;
export const TRAFFIC_PLAN_COST = 30000;

const isRoll = (value) => typeof value === 'number' && value >= 0 && value < 1;

export function isRiskRoll(roll) {
    return !!roll && isRoll(roll.overrun) && isRoll(roll.incident);
}

export function drawRiskRoll(rng = Math.random) {
    return { overrun: rng(), incident: rng() };
}

export function ensureRiskRoll(company, plotId, rng = Math.random) {
    if (!company.riskRolls || typeof company.riskRolls !== 'object') company.riskRolls = {};
    if (!isRiskRoll(company.riskRolls[plotId])) company.riskRolls[plotId] = drawRiskRoll(rng);
    return company.riskRolls[plotId];
}

/** Planen betalas vid avräkningen, så den kan väljas om fram till dess. */
export function setTrafficPlan(project, on) {
    if (!project) return false;
    project.trafficPlan = !!on;
    return project.trafficPlan;
}

export function assessRisk(plot, { siteCost = 0, roll, trafficPlan = false } = {}) {
    const incident = !trafficPlan && roll.incident < (plot.incidentRisk || 0);
    return {
        overrun: roll.overrun < (plot.projectRisk || 0) ? Math.round(siteCost * OVERRUN_SHARE) : 0,
        incident,
        incidentKind: incident ? (plot.incidentKind || 'tillbud på arbetsplatsen') : null,
        incidentCost: incident ? Math.round(siteCost * INCIDENT_SHARE) : 0,
        incidentDays: incident ? INCIDENT_DAYS : 0,
        trafficPlan: !!trafficPlan,
        trafficPlanCost: trafficPlan ? TRAFFIC_PLAN_COST : 0
    };
}
