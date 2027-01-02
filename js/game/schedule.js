/**
 * Byggtid: dagar för ett projekt, frister och försening.
 * Rena regler utan beroenden till development.js, som läser härifrån.
 */

import { MATERIALS } from '../engine/materials.js';

export const SETUP_DAYS = 2;
export const DAYS_PER_FLOOR = 1;
export const DAYS_PER_BAY = 0.5;
export const STRUT_DAYS = 2;
export const PILE_DAYS = 2;
export const DELAY_COST_PER_DAY = 22000;
export const MAX_LATE_DAYS = 8;
export const DEADLINE_MARGIN = 1.15;

const STOREY = 3.2;

/** Referensprojekt per tomt. Fristerna och skalningen av fack utgår härifrån. */
export const REFERENCE_PROJECTS = {
    solbacken: { useId: 'villa', bays: 4, floors: 2 },
    karrtomten: { useId: 'villa', bays: 4, floors: 2 },
    tegelkanten: { useId: 'apartments', bays: 6, floors: 3 },
    flygstraket: { useId: 'apartments', bays: 6, floors: 3 },
    hamnlaget: { useId: 'office', bays: 6, floors: 4 },
    citylaget: { useId: 'office', bays: 6, floors: 5 }
};

export function agreementDays(plot) {
    return plot?.zone === 'development' ? (plot.agreement?.days || 0) : 0;
}

const roundDays = (days) => Math.round(days * 10) / 10;

/** Dagar innan något har rests: avtal och ledtid. */
export function preparationDays(plot, materialCount = 0) {
    return agreementDays(plot) + (plot?.materialLeadDays || 0) * materialCount;
}

/** Byggdagar för ett projekt, uppdelade per post. */
export function constructionSchedule(plot, { materialCount = 0, floors = 0, bays = 0, struts = false, piles = false } = {}) {
    const parts = {
        agreement: agreementDays(plot),
        lead: (plot?.materialLeadDays || 0) * materialCount,
        setup: SETUP_DAYS,
        floors: DAYS_PER_FLOOR * floors,
        bays: DAYS_PER_BAY * bays,
        struts: struts ? STRUT_DAYS : 0,
        piles: piles ? PILE_DAYS : 0
    };
    const total = roundDays(Object.values(parts).reduce((sum, days) => sum + days, 0));
    return { ...parts, total };
}

/** Referensprojektets dagar. Grund, pelare och balkar, plus strävor och pålar vid behov. */
export function referenceDays(plot, { struts = true } = {}) {
    const ref = REFERENCE_PROJECTS[plot?.id];
    if (!ref) return 0;
    const piles = !!plot.needsPiles;
    return constructionSchedule(plot, {
        materialCount: 3 + (struts ? 1 : 0) + (piles ? 1 : 0),
        floors: ref.floors,
        bays: ref.bays,
        struts,
        piles
    }).total;
}

export function standardDeadline(plot) {
    return Math.round(referenceDays(plot) * DEADLINE_MARGIN);
}

/**
 * Tills projekteringen får fler fack motsvarar ett rest fack hela
 * referensprojektets fackantal, så att förvalet ger samma dagar.
 */
export function bayScale(plot) {
    return REFERENCE_PROJECTS[plot?.id]?.bays || 1;
}

/** Ytan för ett fack i dagens förvalda stomme. */
export function nominalBayArea(use) {
    return Math.max(use?.minColumnSpacing || 3, 4) * Math.max(use?.minDepth || 3.5, 4);
}

/** Räknar om en fotavtrycksyta till fack i dagsformeln. */
export function equivalentBays(plot, use, footprintArea) {
    const built = Math.max(1, Math.round((footprintArea || 0) / nominalBayArea(use)));
    return built * bayScale(plot);
}

const pos = (node) => ({
    x: node.initialX ?? node.x ?? 0,
    y: node.initialY ?? node.y ?? 0,
    z: node.initialZ ?? node.z ?? 0
});

/** Läser av ritningen, även om stommen har svajat eller gått sönder i provet. */
export function measureFrame(members, surfaceY) {
    const materials = new Set();
    let struts = false;
    let piles = false;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let minY = Infinity;
    const points = [];
    for (const member of members || []) {
        if (!member?.nodeA || !member?.nodeB) continue;
        const key = String(member.materialKey || member.material?.id || '');
        const mat = MATERIALS[key] || member.material || {};
        materials.add(key);
        if (mat.isPile || member.isPile || key.startsWith('pile')) {
            piles = true;
            continue;
        }
        const a = pos(member.nodeA);
        const b = pos(member.nodeB);
        const rise = Math.abs(b.y - a.y);
        const run = Math.hypot(b.x - a.x, b.z - a.z);
        if (mat.isStrut || key.startsWith('strut') || (mat.isTensionOnly && rise >= 0.8 && run >= 0.8)) struts = true;
        for (const p of [a, b]) {
            minX = Math.min(minX, p.x);
            maxX = Math.max(maxX, p.x);
            minZ = Math.min(minZ, p.z);
            maxZ = Math.max(maxZ, p.z);
            minY = Math.min(minY, p.y);
            points.push(p);
        }
    }
    let height = 0;
    for (const p of points) {
        const ground = surfaceY ? (Number(surfaceY(p.x)) || 0) : minY;
        height = Math.max(height, p.y - ground);
    }
    height = Math.round(height * 10) / 10;
    return {
        empty: materials.size === 0,
        materialCount: materials.size,
        floors: Math.max(0, Math.floor((height + 0.15) / STOREY)),
        footprint: points.length ? (maxX - minX) * (maxZ - minZ) : 0,
        struts,
        piles
    };
}

export function frameSchedule(plot, use, members, surfaceY) {
    const frame = measureFrame(members, surfaceY);
    const bays = equivalentBays(plot, use, frame.footprint);
    return { ...constructionSchedule(plot, { ...frame, bays }), bayCount: bays, floorCount: frame.floors, hasStruts: frame.struts };
}

/** Dagar för ett projekt. Före första byggdelen räknas beställda material. */
export function projectDays(plot, use, project, members, surfaceY) {
    const ordered = (project?.orderedMaterials || []).length;
    if (!(members || []).some((member) => member?.nodeA && member?.nodeB)) return preparationDays(plot, ordered);
    return frameSchedule(plot, use, members, surfaceY).total;
}

export function lateDaysFor(plot, days) {
    return Math.max(0, Math.ceil(roundDays((Number(days) || 0) - (plot?.deadlineDays || 0))));
}

/**
 * Försening. Tillbudets dagar kostar som annan försening men kan aldrig
 * ensamma föra projektet över gränsen för underkänt.
 */
export function assessDelay(plot, plannedDays, extraDays = 0) {
    const lateDays = lateDaysFor(plot, (Number(plannedDays) || 0) + extraDays);
    return {
        lateDays,
        delayCost: lateDays * DELAY_COST_PER_DAY,
        tooLate: lateDaysFor(plot, plannedDays) > MAX_LATE_DAYS
    };
}
