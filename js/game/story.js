/**
 * Kopplar uppdragsmotorn till spelet: pausar under scener, visar mål,
 * dialog och telefon och leder spelaren till nästa mål.
 */

import { createEventBus } from './events.js';
import { connectMissions, loadMissions, worldFromGame } from './mission-bridge.js';
import { noticeMarkup, objectiveMarkup, objectiveModel, phoneMarkup, rewardNotice, routeGoal, sceneMarkup, subtitleMarkup, waitingForTalk } from './mission-hud.js';
import { hasArrived, startNavigation } from './navigation.js';

const SIZE_KEY = 'structon_large_text';
const shown = (id) => { const el = document.getElementById(id); return !!el && el.style.display !== 'none' && getComputedStyle(el).display !== 'none'; };

export class Story {
    constructor(game) {
        this.game = game;
        this.engine = null;
        this.wanted = false;
        this.dirty = false;
        this.routeKey = null;
        this.deferred = null;
        this.phoneOpen = false;
        this.notices = [];
        this.noticeLeft = 0;
        this.sigs = {};
        this.held = false;
        try { this.large = localStorage.getItem(SIZE_KEY) === '1'; } catch { this.large = false; }
        this.mount();
        loadMissions().then((data) => this.attach(data)).catch((err) => {
            console.warn(err);
            this.failed = true;
            game.showToast('Uppdragen kunde inte läsas. Du kan köra fritt.');
        });
    }

    mount() {
        const root = this.root = document.createElement('div');
        root.id = 'story';
        root.className = 'st-root';
        root.hidden = true;
        root.innerHTML = `
            <section class="st-goal" id="story-goal" aria-label="Uppdrag" hidden></section>
            <button type="button" class="st-phone-btn" data-story="phone" aria-expanded="false" hidden></button>
            <div class="st-notice" role="status" hidden></div>
            <div class="st-sub" id="story-sub" aria-live="polite" hidden></div>
            <aside class="st-phone" id="story-phone" aria-label="Telefon" hidden></aside>
            <div class="st-scene" id="story-scene" hidden></div>`;
        const q = (s) => root.querySelector(s);
        this.el = { goal: q('.st-goal'), phoneBtn: q('.st-phone-btn'), notice: q('.st-notice'), sub: q('.st-sub'), phone: q('.st-phone'), scene: q('.st-scene') };
        root.addEventListener('click', (e) => this.onClick(e));
        document.body.append(root);
        window.addEventListener('keydown', (e) => this.onKey(e), true);
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(); });
        window.addEventListener('pagehide', () => this.flush());
    }

    attach(data) {
        const events = createEventBus();
        events.on('story_changed', () => { this.dirty = true; });
        events.on('story_reward', (e) => this.notices.push(rewardNotice(e)));
        events.on('story_mission_start', (e) => {
            const n = [...this.engine.missions.keys()].indexOf(e.missionId) + 1;
            this.notices.push({ kicker: `Uppdrag ${n}`, title: e.title, missionId: e.missionId });
        });
        events.on('story_finished', () => this.notices.push({ kicker: 'Akt I', title: 'Akt I är klar', text: 'Kör fritt. Fortsättningen kommer senare.' }));
        this.link = connectMissions(data, this.game.company, this.game.events, { events, world: () => this.world(), awaitBriefing: true });
        this.engine = this.link.engine;
        if (this.wanted) this.begin();
    }

    world() {
        const g = this.game;
        const world = worldFromGame(g);
        // Avtal och val av användning visas medan spelet ännu står i körläget.
        if (world.driving && shown('market-modal')) return { ...world, driving: false, mapOpen: false, siteId: g.company.active?.plotId || null };
        if (g.gameState === 'market' && g.company.active && shown('market-modal') && !document.getElementById('market-drive-btn')) {
            return { ...world, siteId: g.company.active.plotId };
        }
        return world;
    }

    /** Anropas när spelaren sätter sig i bilen. */
    begin() {
        this.wanted = true;
        if (!this.engine) return;
        this.routeKey = null;
        this.engine.start(this.world());
        this.syncRoute();
        this.flush();
    }

    get active() {
        const g = this.game;
        return !!this.engine?.state.started && this.wanted && g.developmentMode && !shown('start-modal');
    }

    get inMenu() {
        return this.game.gameState === 'market' && (shown('level-modal') || !!document.getElementById('market-drive-btn'));
    }

    get scene() {
        const now = this.active && !this.inMenu ? this.engine.current : null;
        return now?.blocking ? now : null;
    }

    /** Sant när spelet ska stå still. */
    get holds() { return this.phoneOpen || !!this.scene; }

    /** Bilen väntar när en scen står på tur. */
    get holdsCar() { return this.holds || (this.active && this.engine.blocking); }

    flush() {
        if (!this.dirty) return;
        this.dirty = false;
        this.game.saveCompany();
    }

    /** Ankomstscenen spelas före tomtkortet. Returnerar true om öppningen väntar. */
    deferOpen(plotId, open) {
        if (!this.active) return false;
        const car = this.game.company.car;
        if (car) car.speed = 0;
        this.engine.update(0, this.world());
        if (!this.engine.blocking && !waitingForTalk(this.engine)) return false;
        this.skipToScene();
        this.deferred = { plotId, open };
        this.game.clearDriveKeys();
        this.render();
        return true;
    }

    skipToScene() {
        for (let i = 0; i < 20 && this.engine.current && !this.engine.current.blocking; i++) {
            // Samtal som manus vill ha spelade klart får vara kvar.
            if (this.engine.mustFinish(this.engine.sceneOf(this.engine.state.current))) break;
            this.engine.skip();
        }
    }

    tick(dt) {
        if (!this.active) {
            if (!this.root.hidden) this.hide();
            return;
        }
        this.root.hidden = false;
        if (!this.inMenu && !this.phoneOpen && !document.hidden) this.engine.update(dt, this.world());
        this.syncRoute();
        this.syncHold();
        if (this.deferred && !this.engine.blocking && !waitingForTalk(this.engine)) {
            const { plotId, open } = this.deferred;
            this.deferred = null;
            if (this.game.gameState === 'drive' && this.game.nearbyPlotId === plotId) open();
        }
        this.tickNotice(dt);
        this.flush();
        this.render();
    }

    hide() {
        this.root.hidden = true;
        this.phoneOpen = false;
        this.deferred = null;
        this.routeKey = null;
        this.held = false;
        document.body.classList.remove('st-on', 'st-routing', 'st-in-scene');
    }

    syncHold() {
        const held = this.holdsCar;
        if (held && !this.held) {
            this.game.clearDriveKeys();
            if (this.game.company.car) this.game.company.car.speed = 0;
        }
        this.held = held;
    }

    syncRoute(force = false) {
        const g = this.game;
        if (g.gameState !== 'drive') return;
        const route = routeGoal(this.engine);
        const key = route?.key || null;
        if (key === this.routeKey && !force) return;
        const previous = this.routeKey;
        this.routeKey = key;
        if (g.navigation?.story) g.navigation = null;
        else if (g.navigation && previous && !force) return; // Spelaren har valt en egen väg.
        if (!route || hasArrived(g.company.car, route.goal)) return;
        const nav = startNavigation(g.company.car, route.goal);
        if (nav) g.navigation = { ...nav, story: true };
    }

    tickNotice(dt) {
        if (this.scene || this.game.gameState !== 'drive' || this.game.plotCard.isOpen || shown('market-modal')) return;
        this.noticeLeft -= dt;
        if (this.noticeLeft > 0) return;
        let next = this.notices.shift();
        while (next?.missionId && next.missionId !== this.engine.state.missionId) next = this.notices.shift();
        this.el.notice.hidden = !next;
        if (next) {
            this.el.notice.innerHTML = noticeMarkup(next);
            this.noticeLeft = next.text ? 5 : 3.2;
        }
    }

    paint(name, html) {
        if (this.sigs[name] === html) return false;
        this.sigs[name] = html;
        this.el[name].innerHTML = html;
        this.el[name].hidden = !html;
        return true;
    }

    render() {
        const g = this.game;
        const now = this.inMenu ? null : this.engine.current;
        const scene = now?.blocking ? now : null;
        const driving = g.gameState === 'drive' && !shown('market-modal');
        const building = ['build', 'cladding', 'test'].includes(g.gameState) && !!g.currentLevel?.development;
        const overlay = g.plotCard.isOpen || shown('market-modal') || shown('report-modal') || shown('hammurabi-modal');

        this.root.classList.toggle('large', this.large);
        this.root.dataset.mode = overlay ? 'overlay' : driving ? 'drive' : 'build';
        this.root.classList.toggle('card-open', g.plotCard.isOpen);
        document.body.classList.add('st-on');
        document.body.classList.toggle('st-in-scene', !!scene);
        document.body.classList.toggle('st-routing', !!g.navigation?.story);

        const top = (document.querySelector('.top-hud')?.getBoundingClientRect().bottom || 70) + 10;
        let hud = driving ? document.getElementById('drive-hud')?.getBoundingClientRect().top : null;
        if (hud && window.innerWidth > 760) {
            // På bred skärm räcker det att gå fri från knapparna i mitten.
            const tops = ['drive-plot-btn', 'drive-map-btn'].filter(shown).map((id) => document.getElementById(id).getBoundingClientRect().top);
            hud = Math.min(window.innerHeight, ...tops);
        }
        const dock = !driving ? document.querySelector('.bottom-dock')?.getBoundingClientRect().top : null;
        const edge = hud || dock || window.innerHeight;
        this.css('--st-top', `${Math.round(top)}px`);
        this.css('--st-bottom', `${Math.round(Math.max(16, window.innerHeight - edge + 12))}px`);

        const nav = g.navigation?.story ? g.navigation : null;
        const model = (driving || building) && !scene && !g.plotCard.isOpen
            ? objectiveModel(this.engine, { driving, car: g.company.car, nav, testing: g.gameState !== 'build' }) : null;
        this.paint('goal', objectiveMarkup(model));
        if (g.navigation && !g.navigation.story && model) this.css('--st-goal-h', `${this.el.goal.offsetHeight + 8}px`);

        const unread = this.engine.state.inbox.filter((m) => !m.read).length;
        this.paint('phoneBtn', driving && !scene && !g.plotCard.isOpen
            ? `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/></svg>Telefon${unread ? `<b>${unread}</b>` : ''}` : '');
        this.el.phoneBtn.setAttribute('aria-expanded', String(this.phoneOpen));

        this.paint('sub', now && !scene && !this.phoneOpen ? subtitleMarkup(now) : '');
        this.el.sub.dataset.channel = now?.channel || '';

        if (this.phoneOpen && (!driving || scene)) this.phoneOpen = false;
        this.paint('phone', this.phoneOpen ? phoneMarkup(this.engine, { large: this.large }) : '');

        const wasOpen = !this.el.scene.hidden;
        if (scene && !wasOpen) this.returnFocus = document.activeElement;
        if (this.paint('scene', scene ? sceneMarkup(scene) : '')) {
            if (scene) (this.el.scene.querySelector('.st-option') || this.el.scene.querySelector('.st-box')).focus({ preventScroll: true });
            else if (wasOpen && this.returnFocus?.isConnected && this.returnFocus !== document.body) this.returnFocus.focus?.({ preventScroll: true });
        }
    }

    css(name, value) {
        if (this.sigs[name] === value) return;
        this.sigs[name] = value;
        document.documentElement.style.setProperty(name, value);
    }

    togglePhone(open = !this.phoneOpen) {
        this.phoneOpen = open && this.game.gameState === 'drive' && !this.scene;
        if (this.phoneOpen) {
            for (const m of this.engine.state.inbox) if (!m.read) { m.read = true; this.dirty = true; }
        }
        this.syncHold();
        this.render();
        if (this.phoneOpen) this.el.phone.querySelector('.st-x')?.focus({ preventScroll: true });
    }

    act(action, id) {
        if (action === 'next') this.engine.advance();
        else if (action === 'skip') this.engine.skip();
        else if (action === 'choose') this.engine.choose(id);
        else if (action === 'phone') this.togglePhone();
        else if (action === 'route') this.syncRoute(true);
        else if (action === 'size') {
            this.large = !this.large;
            try { localStorage.setItem(SIZE_KEY, this.large ? '1' : '0'); } catch { /* sparas inte */ }
        }
        this.syncRoute();
        this.syncHold();
        this.flush();
        this.render();
    }

    onClick(e) {
        const btn = e.target.closest('[data-story]');
        if (btn) {
            if (e.detail > 0) btn.blur();
            this.act(btn.dataset.story, btn.dataset.id);
        } else if (this.scene && !this.scene.choice && e.target.closest('.st-scene')) {
            this.act('next');
        }
    }

    onKey(e) {
        if (!this.active || e.ctrlKey || e.metaKey || e.altKey) return;
        const key = e.key;
        const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
        const scene = this.scene;
        if (scene) {
            if (key === 'Tab') { e.stopImmediatePropagation(); return; }
            const focused = document.activeElement?.closest?.('#story-scene [data-story]');
            take();
            if (e.repeat) return;
            if (scene.choice) {
                const option = scene.choice.options[Number(key) - 1];
                if (option) this.act('choose', option.id);
                else if ((key === 'Enter' || key === ' ') && focused) this.act('choose', focused.dataset.id);
            } else if (key === 'Enter' || key === ' ' || key === 'n' || key === 'N') {
                this.act(focused?.dataset.story === 'skip' ? 'skip' : 'next');
            }
            return;
        }
        if (this.phoneOpen) {
            if (key === 'Escape' || key === 'Tab' || key === 't' || key === 'T') { take(); this.togglePhone(false); }
            else e.stopImmediatePropagation();
            return;
        }
        const g = this.game;
        if (['TEXTAREA', 'INPUT'].includes(e.target?.tagName)) return;
        if (g.plotCard.isOpen || e.target?.tagName === 'SELECT' && key === 'Tab') return;
        if ((key === 'n' || key === 'N') && this.engine.current && !this.inMenu) { take(); this.act('next'); return; }
        if (key === 'Enter' && (this.holdsCar || waitingForTalk(this.engine)) && g.gameState === 'drive' && !e.target?.closest?.('#story-goal button')) { take(); if (!e.repeat) this.act('next'); return; }
        if ((key === 'Tab' || key === 't' || key === 'T') && g.gameState === 'drive' && !shown('market-modal') && !e.shiftKey) {
            take();
            this.togglePhone(true);
        }
    }
}
