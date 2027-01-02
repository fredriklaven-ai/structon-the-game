/**
 * Fastighetsutveckling: tomtköp, användning, kostnad, tid, risk och intäkt.
 * Rena regler så loopen kan testas utan WebGL.
 */

import { LEVELS } from './levels.js';

export const STARTING_CASH = 2500000;
export const FLOOR_HEIGHT = 3.2;

export const USES = {
    villa: {
        id: 'villa',
        name: 'Villa',
        minFloors: 2,
        minColumnSpacing: 3,
        minDepth: 3.5,
        costPerM2: 6200,
        incomePerM2: 34000,
        materials: ['concrete_cast', 'wood', 'strut_wood', 'column_wood'],
        strongStructure: false
    },
    apartments: {
        id: 'apartments',
        name: 'Flerbostadshus',
        minFloors: 3,
        minColumnSpacing: 3.5,
        minDepth: 4,
        costPerM2: 8800,
        incomePerM2: 41000,
        materials: ['concrete_cast', 'concrete_reinforced', 'brick', 'wood', 'strut_wood', 'strut_steel', 'column_rc', 'column_wood', 'tension_rod'],
        strongStructure: false
    },
    office: {
        id: 'office',
        name: 'Kontor',
        minFloors: 4,
        minColumnSpacing: 4,
        minDepth: 4.5,
        costPerM2: 11800,
        incomePerM2: 47000,
        materials: ['concrete_cast', 'concrete_reinforced', 'steel', 'strut_steel', 'column_rc', 'column_steel', 'tension_rod', 'pile_friction', 'pile_driven'],
        strongStructure: true
    },
    shopping: {
        id: 'shopping',
        name: 'Köpcentrum',
        minFloors: 2,
        minColumnSpacing: 6,
        minDepth: 6,
        minPlotArea: 900,
        costPerM2: 14600,
        incomePerM2: 56000,
        materials: ['concrete_cast', 'concrete_reinforced', 'steel', 'strut_steel', 'column_rc', 'column_steel', 'tension_rod', 'pile_driven', 'pile_bored'],
        strongStructure: true
    }
};

function levelById(id) {
    return LEVELS.find((level) => level.id === id);
}

function cloneGround(levelId, patch = {}) {
    const level = levelById(levelId);
    return { ...structuredClone(level.ground), ...patch };
}

export const PLOTS = [
    {
        id: 'karrtomten',
        name: 'Kärrtomten',
        price: 460000,
        areaM2: 380,
        deadlineDays: 14,
        materialLeadDays: 3,
        maxFloors: 2,
        maxHeight: 7.2,
        allowedUses: ['villa'],
        foundation: 'svår',
        needsPiles: true,
        accidentRisk: 0.18,
        accidentKind: 'vägkollision',
        projectRisk: 0.32,
        costFactor: 1.35,
        wind: 16,
        zone: 'city',
        site: 'demolished',
        problems: ['riven stadstomt', 'blöt lera', 'kort tidsfrist', 'väg intill tomten', 'bygglov högst 2 våningar'],
        ground: cloneGround('level_1', {
            seed: 91,
            soilType: 'wet_soft_clay',
            bedrockY: -5.4,
            soilLayers: [
                { type: 'wet_soft_clay', share: 0.45 },
                { type: 'soft_clay', share: 0.30 },
                { type: 'moraine', share: 0.25 }
            ]
        }),
        testScenario: { duration: 8, wind: 16, rain: 0.55, earthquake: 0, landslide: true, name: 'Höstregn och skredrisk' }
    },
    {
        id: 'solbacken',
        name: 'Solbacken',
        price: 740000,
        areaM2: 520,
        deadlineDays: 24,
        materialLeadDays: 2,
        maxFloors: 2,
        maxHeight: 7.4,
        allowedUses: ['villa'],
        foundation: 'medel',
        needsPiles: false,
        accidentRisk: 0.05,
        accidentKind: 'vägkollision',
        projectRisk: 0.16,
        costFactor: 1.05,
        wind: 14,
        zone: 'development',
        site: 'exploatering',
        agreement: { cost: 180000, days: 4, includes: ['lokalgata', 'vatten och avlopp', 'kommunal avgift'] },
        problems: ['exploateringsavtal', 'kuperad morän', 'bygglov högst 2 våningar'],
        ground: cloneGround('level_1'),
        testScenario: { duration: 8, wind: 14, rain: 0.3, earthquake: 0, landslide: false, name: 'Höststorm och regn' }
    },
    {
        id: 'tegelkanten',
        name: 'Tegelkanten',
        price: 1280000,
        areaM2: 760,
        deadlineDays: 30,
        materialLeadDays: 2,
        maxFloors: 4,
        maxHeight: 14,
        allowedUses: ['villa', 'apartments'],
        foundation: 'medel',
        needsPiles: false,
        accidentRisk: 0.07,
        accidentKind: 'vägkollision',
        projectRisk: 0.18,
        costFactor: 1.0,
        wind: 20,
        zone: 'city',
        site: 'demolished',
        problems: ['riven stadstomt', 'bergsspricka', 'bygglov högst 4 våningar'],
        ground: cloneGround('level_2'),
        testScenario: { duration: 10, wind: 20, rain: 0.45, earthquake: 1.6, landslide: false, name: 'Kuling och mikroskalv' }
    },
    {
        id: 'flygstraket',
        name: 'Flygstråket',
        price: 990000,
        areaM2: 1400,
        deadlineDays: 22,
        materialLeadDays: 3,
        maxFloors: 3,
        maxHeight: 11,
        allowedUses: ['apartments', 'shopping'],
        foundation: 'svår',
        needsPiles: true,
        accidentRisk: 0.22,
        accidentKind: 'flygkollision',
        projectRisk: 0.26,
        costFactor: 1.22,
        wind: 24,
        zone: 'development',
        site: 'exploatering',
        agreement: { cost: 260000, days: 6, includes: ['tillfart', 'dagvatten', 'kommunal avgift'] },
        problems: ['exploateringsavtal', 'stor tomt men lös mark', 'flygkorridor', 'kort tidsfrist', 'höjdbegränsning'],
        ground: cloneGround('level_2', {
            seed: 64,
            leftX: -18,
            rightX: 18,
            soilType: 'soft_clay',
            bedrockY: -6.2,
            soilLayers: [
                { type: 'soft_clay', share: 0.5 },
                { type: 'sand', share: 0.2 },
                { type: 'moraine', share: 0.3 }
            ]
        }),
        testScenario: { duration: 10, wind: 24, rain: 0.4, earthquake: 0, landslide: false, name: 'Sidvind i flygkorridoren' }
    },
    {
        id: 'hamnlaget',
        name: 'Hamnläget',
        price: 2100000,
        areaM2: 1600,
        deadlineDays: 38,
        materialLeadDays: 2,
        maxFloors: 5,
        maxHeight: 18,
        allowedUses: ['apartments', 'office', 'shopping'],
        foundation: 'lätt',
        needsPiles: false,
        accidentRisk: 0.03,
        accidentKind: 'vägkollision',
        projectRisk: 0.1,
        costFactor: 0.88,
        wind: 18,
        zone: 'development',
        site: 'exploatering',
        agreement: { cost: 340000, days: 5, includes: ['hamngata', 'vatten och avlopp', 'kommunal avgift'] },
        problems: ['exploateringsavtal', 'dyr tomt', 'fast mark och låg olycksrisk'],
        ground: cloneGround('level_3', {
            soilType: 'moraine',
            bedrockY: -3.2,
            soilLayers: [
                { type: 'gravel', share: 0.25 },
                { type: 'moraine', share: 0.75 }
            ],
            cracks: [],
            ravines: []
        }),
        testScenario: { duration: 10, wind: 18, rain: 0.25, earthquake: 0, landslide: false, name: 'Kustvind' }
    },
    {
        id: 'citylaget',
        name: 'Cityläget',
        price: 3200000,
        areaM2: 1900,
        deadlineDays: 42,
        materialLeadDays: 1,
        maxFloors: 6,
        maxHeight: 22,
        allowedUses: ['office', 'shopping'],
        foundation: 'lätt',
        needsPiles: false,
        accidentRisk: 0.02,
        accidentKind: 'vägkollision',
        projectRisk: 0.08,
        costFactor: 0.82,
        wind: 16,
        zone: 'city',
        site: 'demolished',
        problems: ['riven stadstomt', 'dyrast', 'lätt grund', 'låg olycksrisk'],
        ground: cloneGround('level_3', {
            soilType: 'gravel',
            bedrockY: -2.4,
            soilLayers: [
                { type: 'gravel', share: 0.4 },
                { type: 'moraine', share: 0.6 }
            ],
            cracks: [],
            ravines: []
        }),
        testScenario: { duration: 10, wind: 16, rain: 0.2, earthquake: 0, landslide: false, name: 'Stadskvarterets vind' }
    }
];

export const COMPANY_SAVE_VERSION = 2;

export function createCompany() {
    return {
        saveVersion: COMPANY_SAVE_VERSION,
        cash: STARTING_CASH,
        ownedPlotIds: [],
        completed: [],
        agreements: [],
        active: null
    };
}


/**
 * Upgrade legacy localStorage company saves without changing earned state.
 * Saves that predate agreement tracking get grandfathered agreements only for
 * development plots already owned, completed, or represented by the active
 * project. Explicit agreement arrays are authoritative, including an empty one.
 */
export function migrateCompanySave(saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return createCompany();
    const version = Number.isInteger(saved.saveVersion) ? saved.saveVersion : 0;
    const ownedPlotIds = Array.isArray(saved.ownedPlotIds) ? [...saved.ownedPlotIds] : [];
    const completed = Array.isArray(saved.completed) ? saved.completed : [];
    const hasAgreementHistory = Array.isArray(saved.agreements);
    let agreements = hasAgreementHistory ? [...saved.agreements] : [];
    if (version < COMPANY_SAVE_VERSION && !hasAgreementHistory) {
        const legacyPlotIds = new Set([
            ...ownedPlotIds,
            ...completed.map((item) => item?.plotId).filter(Boolean),
            saved.active?.plotId
        ].filter(Boolean));
        const grandfathered = PLOTS
            .filter((plot) => plot.zone === 'development' && legacyPlotIds.has(plot.id))
            .map((plot) => plot.id);
        agreements = [...new Set([...agreements, ...grandfathered])];
    }
    return {
        ...saved,
        saveVersion: COMPANY_SAVE_VERSION,
        ownedPlotIds,
        completed,
        agreements
    };
}

export function needsAgreement(plot) {
    return plot?.zone === 'development';
}

export function hasAgreement(company, plotId) {
    return !!company?.agreements?.includes(plotId);
}

export function signAgreement(company, plotId) {
    const plot = plotById(plotId);
    if (!plot) return { ok: false, reason: 'Tomten finns inte.' };
    if (!needsAgreement(plot)) return { ok: true, already: true, plot };
    if (!company.ownedPlotIds.includes(plot.id)) {
        return { ok: false, reason: 'Köp tomten innan exploateringsavtalet tecknas.' };
    }
    if (hasAgreement(company, plot.id)) return { ok: true, already: true, plot, cash: company.cash };
    const cost = plot.agreement?.cost || 0;
    if (company.cash < cost) return { ok: false, reason: 'Kassan räcker inte till exploateringsavtalet.' };
    company.cash -= cost;
    company.agreements = [...(company.agreements || []), plot.id];
    if (company.active?.plotId === plot.id) {
        company.active.daysUsed = Math.round(((company.active.daysUsed || 0) + (plot.agreement?.days || 0)) * 10) / 10;
    }
    return { ok: true, plot, cash: company.cash, cost, days: plot.agreement?.days || 0 };
}

export function plotById(id) {
    return PLOTS.find((plot) => plot.id === id) || null;
}

export function useById(id) {
    return USES[id] || null;
}

export function usesForPlot(plot) {
    return (plot?.allowedUses || []).map((id) => USES[id]).filter(Boolean);
}

export function canBuyPlot(company, plot) {
    if (!plot) return { ok: false, reason: 'Tomten finns inte.' };
    if (company.completed.some((item) => item.plotId === plot.id)) {
        return { ok: false, reason: 'Tomten är redan utvecklad.' };
    }
    if (company.ownedPlotIds.includes(plot.id)) {
        return { ok: false, reason: 'Tomten är redan köpt.' };
    }
    if (company.active && company.active.plotId !== plot.id) {
        return { ok: false, reason: 'Avsluta det pågående projektet först.' };
    }
    const agreementCost = needsAgreement(plot) && !hasAgreement(company, plot.id)
        ? (plot.agreement?.cost || 0)
        : 0;
    if (company.cash < plot.price + agreementCost) {
        return {
            ok: false,
            reason: agreementCost
                ? 'Kassan räcker inte till tomten och exploateringsavtalet.'
                : 'Kassan räcker inte till tomten.'
        };
    }
    return { ok: true };
}

export function resumePlot(company, plotId) {
    const plot = plotById(plotId);
    if (!plot) return { ok: false, reason: 'Tomten finns inte.' };
    if (company.completed.some((item) => item.plotId === plot.id)) {
        return { ok: false, reason: 'Tomten är redan utvecklad.' };
    }
    if (!company.ownedPlotIds.includes(plot.id)) {
        return { ok: false, reason: 'Tomten är inte köpt.' };
    }
    if (company.active && company.active.plotId !== plot.id) {
        return { ok: false, reason: 'Avsluta det pågående projektet först.' };
    }
    if (!company.active || company.active.plotId !== plot.id) {
        company.active = {
            plotId: plot.id,
            useId: null,
            daysUsed: 0,
            orderedMaterials: [],
            structureCost: 0
        };
    }
    return { ok: true, plot, cash: company.cash };
}

export function buyPlot(company, plotId) {
    const plot = plotById(plotId);
    const check = canBuyPlot(company, plot);
    if (!check.ok) return check;
    company.cash -= plot.price;
    company.ownedPlotIds.push(plot.id);
    company.active = {
        plotId: plot.id,
        useId: null,
        daysUsed: 0,
        orderedMaterials: [],
        structureCost: 0
    };
    return { ok: true, plot, cash: company.cash };
}

export function chooseUse(company, useId) {
    const project = company.active;
    const plot = plotById(project?.plotId);
    const use = useById(useId);
    if (!project || !plot) return { ok: false, reason: 'Köp en tomt först.' };
    if (needsAgreement(plot) && !hasAgreement(company, plot.id)) {
        return { ok: false, reason: 'Teckna exploateringsavtal innan användningen väljs.' };
    }
    if (!use || !plot.allowedUses.includes(use.id)) {
        return { ok: false, reason: 'Användningen är inte tillåten på tomten.' };
    }
    if (use.minPlotArea && plot.areaM2 < use.minPlotArea) {
        return { ok: false, reason: `${use.name} kräver minst ${use.minPlotArea} m² tomt.` };
    }
    project.useId = use.id;
    project.orderedMaterials = [];
    project.daysUsed = needsAgreement(plot) ? (plot.agreement?.days || 0) : 0;
    return { ok: true, use, plot };
}

export function orderMaterial(company, materialKey) {
    const project = company.active;
    const plot = plotById(project?.plotId);
    const use = useById(project?.useId);
    if (!project || !plot || !use) return { ok: false, reason: 'Välj användning först.' };
    if (!materialsForProject(plot, use).includes(materialKey)) return { ok: false, reason: 'Materialet ingår inte i användningen.' };
    if (project.orderedMaterials.includes(materialKey)) return { ok: true, already: true, daysUsed: project.daysUsed };
    project.orderedMaterials.push(materialKey);
    project.daysUsed += plot.materialLeadDays;
    return { ok: true, daysUsed: project.daysUsed, leadDays: plot.materialLeadDays };
}

export function materialReady(company, materialKey) {
    if (!company?.active?.useId) return true;
    return company.active.orderedMaterials.includes(materialKey);
}

export function noteConstructionDay(company, days = 0.5) {
    if (!company?.active) return 0;
    company.active.daysUsed = Math.round((company.active.daysUsed + days) * 10) / 10;
    return company.active.daysUsed;
}

export function materialsForProject(plot, use) {
    const keys = [...(use?.materials || [])];
    if (plot?.needsPiles) {
        for (const key of ['pile_friction', 'pile_driven', 'pile_bored']) {
            if (!keys.includes(key)) keys.push(key);
        }
    }
    return keys;
}

export function levelFromProject(plot, use) {
    return {
        id: `plot_${plot.id}_${use.id}`,
        name: `${plot.name} · ${use.name}`,
        subtitle: use.name,
        category: use.id === 'villa' ? 'residential' : use.id === 'shopping' ? 'commercial' : 'highrise',
        description: plot.problems.join(', '),
        budget: Number.MAX_SAFE_INTEGER,
        targetHeight: Math.min(plot.maxHeight, use.minFloors * FLOOR_HEIGHT),
        minFloors: use.minFloors,
        allowedMaterials: materialsForProject(plot, use),
        ground: plot.ground,
        testScenario: plot.testScenario,
        starThresholds: { stars3_budget: 0, stars2_budget: 0, maxStressAllowed: 0.9 },
        development: { plotId: plot.id, useId: use.id }
    };
}

export function columnBases(members) {
    const bases = [];
    for (const member of members || []) {
        if (member.isBroken) continue;
        const a = member.nodeA;
        const b = member.nodeB;
        if (!a || !b) continue;
        const ax = a.initialX ?? a.x;
        const ay = a.initialY ?? a.y;
        const az = a.initialZ ?? a.z ?? 0;
        const bx = b.initialX ?? b.x;
        const by = b.initialY ?? b.y;
        const bz = b.initialZ ?? b.z ?? 0;
        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        const horiz = Math.hypot(dx, dz);
        if (Math.abs(dy) < 1.2 || horiz > Math.abs(dy) * 0.45) continue;
        const baseIsA = ay <= by;
        const point = { x: baseIsA ? ax : bx, z: baseIsA ? az : bz };
        if (!bases.some((other) => Math.hypot(other.x - point.x, other.z - point.z) < 0.45)) {
            bases.push(point);
        }
    }
    return bases;
}

export function nearestColumnSpacing(bases) {
    if (!bases || bases.length < 2) return 0;
    let nearest = Infinity;
    for (let i = 0; i < bases.length; i++) {
        for (let j = i + 1; j < bases.length; j++) {
            const dist = Math.hypot(bases[i].x - bases[j].x, bases[i].z - bases[j].z);
            if (dist < nearest) nearest = dist;
        }
    }
    return Number.isFinite(nearest) ? nearest : 0;
}

export function floorCount(height) {
    return Math.max(0, Math.floor((height + 0.15) / FLOOR_HEIGHT));
}

export function buildingFootprint(members) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const member of members || []) {
        if (member.isBroken) continue;
        for (const node of [member.nodeA, member.nodeB]) {
            if (!node || node.isGroundAnchor) continue;
            const x = node.initialX ?? node.x;
            const z = node.initialZ ?? node.z ?? 0;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;
        }
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minZ)) return { width: 0, depth: 0 };
    return {
        width: Math.max(0, maxX - minX),
        depth: Math.max(0, maxZ - minZ)
    };
}

export function builtFloorArea(stats, floors) {
    const width = Math.max(0, stats?.buildingWidth || 0);
    const depth = Math.max(0, stats?.buildingDepth || 0);
    return Math.round(width * depth * Math.max(1, floors) * 10) / 10;
}

function structureMeasured(members) {
    return (members || []).some((member) => {
        if (member.isBroken) return false;
        return [member.nodeA, member.nodeB].some((node) => node && !node.isGroundAnchor);
    });
}

export function checkDevelopmentConstraints(plot, use, stats, members) {
    const reasons = [];
    const footprint = buildingFootprint(members);
    const depth = structureMeasured(members) ? footprint.depth : (stats?.buildingDepth || 0);
    const floors = floorCount(stats?.buildingHeight || 0);
    const spacing = nearestColumnSpacing(columnBases(members));
    if (floors < use.minFloors) reasons.push(`${use.name} kräver minst ${use.minFloors} våningar.`);
    if (floors > plot.maxFloors) reasons.push(`Bygglovet tillåter högst ${plot.maxFloors} våningar.`);
    if ((stats?.buildingHeight || 0) > plot.maxHeight + 0.05) {
        reasons.push(`Bygglovet tillåter högst ${plot.maxHeight} m.`);
    }
    if (depth + 0.05 < use.minDepth) {
        reasons.push(`${use.name} kräver minst ${use.minDepth} m djup.`);
    }
    if (spacing + 0.05 < use.minColumnSpacing) {
        reasons.push(`${use.name} kräver minst ${use.minColumnSpacing} m mellan pelare.`);
    }
    if (use.strongStructure) {
        const strong = (members || []).some((member) => {
            const key = member.materialKey || '';
            return key.includes('steel') || key.includes('reinforced') || key === 'column_rc' || key === 'column_steel';
        });
        if (!strong) reasons.push(`${use.name} kräver starkare stomme i stål eller armerad betong.`);
    }
    if (plot.needsPiles) {
        const piled = (members || []).some((member) => {
            if (member.isBroken) return false;
            const key = member.materialKey || '';
            return member.isPile || key.startsWith('pile');
        });
        if (!piled) reasons.push(`${plot.name} kräver pålning genom den svaga marken.`);
    }
    return { ok: reasons.length === 0, reasons, floors, spacing };
}

export function developmentCost(plot, use, areaM2) {
    return Math.round(areaM2 * use.costPerM2 * plot.costFactor);
}

export function settleProject({ plot, use, stats, members, daysUsed, structureCost, rng = Math.random }) {
    const check = checkDevelopmentConstraints(plot, use, stats, members);
    const footprint = buildingFootprint(members);
    const measured = structureMeasured(members);
    const area = builtFloorArea({
        buildingWidth: measured ? footprint.width : stats?.buildingWidth,
        buildingDepth: measured ? footprint.depth : stats?.buildingDepth
    }, check.floors);
    const siteCost = developmentCost(plot, use, area);
    const lateDays = Math.max(0, Math.ceil(daysUsed - plot.deadlineDays));
    const delayCost = lateDays * 22000;
    const projectHit = rng() < plot.projectRisk;
    const overrun = projectHit ? Math.round(siteCost * 0.14) : 0;
    const accident = rng() < plot.accidentRisk;
    const structuralOk = (stats?.brokenMembersCount || 0) === 0 && (stats?.maxStressRatio || 0) <= 0.9;
    const income = check.ok && structuralOk && !accident ? Math.round(area * use.incomePerM2) : 0;
    const totalCost = Math.round((structureCost || 0) + siteCost + delayCost + overrun);
    return {
        ok: check.ok && structuralOk && !accident && lateDays <= 8,
        reasons: [
            ...check.reasons,
            structuralOk ? null : 'Konstruktionen klarade inte lastprovet.',
            accident ? `Olycka: ${plot.accidentKind}.` : null,
            lateDays > 8 ? 'Tidsfristen överskreds för mycket.' : null
        ].filter(Boolean),
        floors: check.floors,
        spacing: check.spacing,
        area,
        siteCost,
        structureCost: Math.round(structureCost || 0),
        delayCost,
        overrun,
        lateDays,
        accident,
        income,
        profit: income - totalCost,
        totalCost
    };
}
