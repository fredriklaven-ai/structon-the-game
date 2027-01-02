/**
 * Fastighetsutveckling: tomtköp, användning, kostnad, tid, risk och intäkt.
 * Rena regler så loopen kan testas utan WebGL.
 */

import { LEVELS } from './levels.js';
import { assessDelay } from './schedule.js';
import { applyRent, buildCosts, defaultArea, qualityFor, rentPerMonth, toPerSecond } from './economy.js';
import { assessRisk, drawRiskRoll, ensureRiskRoll } from './risk.js';

export const STARTING_CASH = 2500000;
export const FLOOR_HEIGHT = 3.2;
/** Tidigare hyresnivå, reserv för hus utan känd tomt. */
export const RENT_RATE = 0.0004;

export const USE_CITY_KIND = {
    villa: 'plaster',
    apartments: 'brick',
    office: 'glass',
    shopping: 'concrete'
};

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
        deadlineDays: 19,
        materialLeadDays: 2,
        maxFloors: 2,
        maxHeight: 7.2,
        allowedUses: ['villa'],
        foundation: 'svår',
        needsPiles: true,
        incidentRisk: 0.18,
        incidentKind: 'nära påkörning vid gatan',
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
        deadlineDays: 20,
        materialLeadDays: 1,
        maxFloors: 2,
        maxHeight: 7.4,
        allowedUses: ['villa'],
        foundation: 'medel',
        needsPiles: false,
        incidentRisk: 0.05,
        incidentKind: 'nära påkörning vid gatan',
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
        deadlineDays: 16,
        materialLeadDays: 1,
        maxFloors: 4,
        maxHeight: 14,
        allowedUses: ['villa', 'apartments'],
        foundation: 'medel',
        needsPiles: false,
        incidentRisk: 0.07,
        incidentKind: 'nära påkörning vid gatan',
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
        deadlineDays: 27,
        materialLeadDays: 2,
        maxFloors: 3,
        maxHeight: 11,
        allowedUses: ['apartments', 'shopping'],
        foundation: 'svår',
        needsPiles: true,
        incidentRisk: 0.22,
        incidentKind: 'stopp för kranarbete i flygkorridoren',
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
        deadlineDays: 23,
        materialLeadDays: 1,
        maxFloors: 5,
        maxHeight: 18,
        allowedUses: ['apartments', 'office', 'shopping'],
        foundation: 'lätt',
        needsPiles: false,
        incidentRisk: 0.03,
        incidentKind: 'nära påkörning vid gatan',
        projectRisk: 0.1,
        costFactor: 0.88,
        wind: 18,
        zone: 'development',
        site: 'exploatering',
        agreement: { cost: 340000, days: 5, includes: ['hamngata', 'vatten och avlopp', 'kommunal avgift'] },
        problems: ['exploateringsavtal', 'dyr tomt', 'fast mark och låg tillbudsrisk'],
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
        deadlineDays: 18,
        materialLeadDays: 1,
        maxFloors: 6,
        maxHeight: 22,
        allowedUses: ['office', 'shopping'],
        foundation: 'lätt',
        needsPiles: false,
        incidentRisk: 0.02,
        incidentKind: 'nära påkörning vid gatan',
        projectRisk: 0.08,
        costFactor: 0.82,
        wind: 16,
        zone: 'city',
        site: 'demolished',
        problems: ['riven stadstomt', 'dyrast', 'lätt grund', 'låg tillbudsrisk'],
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

export function createCompany() {
    return {
        cash: STARTING_CASH,
        ownedPlotIds: [],
        completed: [],
        agreements: [],
        projects: {},
        rentBank: 0,
        debt: 0,
        credits: {},
        riskRolls: {},
        pendingSettlement: null,
        active: null
    };
}

function blankProject(plotId) {
    return {
        plotId,
        useId: null,
        daysUsed: 0,
        orderedMaterials: [],
        structureCost: 0
    };
}

function ensureProjects(company) {
    if (!company.projects || typeof company.projects !== 'object' || Array.isArray(company.projects)) {
        company.projects = {};
    }
    return company.projects;
}

export function isProjectStarted(project) {
    return !!(project?.useId || (project?.orderedMaterials || []).length);
}

export function persistActive(company) {
    if (!company?.active?.plotId) return;
    ensureProjects(company)[company.active.plotId] = company.active;
}

export function rentPerSecond(use, areaM2) {
    return Math.max(0, (areaM2 || 0) * (use?.incomePerM2 || 0) * RENT_RATE);
}

export function portfolioRentPerSecond(company) {
    return (company?.completed || []).reduce((sum, item) => sum + (Number(item.rentPerSecond) || 0), 0);
}

export function collectRent(company, dt) {
    if (!company || !(dt > 0)) return 0;
    let rate = 0;
    for (const item of company.completed || []) {
        const rent = Number(item.rentPerSecond) || 0;
        rate += rent;
        item.collectedRent = (item.collectedRent || 0) + rent * dt;
    }
    company.rentBank = (company.rentBank || 0) + applyRent(company, rate * dt);
    const payout = Math.floor(company.rentBank);
    if (payout > 0) {
        company.cash += payout;
        company.rentBank -= payout;
    }
    return payout;
}

function roundCoord(value) {
    return Math.round((Number(value) || 0) * 10) / 10;
}

export function structureSnapshot(members) {
    const bars = [];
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
        if (![ax, ay, az, bx, by, bz].every(Number.isFinite)) continue;
        bars.push({
            ax: roundCoord(ax),
            ay: roundCoord(ay),
            az: roundCoord(az),
            bx: roundCoord(bx),
            by: roundCoord(by),
            bz: roundCoord(bz),
            materialKey: member.materialKey || 'wood'
        });
    }
    return bars;
}

export function structureBounds(bars) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const bar of bars || []) {
        for (const x of [bar.ax, bar.bx]) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
        }
        for (const z of [bar.az, bar.bz]) {
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;
        }
        for (const y of [bar.ay, bar.by]) {
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minZ)) {
        return { width: 0, depth: 0, height: 0, cx: 0, cz: 0, minY: 0 };
    }
    return {
        width: Math.max(0, maxX - minX),
        depth: Math.max(0, maxZ - minZ),
        height: Math.max(0, maxY - minY),
        cx: (minX + maxX) / 2,
        cz: (minZ + maxZ) / 2,
        minY: minY
    };
}

export function structureGroundY(bars) {
    let minY = Infinity;
    for (const bar of bars || []) {
        if (String(bar.materialKey || '').startsWith('pile')) continue;
        minY = Math.min(minY, bar.ay, bar.by);
    }
    return Number.isFinite(minY) ? minY : 0;
}

export function frameHeight(bars, groundY = structureGroundY(bars)) {
    let maxY = -Infinity;
    for (const bar of bars || []) {
        if (String(bar.materialKey || '').startsWith('pile')) continue;
        maxY = Math.max(maxY, bar.ay, bar.by);
    }
    return Number.isFinite(maxY) ? Math.max(0, maxY - groundY) : 0;
}

export function frameColumnSpacing(bars) {
    const bases = [];
    for (const bar of bars || []) {
        const key = String(bar.materialKey || '');
        if (key.startsWith('pile')) continue;
        const dx = Math.abs(bar.bx - bar.ax);
        const dy = Math.abs(bar.by - bar.ay);
        const dz = Math.abs(bar.bz - bar.az);
        if (dy < 0.8 || dx > 0.35 || dz > 0.35) continue;
        const base = bar.ay <= bar.by ? bar : { ax: bar.bx, az: bar.bz };
        if (!bases.some((item) => Math.hypot(item.x - base.ax, item.z - base.az) < 0.2)) {
            bases.push({ x: base.ax, z: base.az });
        }
    }
    let nearest = Infinity;
    for (let i = 0; i < bases.length; i++) {
        for (let j = i + 1; j < bases.length; j++) {
            nearest = Math.min(nearest, Math.hypot(bases[i].x - bases[j].x, bases[i].z - bases[j].z));
        }
    }
    return Number.isFinite(nearest) ? nearest : 0;
}

export function frameFloorLevels(bars) {
    const beams = [];
    for (const bar of bars || []) {
        const key = String(bar.materialKey || '');
        if (key.startsWith('pile') || key.startsWith('strut')) continue;
        const dx = Math.abs(bar.bx - bar.ax);
        const dy = Math.abs(bar.by - bar.ay);
        const dz = Math.abs(bar.bz - bar.az);
        const run = Math.hypot(dx, dz);
        if (run < 0.8 || dy > 0.55 || run <= dy) continue;
        const y = (bar.ay + bar.by) / 2;
        if (y <= 0.35) continue;
        beams.push({
            y,
            alongX: dx >= 0.8 && dx >= dz,
            alongZ: dz >= 0.8 && dz > dx
        });
    }
    beams.sort((a, b) => a.y - b.y);
    const clusters = [];
    for (const beam of beams) {
        const last = clusters[clusters.length - 1];
        if (last && beam.y - last.start <= 0.45) {
            last.alongX = last.alongX || beam.alongX;
            last.alongZ = last.alongZ || beam.alongZ;
            last.sum += beam.y;
            last.count += 1;
        } else {
            clusters.push({
                start: beam.y,
                alongX: beam.alongX,
                alongZ: beam.alongZ,
                sum: beam.y,
                count: 1
            });
        }
    }
    const floors = [0];
    for (const cluster of clusters) {
        if (cluster.alongX && cluster.alongZ) {
            floors.push(Math.round((cluster.sum / cluster.count) * 10) / 10);
        }
    }
    return floors;
}

/** Fasaden på en klar tomt följer den sparade stommens mått, inte en schablon. */
export function frameCladdingSpec(built, useId) {
    if (!built?.fromFrame) return null;
    const kind = useId === 'villa' ? 'wood' : (USE_CITY_KIND[useId] || built.kind || 'plaster');
    const levels = frameFloorLevels(built.bars);
    return {
        width: built.width,
        depth: built.depth,
        height: built.height,
        floors: Math.max(1, levels.length - 1),
        levels,
        kind: kind === 'plaster' ? 'wood' : kind,
        pitched: useId === 'villa' || kind === 'wood' || kind === 'plaster'
    };
}

export function playerBuildingSpec(completion, site) {
    const pad = site?.site === 'demolished'
        ? { maxW: 7.2, maxD: 6.4 }
        : { maxW: 16, maxD: 12 };
    const structure = completion?.structure || [];
    const bounds = structureBounds(structure);
    const groundY = structureGroundY(structure);
    const rawHeight = frameHeight(structure, groundY);
    const fromFrame = structure.length > 0 && rawHeight > 0.4;
    const floors = fromFrame
        ? Math.max(1, floorCount(rawHeight) || completion?.floors || 1)
        : Math.max(1, completion?.floors || 2);
    const kind = USE_CITY_KIND[completion?.useId] || 'plaster';
    const fromArea = Math.sqrt(Math.max(12, (completion?.area || 40) / floors));
    let width = fromFrame ? Math.max(bounds.width, 0.6) : (bounds.width || fromArea);
    let depth = fromFrame ? Math.max(bounds.depth, 0.6) : (bounds.depth || fromArea * 0.72);
    const scale = Math.min(1, pad.maxW / Math.max(width, 0.8), pad.maxD / Math.max(depth, 0.8));
    width = fromFrame ? width * scale : Math.max(3.2, width * scale);
    depth = fromFrame ? depth * scale : Math.max(2.8, depth * scale);
    const bars = structure.map((bar) => ({
        ax: (bar.ax - bounds.cx) * scale,
        ay: (bar.ay - groundY) * scale,
        az: (bar.az - bounds.cz) * scale,
        bx: (bar.bx - bounds.cx) * scale,
        by: (bar.by - groundY) * scale,
        bz: (bar.bz - bounds.cz) * scale,
        materialKey: bar.materialKey
    }));
    const height = fromFrame ? rawHeight * scale : floors * FLOOR_HEIGHT;
    return {
        floors,
        kind,
        width,
        depth,
        height,
        spacing: fromFrame ? frameColumnSpacing(structure) * scale : 0,
        bars,
        scale,
        fromFrame
    };
}

export function normalizeCompletedItem(item) {
    if (!item?.plotId) return item;
    const plot = plotById(item.plotId);
    const use = useById(item.useId);
    const area = Number(item.area);
    const floors = Number(item.floors);
    const resolvedArea = Number.isFinite(area) && area > 0
        ? area
        : Math.round((plot?.areaM2 || 0) * 0.45);
    const resolvedFloors = Number.isFinite(floors) && floors > 0
        ? floors
        : (use?.minFloors || 1);
    const rent = Number(item.rentPerSecond);
    return {
        ...(item.quality ? { quality: item.quality } : {}),
        plotId: item.plotId,
        useId: item.useId,
        profit: item.profit,
        area: resolvedArea,
        floors: resolvedFloors,
        rentPerSecond: Number.isFinite(rent) && rent > 0 ? rent : (toPerSecond(rentPerMonth(plot, use, defaultArea(use))) || rentPerSecond(use, resolvedArea)),
        structure: Array.isArray(item.structure) ? item.structure : [],
        collectedRent: Number(item.collectedRent) || 0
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
    if (company.active && company.active.plotId !== plot.id && isProjectStarted(company.active)) {
        return { ok: false, reason: 'Avsluta det pågående bygget först.' };
    }
    const projects = ensureProjects(company);
    if (company.active && company.active.plotId !== plot.id) persistActive(company);
    if (!projects[plot.id]) projects[plot.id] = blankProject(plot.id);
    ensureRiskRoll(company, plot.id);
    company.active = projects[plot.id];
    return { ok: true, plot, cash: company.cash };
}

export function buyPlot(company, plotId) {
    const plot = plotById(plotId);
    const check = canBuyPlot(company, plot);
    if (!check.ok) return check;
    company.cash -= plot.price;
    company.ownedPlotIds.push(plot.id);
    ensureRiskRoll(company, plot.id);
    const projects = ensureProjects(company);
    if (!projects[plot.id]) projects[plot.id] = blankProject(plot.id);
    const canOpen = !company.active || !isProjectStarted(company.active);
    if (canOpen) {
        if (company.active && company.active.plotId !== plot.id) persistActive(company);
        company.active = projects[plot.id];
    }
    return { ok: true, plot, cash: company.cash, opened: canOpen };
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
    persistActive(company);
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
    persistActive(company);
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

/** Flyttar ett gammalt hus till den nya hyran. Hyran sänks aldrig. */
export function migrateLegacyRent(item) {
    const plot = plotById(item.plotId);
    const use = useById(item.useId);
    const area = Number(item.area);
    const hasArea = Number.isFinite(area) && area > 0;
    const stored = Number(item.rentPerSecond);
    const legacy = Number.isFinite(stored) && stored > 0
        ? stored
        : rentPerSecond(use, hasArea ? area : Math.round((plot?.areaM2 || 0) * 0.45));
    const next = toPerSecond(rentPerMonth(plot, use, hasArea ? area : defaultArea(use)));
    return { ...item, rentPerSecond: Math.max(legacy, next) };
}

export function developmentCost(plot, use, areaM2) {
    return buildCosts(plot, use, areaM2, 0).siteCost;
}

/**
 * Räknar fram utfallet för ett försök utan att ändra företaget.
 * `riskRoll` är tomtens sparade dragning; utan den dras en ny med `rng`.
 */
export function settleProject({ plot, use, stats, members, daysUsed, structureCost, riskRoll, trafficPlan = false, rng = Math.random, withQuality = true }) {
    const check = checkDevelopmentConstraints(plot, use, stats, members);
    const footprint = buildingFootprint(members);
    const measured = structureMeasured(members);
    const area = builtFloorArea({
        buildingWidth: measured ? footprint.width : stats?.buildingWidth,
        buildingDepth: measured ? footprint.depth : stats?.buildingDepth
    }, check.floors);
    const { siteCost, structureCost: frameCost } = buildCosts(plot, use, area, structureCost || 0);
    const risk = assessRisk(plot, { siteCost, roll: riskRoll || drawRiskRoll(rng), trafficPlan });
    const plannedDays = Number(daysUsed) || 0;
    const { lateDays, delayCost, tooLate } = assessDelay(plot, plannedDays, risk.incidentDays);
    const structuralOk = (stats?.brokenMembersCount || 0) === 0 && (stats?.maxStressRatio || 0) <= 0.9;
    const failure = !structuralOk ? 'structure' : !check.ok ? 'constraints' : tooLate ? 'late' : null;
    const ok = !failure;
    const income = 0;
    const { quality, factor } = qualityFor(withQuality ? (Number(stats?.maxStressRatio) || 0) : NaN);
    const monthlyRent = ok ? rentPerMonth(plot, use, area, factor) : 0;
    const totalCost = Math.round(frameCost + siteCost + delayCost + risk.overrun + risk.incidentCost + risk.trafficPlanCost);
    return {
        ok,
        failure,
        reasons: [
            ...check.reasons,
            structuralOk ? null : 'Konstruktionen klarade inte lastprovet.',
            tooLate ? 'Tidsfristen överskreds för mycket.' : null
        ].filter(Boolean),
        floors: check.floors,
        spacing: check.spacing,
        area,
        maxStress: Number(stats?.maxStressRatio) || 0,
        siteCost,
        structureCost: frameCost,
        daysUsed: plannedDays + risk.incidentDays,
        deadlineDays: plot.deadlineDays,
        delayCost,
        lateDays,
        ...risk,
        income,
        quality: ok ? quality : null,
        rentPerMonth: monthlyRent,
        rentPerSecond: toPerSecond(monthlyRent),
        structure: structureSnapshot(members),
        profit: income - totalCost,
        totalCost
    };
}
