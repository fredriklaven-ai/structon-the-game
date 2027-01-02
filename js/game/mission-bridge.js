/**
 * Kopplar spelets händelsebuss och tillstånd till uppdragsmotorn.
 */

import { checkDevelopmentConstraints, plotById, useById } from './development.js';
import { MissionEngine } from './mission-engine.js';
import { measureFrame } from './schedule.js';

export const MISSIONS_URL = 'data/missions.json';

export const GAME_EVENTS = [
    'map_opened', 'plot_bought', 'purchase_refused', 'agreement_signed', 'use_chosen', 'frame_erected',
    'design_changed', 'oath_opened', 'oath_cancelled', 'oath_submitted', 'load_test_started',
    'project_settled', 'report_closed'
];

export async function loadMissions(url = MISSIONS_URL, fetcher = globalThis.fetch) {
    const response = await fetcher(url);
    if (!response.ok) throw new Error(`Uppdragen kunde inte läsas (${response.status}).`);
    return response.json();
}

/** Läser av stommen på den aktiva tomten. */
export function frameState(company, stats, members) {
    const plot = plotById(company.active?.plotId);
    const use = useById(company.active?.useId);
    if (!plot || !use || !members?.length) return null;
    return { plotId: plot.id, ok: checkDevelopmentConstraints(plot, use, stats, members).ok, piles: measureFrame(members).piles };
}

/** Översätter spelets läge till det motorn behöver. */
export function worldFromGame(game) {
    const company = game.company;
    const driving = game.gameState === 'drive';
    const building = !driving && game.developmentMode && !!game.currentLevel?.development && game.gameState !== 'market';
    const siteId = building ? game.currentLevel.development.plotId : (game.siteId || null);
    let frame = null;
    if (building && ['build', 'oath', 'cladding'].includes(game.gameState) && !game.ui?.isInteracting) {
        frame = frameState(company, game.physics.stats, game.physics.members);
    }
    return { car: company.car, driving, mapOpen: driving && !!game.plotMapOpen, siteId, frame };
}

export function connectMissions(data, company, bus, options = {}) {
    const engine = new MissionEngine(data, company, options);
    const read = options.world || (() => undefined);
    const offs = GAME_EVENTS.map((type) => bus.on(type, (event) => {
        const world = read();
        if (world) engine.world = world;
        engine.handle(type, event);
    }));
    return { engine, tick: (dt) => engine.update(dt, read()), disconnect: () => offs.forEach((off) => off()) };
}
