/**
 * Företagets sparfil: versionsnummer, migrering och läsning/skrivning.
 * Nya fält på företaget följer med automatiskt. Lägg till ett steg i
 * MIGRATIONS och höj COMPANY_SAVE_VERSION när gamla data måste skrivas om.
 */

import { createCompany, migrateLegacyRent, needsAgreement, normalizeCompletedItem, persistActive, plotById } from './development.js';
import { createCar } from './city.js';
import { isRiskRoll } from './risk.js';
import { preparationDays } from './schedule.js';
import { restoreSettlement } from './settlement.js';

export const COMPANY_SAVE_KEY = 'structon_company';
export const COMPANY_BACKUP_KEY = 'structon_company_backup';
export const COMPANY_SAVE_VERSION = 2;

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value : []);
const finite = (value, fallback) => (value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback);

/** Steg n skriver om version n till version n + 1. */
const MIGRATIONS = [
    // 0 → 1: sparfiler utan version.
    (save) => {
        const projects = isObject(save.projects) ? { ...save.projects } : {};
        if (isObject(save.active) && save.active.plotId) projects[save.active.plotId] = save.active;

        // Före exploateringsavtalen saknades listan. Redan köpta tomter får avtalet utan kostnad.
        let agreements = save.agreements;
        if (!Array.isArray(agreements)) {
            const ids = new Set([...list(save.ownedPlotIds), ...Object.keys(projects)]);
            agreements = [...ids].filter((id) => needsAgreement(plotById(id)));
        }

        // Dagarna följde den gamla formeln och räknas om när bygget öppnas.
        const rebase = (project) => {
            const plot = plotById(project?.plotId);
            if (!plot || !isObject(project)) return project;
            const started = !!project.useId || (needsAgreement(plot) && agreements.includes(plot.id));
            return { ...project, daysUsed: started ? preparationDays(plot, list(project.orderedMaterials).length) : 0 };
        };
        return {
            ...save,
            agreements,
            projects: Object.fromEntries(Object.entries(projects).map(([id, project]) => [id, rebase(project)])),
            active: isObject(save.active) ? rebase(save.active) : null
        };
    },
    // 1 → 2: ny ekonomi. Gamla hus behåller minst sin hyra och negativ kassa blir skuld.
    (save) => {
        const cash = finite(save.cash, 0);
        return {
            ...save,
            ...(cash < 0 ? { cash: 0, debt: -cash } : {}),
            completed: list(save.completed).map((item) => (isObject(item) && item.plotId ? migrateLegacyRent(item) : item))
        };
    }
];

export function saveVersion(save) {
    return Number.isInteger(save?.schemaVersion) && save.schemaVersion > 0 ? save.schemaVersion : 0;
}

export function migrateCompanySave(save) {
    let data = isObject(save) ? { ...save } : {};
    for (let version = saveVersion(data); version < COMPANY_SAVE_VERSION; version++) {
        data = { ...MIGRATIONS[version](data), schemaVersion: version + 1 };
    }
    return data;
}

function normalizeProject(project, plotId = project?.plotId) {
    if (!isObject(project) || typeof plotId !== 'string') return null;
    return {
        ...project,
        plotId,
        useId: project.useId || null,
        daysUsed: finite(project.daysUsed, 0),
        orderedMaterials: list(project.orderedMaterials),
        structureCost: finite(project.structureCost, 0)
    };
}

/** Gör om innehållet i en sparfil till ett spelbart företag. */
export function companyFromSave(save) {
    const data = migrateCompanySave(save);
    const fresh = createCompany();
    const completed = list(data.completed).filter((item) => isObject(item) && item.plotId).map(normalizeCompletedItem);
    const isDone = (id) => completed.some((item) => item.plotId === id);
    const projects = {};
    for (const [id, project] of Object.entries(isObject(data.projects) ? data.projects : {})) {
        const clean = normalizeProject(project, id);
        if (clean && !isDone(id)) projects[id] = clean;
    }
    let active = normalizeProject(data.active);
    if (active && isDone(active.plotId)) active = null;
    const ownedPlotIds = list(data.ownedPlotIds).filter((id) => typeof id === 'string');
    if (active && !ownedPlotIds.includes(active.plotId)) ownedPlotIds.push(active.plotId);

    const company = {
        ...fresh,
        ...data,
        cash: finite(data.cash, fresh.cash),
        ownedPlotIds,
        completed,
        agreements: list(data.agreements),
        projects,
        rentBank: finite(data.rentBank, 0),
        debt: Math.max(0, finite(data.debt, 0)),
        credits: isObject(data.credits) ? data.credits : {},
        riskRolls: Object.fromEntries(Object.entries(isObject(data.riskRolls) ? data.riskRolls : {}).filter(([, roll]) => isRiskRoll(roll))),
        car: createCar(data.car),
        active,
        pendingSettlement: null
    };
    persistActive(company);
    company.pendingSettlement = restoreSettlement(company, data.pendingSettlement);
    return company;
}

export function serializeCompany(company) {
    persistActive(company);
    company.schemaVersion = Math.max(COMPANY_SAVE_VERSION, saveVersion(company));
    return JSON.stringify({ ...company, car: company.car || createCar() });
}

function backUp(storage, raw) {
    try {
        storage.setItem(COMPANY_BACKUP_KEY, raw);
    } catch (e) {
        console.warn(e);
    }
}

/** Läser sparfilen. Oläsliga och nyare filer kopieras undan innan de skrivs över. */
export function readCompany(storage) {
    let raw = null;
    try {
        storage = storage || globalThis.localStorage;
        raw = storage.getItem(COMPANY_SAVE_KEY);
        if (!raw) return createCompany();
        const parsed = JSON.parse(raw);
        if (!isObject(parsed)) throw new Error('Sparfilen är inget objekt.');
        if (saveVersion(parsed) > COMPANY_SAVE_VERSION) backUp(storage, raw);
        return companyFromSave(parsed);
    } catch (e) {
        console.warn(e);
        if (raw) backUp(storage, raw);
        return createCompany();
    }
}

export function writeCompany(company, storage) {
    try {
        (storage || globalThis.localStorage).setItem(COMPANY_SAVE_KEY, serializeCompany(company));
        return true;
    } catch (e) {
        console.warn(e);
        return false;
    }
}
