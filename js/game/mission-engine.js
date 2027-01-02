/**
 * Uppdragsmotor. Läser manusets JSON (data/missions.json), bockar av mål,
 * köar scener, sparar flaggor och betalar belöningar.
 * Tillståndet ligger i company.story och följer med sparfilen.
 * Motorn känner inte till DOM: gränssnittet läser `current` och `objective`.
 */

import { LANDMARKS, PLOT_REACH, plotSite } from './city.js';
import { payCreditStep, paySafetyNet } from './credit.js';
import { hasAgreement, needsAgreement, plotById, portfolioRentPerSecond } from './development.js';
import { createEventBus } from './events.js';

export const OBJECTIVE_TYPES = ['drive_to', 'open_map', 'buy_plot', 'sign_agreement', 'choose_use', 'erect_frame', 'submit_oath', 'complete_project', 'collect_rent'];
export const CHANNELS = ['scene', 'phone', 'car', 'bark', 'sms'];
/** Under 15 km/h räknas bilen som inbromsad. */
export const STOP_SPEED = 15 / 3.6;
const BUILD_TYPES = new Set(['buy_plot', 'sign_agreement', 'choose_use', 'erect_frame', 'submit_oath', 'complete_project']);
const HERO = 'liv';
// Repliker om provet och rapporten hör hemma där och följer inte med ut.
const TEST_EVENTS = new Set(['load_test_started', 'project_succeeded', 'project_failed', 'tillbud']);

const list = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Slår upp en plats via plotId eller landmarkId, annars reservvärdena. */
export function resolveLocation(location, id = null) {
    if (!location) return null;
    const site = location.plotId ? plotSite(location.plotId) : null;
    const mark = location.landmarkId ? LANDMARKS.find((l) => l.id === location.landmarkId) : null;
    const at = site || mark || location;
    if (!Number.isFinite(at.x) || !Number.isFinite(at.z)) return null;
    const radius = site ? PLOT_REACH : (location.radius || mark?.reach || 12);
    return { id, name: location.name || mark?.name || id, plotId: location.plotId || null, landmarkId: location.landmarkId || null, x: at.x, z: at.z, radius };
}

export function lineDuration(line, channel) {
    const base = Math.min(8, Math.max(2.2, 1.2 + String(line?.text || '').length * 0.06));
    return channel === 'sms' ? Math.max(6, base) : base;
}

export function triggerMatches(trigger, type, payload = {}) {
    if (!trigger || trigger.event !== type) return false;
    return Object.entries(trigger).every(([key, want]) => {
        if (key === 'event') return true;
        const got = payload[key];
        return Array.isArray(want) ? want.includes(got) : got === want;
    });
}

export function createStoryState() {
    return {
        version: 1, started: false, finished: false, missionId: null, step: 0, entered: false,
        completed: [], unlocked: [], flags: {}, seen: [], queue: [], current: null,
        inbox: [], rentBase: 0, oaths: [], mood: null
    };
}

/** Kontrollerar att en manusfil går att köra. Returnerar en lista med fel. */
export function validateMissions(data) {
    const errors = [];
    const ids = new Set();
    const events = new Set([...Object.keys(obj(data.events)), 'tillbud']);
    const checkScene = (scene, mission) => {
        if (ids.has(scene.id)) errors.push(`Dubbelt scen-id ${scene.id}`);
        ids.add(scene.id);
        if (scene.channel && !CHANNELS.includes(scene.channel)) errors.push(`${scene.id}: okänd kanal ${scene.channel}`);
        if (!events.has(scene.trigger?.event)) errors.push(`${scene.id}: okänd händelse ${scene.trigger?.event}`);
        if (scene.trigger?.objectiveId && !mission?.objectives.some((o) => o.id === scene.trigger.objectiveId)) errors.push(`${scene.id}: okänt mål`);
        const lines = [...list(scene.lines), ...list(scene.afterChoice), ...list(scene.choice?.options).flatMap((o) => list(o.lines))];
        for (const line of lines) if (!data.characters?.[line.speaker]) errors.push(`${line.id}: okänd talare ${line.speaker}`);
        for (const o of list(scene.choice?.options)) if (!list(data.flags?.[scene.choice.flag]).includes(o.id)) errors.push(`${scene.id}: okänd flagga ${o.id}`);
    };
    for (const mission of list(data.missions)) {
        for (const o of list(mission.objectives)) {
            if (!OBJECTIVE_TYPES.includes(o.type)) errors.push(`${mission.id}/${o.id}: okänd måltyp ${o.type}`);
            if (o.type === 'drive_to' && !resolveLocation(data.locations?.[o.locationId])) errors.push(`${mission.id}/${o.id}: okänd plats`);
            if (BUILD_TYPES.has(o.type) && !plotById(o.plotId)) errors.push(`${mission.id}/${o.id}: okänd tomt`);
        }
        list(mission.scenes).forEach((s) => checkScene(s, mission));
    }
    [...list(data.sharedReactions), ...list(data.optionalEvents)].forEach((s) => checkScene(s, null));
    return errors;
}

export class MissionEngine {
    /**
     * @param data manusets JSON
     * @param company företaget; tillståndet sparas i company.story
     * @param options.events buss för motorns egna händelser (story_*)
     * @param options.locate uppslag av platser, för andra kartor
     * @param options.skipScenes scener som inte spelas på den här kartan
     */
    constructor(data, company, { events = createEventBus(), locate = resolveLocation, optionalEvents = true, awaitBriefing = false, pacing = null, skipScenes = [] } = {}) {
        this.pacing = pacing;
        this.skipScenes = new Set(skipScenes);
        this.awaitBriefing = awaitBriefing;
        this.data = data;
        this.company = company;
        this.events = events;
        this.locate = locate;
        this.missions = new Map(list(data.missions).map((m) => [m.id, m]));
        this.shared = list(data.sharedReactions);
        this.optional = optionalEvents ? list(data.optionalEvents) : [];
        this.scenes = new Map();
        for (const m of this.missions.values()) for (const s of list(m.scenes)) this.scenes.set(s.id, { scene: s, missionId: m.id });
        for (const s of [...this.shared, ...list(data.optionalEvents)]) this.scenes.set(s.id, { scene: s, missionId: null });
        this.world = {};
        this.timer = 0;
        this.busy = false;
        this.state = company.story = this.restore(company.story);
    }

    restore(saved) {
        const fresh = createStoryState();
        if (!saved || typeof saved !== 'object') return fresh;
        const s = { ...fresh, ...saved };
        for (const key of ['completed', 'unlocked', 'seen', 'queue', 'inbox', 'oaths']) s[key] = list(s[key]);
        s.flags = obj(s.flags);
        const known = (q) => this.scenes.has(q?.id) && !this.skipScenes.has(q.id);
        s.queue = s.queue.filter(known);
        if (!known(s.current)) s.current = null;
        if (s.missionId && !this.missions.has(s.missionId)) Object.assign(s, { missionId: null, step: 0, entered: false });
        if (!Number.isInteger(s.step) || s.step < 0) s.step = 0;
        if (s.finished && this.nextMission()) s.finished = false; // Nya uppdrag har tillkommit.
        return s;
    }

    // ---- Läsning ----

    get mission() { return this.missions.get(this.state.missionId) || null; }

    get objective() {
        const m = this.mission;
        return m && this.state.entered ? (m.objectives[this.state.step] || null) : null;
    }

    location(id) { return this.locate(this.data.locations?.[id], id); }

    /** Platsen som det aktuella målet gäller. */
    get target() {
        const o = this.objective;
        if (!o) return null;
        if (o.locationId) return this.location(o.locationId);
        if (!o.plotId) return null;
        const key = Object.keys(obj(this.data.locations)).find((k) => this.data.locations[k].plotId === o.plotId);
        return key ? this.location(key) : this.locate({ plotId: o.plotId, name: plotById(o.plotId)?.name }, o.plotId);
    }

    get progress() {
        const o = this.objective;
        if (o?.type !== 'collect_rent') return null;
        return { value: Math.max(0, Math.min(o.amount, this.totalRent() - this.state.rentBase)), goal: o.amount };
    }

    character(id) { return this.data.characters?.[id] || { name: id, shortName: id, role: '' }; }

    sceneOf(entry) { return entry ? this.scenes.get(entry.id)?.scene || null : null; }

    isBlocking(scene) { return !!scene && (scene.blocking ?? scene.channel === 'scene') === true; }

    /** En pausande scen pågår eller väntar. */
    get blocking() {
        return [this.state.current, ...this.state.queue].some((e) => this.isBlocking(this.sceneOf(e)));
    }

    visible(lines) { return list(lines).filter((l) => !l.if || this.state.flags[l.if.flag] === l.if.equals); }

    /** Raderna i spelordning. Valet ligger som en egen post tills det är gjort. */
    script(entry) {
        const scene = this.sceneOf(entry);
        const out = this.visible(scene.lines).map((line) => ({ line }));
        if (scene.choice) {
            const option = list(scene.choice.options).find((o) => o.id === entry.choice);
            if (!option) return [...out, { choice: scene.choice }];
            out.push(...this.visible(option.lines).map((line) => ({ line })));
        }
        return [...out, ...this.visible(scene.afterChoice).map((line) => ({ line }))];
    }

    /** Det som visas just nu. */
    get current() {
        const entry = this.state.current;
        const scene = this.sceneOf(entry);
        if (!scene) return null;
        const script = this.script(entry);
        const item = script[entry.index] || {};
        const channel = scene.channel || 'bark';
        const other = [...list(scene.lines)].find((l) => l.speaker !== HERO)?.speaker;
        return {
            id: scene.id, title: scene.title || '', channel, blocking: this.isBlocking(scene),
            index: entry.index, mood: scene.mood || null, shot: item.line?.shot || scene.shot || null,
            caller: other ? this.character(other) : null,
            line: item.line || null, speaker: item.line ? this.character(item.line.speaker) : null,
            choice: item.choice || null,
            duration: item.line ? lineDuration(item.line, channel) : 0
        };
    }

    // ---- Styrning ----

    start(world) {
        if (world) this.world = world;
        if (!this.state.started) {
            this.state.started = true;
            this.changed();
        }
        this.settle();
    }

    /** `world`: { car, driving, mapOpen, siteId (tomten spelaren arbetar på), frame: { plotId, ok, piles } } */
    update(dt, world) {
        if (world) this.world = world;
        if (!this.state.started) return;
        const now = this.current;
        const held = !!this.pacing?.hold(this, dt);
        if (now && !now.blocking && now.line && !held) {
            this.timer += dt;
            if (this.timer >= now.duration) this.advance();
        }
        this.settle();
    }

    advance() {
        const entry = this.state.current;
        if (!entry) return false;
        const script = this.script(entry);
        if (script[entry.index]?.choice) return false;
        if (this.pacing?.holds(this)) { this.pacing.release(); return true; }
        this.timer = 0;
        entry.index += 1;
        if (entry.index >= script.length) this.endScene();
        this.changed();
        this.settle();
        return true;
    }

    /** Hoppar fram till nästa val eller till scenens slut. */
    skip() {
        const entry = this.state.current;
        if (!entry) return false;
        this.pacing?.release();
        const script = this.script(entry);
        const stop = script.findIndex((item, i) => i >= entry.index && item.choice);
        this.timer = 0;
        if (stop >= 0) entry.index = stop;
        else this.endScene();
        this.changed();
        this.settle();
        return true;
    }

    choose(optionId) {
        const entry = this.state.current;
        const choice = this.current?.choice;
        const option = list(choice?.options).find((o) => o.id === optionId);
        if (!option) return false;
        this.state.flags[choice.flag] = option.id;
        entry.choice = option.id;
        this.timer = 0;
        this.events.emit('story_choice', { flag: choice.flag, value: option.id, sceneId: entry.id });
        if (entry.index >= this.script(entry).length) this.endScene();
        this.changed();
        this.settle();
        return true;
    }

    /** Tar emot en spelhändelse. */
    handle(type, payload = {}) {
        if (!this.state.started) return;
        const m = this.mission;
        switch (type) {
            case 'map_opened':
                this.world = { ...this.world, mapOpen: true };
                break;
            case 'plot_bought': {
                const expected = m && (m.plotId === payload.plotId
                    || m.objectives.some((o) => o.plotId === payload.plotId || this.data.locations?.[o.locationId]?.plotId === payload.plotId));
                if (m && !expected) this.fire('other_plot_bought', payload);
                break;
            }
            case 'oath_submitted':
                if (!this.state.oaths.includes(payload.plotId)) this.state.oaths.push(payload.plotId);
                this.changed();
                break;
            case 'project_settled': {
                const { result, plotId, useId } = payload;
                const base = { plotId, useId };
                if (result.ok) {
                    this.fire('project_succeeded', { ...base, late: result.lateDays > 0, quality: result.quality });
                } else {
                    this.fire('project_failed', { ...base, reason: result.failure });
                }
                if (result.incident) this.fire('tillbud', base);
                break;
            }
            case 'report_closed': {
                const { plotId, useId, ok, action } = payload;
                this.dropWhere((scene) => TEST_EVENTS.has(scene.trigger?.event));
                if (action === 'retry') this.fire('project_retry', { plotId, useId });
                else {
                    this.fire('project_report_closed', { plotId, useId, ok: !!ok });
                    if (!ok) this.fire('project_abandoned', { plotId, useId });
                }
                break;
            }
            default:
                this.fire(type, payload);
        }
        this.settle();
    }

    // ---- Scener ----

    changed() { this.events.emit('story_changed', {}); }

    canPlay(scene, missionId) {
        if (this.skipScenes.has(scene.id)) return false;
        const once = missionId ? scene.once !== false : !!scene.once;
        if (once && this.state.seen.includes(scene.id)) return false;
        return ![this.state.current, ...this.state.queue].some((e) => e?.id === scene.id);
    }

    enqueue(scene, missionId, front = false) {
        if (!this.canPlay(scene, missionId)) return false;
        if (!this.state.seen.includes(scene.id)) this.state.seen.push(scene.id);
        const entry = { id: scene.id, missionId };
        if (front) this.state.queue.splice(this.chainAt++, 0, entry);
        else this.state.queue.push(entry);
        this.changed();
        return true;
    }

    fire(type, payload = {}, mission = this.mission, front = false) {
        let specific = false;
        for (const scene of list(mission?.scenes)) {
            if (triggerMatches(scene.trigger, type, payload) && this.enqueue(scene, mission.id, front)) specific = true;
        }
        if (!specific) for (const scene of this.shared) if (triggerMatches(scene.trigger, type, payload)) this.enqueue(scene, null, front);
        for (const scene of this.optional) if (triggerMatches(scene.trigger, type, payload)) this.enqueue(scene, null, front);
    }

    hasFollower(entry) {
        const m = this.missions.get(entry.missionId);
        return list(m?.scenes).some((s) => triggerMatches(s.trigger, 'scene_end', { sceneId: entry.id }));
    }

    endScene() {
        const entry = this.state.current;
        if (!entry) return;
        this.state.current = null;
        this.timer = 0;
        this.chainAt = 0;
        const m = this.missions.get(entry.missionId) || null;
        this.fire('scene_end', { sceneId: entry.id }, m, true);
        this.events.emit('story_scene_end', { sceneId: entry.id, missionId: entry.missionId });
        this.changed();
    }

    pump() {
        while (!this.state.current && this.state.queue.length) {
            const entry = { ...this.state.queue.shift(), index: 0, choice: null };
            const scene = this.sceneOf(entry);
            this.state.current = entry;
            this.timer = 0;
            if (scene.mood) this.setMood(scene.mood);
            if (scene.channel === 'sms') {
                for (const line of this.visible(scene.lines)) {
                    if (!this.state.inbox.some((msg) => msg.id === line.id)) this.state.inbox.push({ id: line.id, from: line.speaker, text: line.text, read: false });
                }
            }
            this.events.emit('story_scene_start', { sceneId: scene.id, channel: scene.channel || 'bark', shot: scene.shot || null });
            this.changed();
            if (!this.script(entry).length) this.endScene();
        }
    }

    setMood(mood) {
        if (!mood || this.state.mood === mood) return;
        this.state.mood = mood;
        this.events.emit('story_mood', { mood });
    }

    onArrival() { this.dropWhere((scene) => scene.onArrival === 'drop'); }

    dropWhere(test) {
        const drop = (e) => { const scene = this.sceneOf(e); return !!scene && !this.isBlocking(scene) && test(scene); };
        const dropped = this.state.queue.filter(drop);
        this.state.queue = this.state.queue.filter((e) => !drop(e));
        if (drop(this.state.current)) this.endScene();
        for (const e of dropped) {
            this.chainAt = 0;
            this.fire('scene_end', { sceneId: e.id }, this.missions.get(e.missionId) || null, true);
        }
    }

    // ---- Mål och uppdrag ----

    isDone(plotId) { return list(this.company.completed).some((c) => c.plotId === plotId); }

    totalRent() { return list(this.company.completed).reduce((sum, c) => sum + (Number(c.collectedRent) || 0), 0); }

    project(plotId) {
        const c = this.company;
        return c.active?.plotId === plotId ? c.active : (c.projects?.[plotId] || null);
    }

    satisfied(o) {
        const c = this.company;
        const w = this.world || {};
        if (BUILD_TYPES.has(o.type) && this.isDone(o.plotId)) return true;
        switch (o.type) {
            case 'drive_to': {
                const at = this.location(o.locationId);
                if (!at) return true;
                if (at.plotId && (w.siteId === at.plotId || (at.plotId === this.mission?.plotId && this.isDone(at.plotId)))) return true;
                const car = w.car || c.car;
                if (!car || w.driving === false) return false;
                if (Math.hypot(car.x - at.x, car.z - at.z) > at.radius) return false;
                return !o.requireStop || Math.abs(car.speed || 0) <= STOP_SPEED;
            }
            case 'open_map': return !!w.mapOpen;
            case 'buy_plot': return list(c.ownedPlotIds).includes(o.plotId);
            case 'sign_agreement': return hasAgreement(c, o.plotId) || !needsAgreement(plotById(o.plotId));
            case 'choose_use': {
                const useId = this.project(o.plotId)?.useId;
                return !!useId && (!o.useIds?.length || o.useIds.includes(useId));
            }
            case 'erect_frame':
                return w.frame?.plotId === o.plotId && !!w.frame.ok && (!o.requiresPiles || !!w.frame.piles);
            case 'submit_oath': return this.state.oaths.includes(o.plotId);
            case 'complete_project': return false;
            case 'collect_rent':
                return portfolioRentPerSecond(c) <= 0 || this.totalRent() - this.state.rentBase >= (o.amount || 0);
            default: return true;
        }
    }

    nextMission() {
        const done = this.state.completed;
        return [...this.missions.values()].find((m) => !done.includes(m.id) && list(m.requires).every((r) => done.includes(r))) || null;
    }

    /** Driver förloppet framåt tills något väntar på spelaren. */
    settle() {
        if (this.busy || !this.state.started) return;
        this.busy = true;
        try {
            for (let guard = 0; guard < 200; guard++) {
                this.pump();
                if (!this.step()) break;
            }
            this.pump();
        } finally {
            this.busy = false;
        }
    }

    step() {
        const s = this.state;
        const m = this.mission;
        if (!m) {
            if (s.finished) return false;
            const next = this.nextMission();
            if (!next) {
                s.finished = true;
                this.events.emit('story_finished', {});
                this.changed();
                return false;
            }
            this.begin(next);
            return true;
        }
        if (this.blocking) return false;
        if (s.step >= m.objectives.length) {
            if (m.plotId && this.company.pendingSettlement?.plotId === m.plotId) return false;
            if ([s.current, ...s.queue].some((e) => e && e.missionId === m.id && this.hasFollower(e))) return false;
            this.finish(m);
            return true;
        }
        const o = m.objectives[s.step];
        if (!s.entered) {
            if (this.awaitBriefing && o.type === 'drive_to' && this.briefing(o)) return false;
            s.entered = true;
            if (o.type === 'collect_rent') s.rentBase = this.totalRent();
            this.fire('objective_start', { objectiveId: o.id, plotId: o.plotId });
            this.events.emit('story_objective', { missionId: m.id, objectiveId: o.id });
            this.changed();
            return true;
        }
        if (!this.satisfied(o)) return false;
        if (o.type === 'drive_to') this.onArrival();
        const useId = o.plotId ? (list(this.company.completed).find((c) => c.plotId === o.plotId)?.useId || this.project(o.plotId)?.useId) : undefined;
        s.step += 1;
        s.entered = false;
        this.fire('objective_complete', { objectiveId: o.id, plotId: o.plotId, useId });
        this.changed();
        return true;
    }

    /** Samtal som ska spelas klart före nästa scen. */
    mustFinish(scene) {
        if (!scene || this.isBlocking(scene)) return false;
        return scene.onArrival === 'finish' || (!scene.onArrival && scene.trigger?.event === 'mission_start' && ['phone', 'car'].includes(scene.channel));
    }

    /** Samtalet där spelaren får veta vart bilen ska. Målet visas på sista raden. */
    briefing(o = this.mission?.objectives[this.state.step]) {
        const s = this.state;
        const entry = [s.current, ...s.queue].find((e) => e && e.missionId === s.missionId && this.mustFinish(this.sceneOf(e)));
        if (!entry || !o) return null;
        const scene = this.sceneOf(entry);
        const lines = this.script(entry).map((item) => item.line);
        const reveal = this.pacing ? this.pacing.revealIndex(scene, lines) : lines.length - 1;
        if (entry === s.current && entry.index >= reveal && !this.pacing?.holds(this)) {
            const at = this.location(o.locationId);
            const car = this.world?.car || this.company.car;
            if (!at || !car || Math.hypot(car.x - at.x, car.z - at.z) > at.radius) return null;
        }
        return scene;
    }

    begin(m) {
        const s = this.state;
        Object.assign(s, { missionId: m.id, step: 0, entered: false, oaths: [] });
        if (!s.unlocked.includes(m.id)) s.unlocked.push(m.id);
        this.setMood(m.mood);
        this.events.emit('story_mission_start', { missionId: m.id, title: m.title });
        this.changed();
        if (m.plotId && this.isDone(m.plotId)) {
            if (this.company.pendingSettlement?.plotId === m.plotId) {
                // Rapporten ligger kvar: låt slutscenen spelas när den stängs.
                s.step = m.objectives.length;
                return;
            }
            s.step = m.objectives.length;
            this.fire('mission_plot_already_completed', { plotId: m.plotId });
            return;
        }
        if (m.plotId) {
            const net = paySafetyNet(this.company, m.id, m.plotId);
            if (net.paid) this.events.emit('story_reward', { missionId: m.id, kind: 'safety_net', amount: net.amount, label: 'Tillskott från Fjärdbanken' });
        }
        this.fire('mission_start', { missionId: m.id });
    }

    finish(m) {
        const s = this.state;
        const reward = obj(m.reward);
        let amount = 0;
        if (reward.creditStep) {
            const paid = payCreditStep(this.company, m.id, { topUpTo: reward.topUpTo });
            if (paid.paid) amount += paid.amount;
        } else if (reward.topUpTo > this.company.cash) {
            amount = reward.topUpTo - this.company.cash;
            this.company.cash += amount;
        }
        if (reward.cash > 0) {
            this.company.cash += reward.cash;
            amount += reward.cash;
        }
        for (const id of list(reward.unlocks)) if (!s.unlocked.includes(id)) s.unlocked.push(id);
        s.completed.push(m.id);
        Object.assign(s, { missionId: null, step: 0, entered: false });
        if (amount > 0) this.events.emit('story_reward', { missionId: m.id, kind: reward.creditStep ? 'credit' : 'cash', amount, label: reward.label || 'Belöning' });
        this.events.emit('story_mission_complete', { missionId: m.id, title: m.title, amount });
        this.changed();
    }
}
