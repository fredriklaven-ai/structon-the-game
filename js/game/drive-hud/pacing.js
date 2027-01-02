/**
 * Tempo för samtalen på den nya kartan, där en körning tar 20–60 sekunder.
 * Målet visas när det nämns, samtal i bilen börjar när bilen rullar och
 * replikskiftena sprids ut över sträckan. Ren logik.
 */

import { lineDuration } from '../mission-engine.js';

/** Repliken där spelaren får veta vart bilen ska. Annars gäller sista repliken. */
const REVEAL = { m02_call: 'm02_call_03' };
/** Sekunder innan ett inledande samtal börjar. */
const LEAD_IN = { m02_call: 2, m03_call: 1.5 };
/** Repliker som inleder ett nytt skifte i samtalet. */
const BREAKS = new Set(['m01_drive1_04', 'm03_drive_05']);

/** Samtal skrivna för den nya kartans långa sträckor. På den gamla kartan tar samma körningar drygt tio sekunder. */
export const LONG_DRIVE_SCENES = ['m01_drive2', 'm03_tobank'];

const ROLLING = 3;
const SETTLE = 1.5;
/** Kortare paus när samtalet tar vid efter ett annat och bilen redan rullar. */
const FOLLOW = 0.4;
const MAX_WAIT = 8;
const MAX_GAP = 10;
/** Andel av körtiden som samtalet får ta, så att även en snabb förare hinner höra allt. */
const SHARE = 0.65;

const talkTime = (lines, channel) => lines.reduce((sum, l) => sum + lineDuration(l, channel), 0);

export function revealIndex(scene, lines) {
    const i = lines.findIndex((l) => l?.id === REVEAL[scene.id]);
    return i >= 0 ? i : lines.length - 1;
}

/** Paus före varje replikskifte, fördelad över den lediga körtiden. */
export function gapSeconds(driveTime, talk, gaps) {
    if (!gaps) return 0;
    return Math.max(0, Math.min(MAX_GAP, (driveTime * SHARE - talk) / gaps));
}

/** Nästa körmål i uppdraget, även medan ett samtal eller ett kortare steg pågår. */
export function upcomingDrive(engine) {
    const m = engine.mission;
    if (!m) return null;
    for (const o of m.objectives.slice(engine.state.step)) {
        if (o.type === 'drive_to') return o;
        if (o.type !== 'open_map' && o.type !== 'collect_rent') return null;
    }
    return null;
}

export class DrivePacer {
    /** driveTime(from, to) ger uppskattad körtid i sekunder. */
    constructor(driveTime) {
        this.driveTime = driveTime;
        Object.assign(this, { sceneId: null, held: false, wait: 0, gap: 0, rolling: false, passed: -1 });
    }

    revealIndex(scene, lines) { return revealIndex(scene, lines); }

    /** Sant medan en replik väntar på sin tur. */
    holds(engine) {
        const entry = engine.state.current;
        if (!entry) return false;
        if (this.sceneId !== entry.id) this.enter(engine, entry);
        return this.held;
    }

    isChatter(scene, engine) {
        const o = engine.objective;
        return scene.onArrival === 'drop' && scene.trigger?.event === 'objective_start' && o?.id === scene.trigger.objectiveId && o.type === 'drive_to';
    }

    enter(engine, entry) {
        const scene = engine.sceneOf(entry);
        Object.assign(this, { sceneId: entry.id, held: false, wait: 0, gap: 0, rolling: false, settle: SETTLE, passed: entry.index });
        if (engine.isBlocking(scene) || entry.index !== 0) return;
        if (this.isChatter(scene, engine)) {
            const lines = engine.script(entry).map((i) => i.line);
            const car = engine.world?.car || engine.company.car;
            const time = this.driveTime(car, engine.target);
            const gaps = lines.filter((l, i) => i > 0 && BREAKS.has(l?.id)).length;
            const settle = Math.abs(car?.speed || 0) > ROLLING ? FOLLOW : SETTLE;
            Object.assign(this, { gap: gapSeconds(time, talkTime(lines, scene.channel), gaps), held: true, wait: MAX_WAIT, rolling: true, settle });
        } else if (LEAD_IN[scene.id]) Object.assign(this, { held: true, wait: LEAD_IN[scene.id] });
    }

    /** Anropas varje bildruta. Returnerar true medan samtalet väntar. */
    hold(engine, dt) {
        const entry = engine.state.current;
        if (!entry) { this.sceneId = null; return (this.held = false); }
        this.holds(engine);
        const car = engine.world?.car || engine.company.car;
        if (entry.index !== this.passed) {
            this.passed = entry.index;
            const lines = this.gap > 0 ? engine.script(entry).map((i) => i.line) : [];
            if (BREAKS.has(lines[entry.index]?.id)) {
                // Har föraren kört fort kortas pausen.
                const left = gapSeconds(this.driveTime(car, engine.target), talkTime(lines.slice(entry.index), engine.sceneOf(entry).channel), 1);
                this.wait = Math.min(this.gap, left);
                this.held = this.wait > 0.5;
                this.rolling = false;
            }
        }
        if (!this.held) return false;
        this.wait -= dt;
        const moving = this.rolling && Math.abs(car?.speed || 0) > ROLLING && this.wait < MAX_WAIT - this.settle;
        if (this.wait <= 0 || moving || engine.blocking) this.held = false;
        return this.held;
    }

    release() { this.held = false; }
}
