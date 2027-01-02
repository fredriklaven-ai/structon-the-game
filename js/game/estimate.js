/**
 * Kalkyl för ett projekt innan det byggs. Projekteringsgruppens stomme
 * reses i en egen fysikmotor och räknas av utan riskutfall.
 */

import { PhysicsEngine } from '../engine/physics.js';
import { TerrainEngine } from '../engine/terrain.js';
import { hasAgreement, needsAgreement, settleProject, usesForPlot } from './development.js';
import { defaultDesign, erectDesignedFrame } from './projektering.js';
import { REFERENCE_PROJECTS, projectDays } from './schedule.js';

const cache = new Map();
const CALM = { overrun: 0.999, incident: 0.999 };

export function landCost(plot, company = null) {
    const owned = !!company?.ownedPlotIds?.includes(plot.id);
    const agreement = needsAgreement(plot) && !hasAgreement(company, plot.id) ? (plot.agreement?.cost || 0) : 0;
    return { price: owned ? 0 : plot.price, agreement };
}

/** Beräknat utfall. `total` är det som återstår att betala för företaget. */
export function estimateProject(plot, use, { design = defaultDesign(plot, use), company = null } = {}) {
    const key = `${plot.id}|${use.id}|${JSON.stringify(design)}`;
    let build = cache.get(key);
    if (!build) {
        const physics = new PhysicsEngine();
        physics.terrain = new TerrainEngine(plot.ground);
        erectDesignedFrame(physics, design, plot, use);
        const days = projectDays(plot, use, {}, physics.members, (x) => physics.terrain.surfaceY(x));
        const result = settleProject({
            plot, use, stats: physics.stats, members: physics.members,
            daysUsed: days, structureCost: physics.stats.totalCost, riskRoll: CALM, withQuality: false
        });
        build = {
            useId: use.id,
            floors: result.floors,
            area: result.area,
            days,
            lateDays: result.lateDays,
            delayCost: result.delayCost,
            buildCost: result.totalCost,
            rentPerSecond: result.rentPerSecond,
            rentPerMonth: result.rentPerMonth
        };
        cache.set(key, build);
    }
    const land = landCost(plot, company);
    return { ...build, ...land, total: land.price + land.agreement + build.buildCost };
}

export function estimatesForPlot(plot, company = null) {
    return usesForPlot(plot).map((use) => estimateProject(plot, use, { company }));
}

export function referenceEstimate(plot, company = null) {
    const uses = usesForPlot(plot);
    const use = uses.find((item) => item.id === REFERENCE_PROJECTS[plot.id]?.useId) || uses[0];
    return estimateProject(plot, use, { company });
}
