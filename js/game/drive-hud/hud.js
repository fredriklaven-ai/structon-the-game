/**
 * Kör-HUD: mål och nästa sväng, kassa, minikarta, fart, kontextrad och pausmeny.
 * Den gamla körpanelen ligger kvar dold, så att spelets övriga kod fungerar som förut.
 */

import { routeGoal, subtitleMarkup } from '../mission-hud.js';
import { NEW_CITY } from '../new-city/adapter.js';
import { driveEnv } from '../new-city/vehicle.js';
import { Minimap } from './minimap.js';
import { callMarkup, contextMarkup, contextModel, goalPoint, guideMarkup, guideModel, icon, kmh, streetName, subtitleAt, subtitlePages, walletMarkup } from './model.js';
import { talkHeld } from './story-link.js';

const STORE = 'structon_drive_hud';
const DRIVE_KEYS = { forward: 'w', back: 's', left: 'a', right: 'd' };
const KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const shown = (id) => { const el = document.getElementById(id); return !!el && el.style.display !== 'none'; };
const narrow = () => window.innerWidth <= 760;

function readSettings() {
    try { return { arrows: false, pad: 'auto', ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return { arrows: false, pad: 'auto' }; }
}

export class DriveHud {
    constructor(game) {
        this.game = game;
        this.sigs = {};
        this.settings = readSettings();
        this.touch = !!window.matchMedia?.('(pointer: coarse)').matches;
        this.menu = null;
        this.street = '';
        this.context = null;
        this.mount();
        if (game.routeView) game.routeView.all = !!this.settings.arrows;
        if (game.story) game.story.hud = this;
    }

    mount() {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = new URL('./drive-hud.css', import.meta.url).href;
        document.head.append(css);

        const root = this.root = document.createElement('div');
        root.id = 'dh';
        root.className = 'dh';
        root.hidden = true;
        const pad = (key, name, label) => `<button type="button" data-pad="${key}" aria-label="${label}">${icon(name)}</button>`;
        root.innerHTML = `
            <div class="dh-left">
                <section class="dh-guide" id="dh-guide" aria-label="Mål" hidden></section>
                <div class="dh-nav">
                    <button type="button" class="dh-map" id="dh-map" data-hud="map" aria-label="Öppna tomtkartan (M)" title="Öppna tomtkartan (M)"><canvas aria-hidden="true"></canvas></button>
                    <div class="dh-side">
                        <div class="dh-callbox" id="dh-call" aria-live="polite" hidden></div>
                        <p class="dh-street" id="dh-street"></p>
                    </div>
                </div>
            </div>
            <div class="dh-right">
                <div class="dh-wallet" id="dh-wallet" aria-label="Kassa"></div>
                <div class="dh-tools">
                    <button type="button" data-hud="map" id="dh-map-btn" aria-label="Karta (M)" title="Karta (M)">${icon('map')}<span>Karta</span></button>
                    <button type="button" data-hud="phone" id="dh-phone-btn" aria-label="Telefon (Tab)" title="Telefon (Tab)">${icon('phone')}<span>Telefon</span><b hidden></b></button>
                    <button type="button" data-hud="menu" id="dh-menu-btn" aria-label="Meny (Esc)" title="Meny (Esc)">${icon('menu')}<span>Meny</span></button>
                </div>
            </div>
            <div class="dh-action" id="dh-action"></div>
            <p class="dh-speed" id="dh-speed"><strong>0</strong> km/h</p>
            <div class="dh-pad steer" aria-label="Styrning">${pad('left', 'left', 'Vänster')}${pad('right', 'right', 'Höger')}</div>
            <div class="dh-pad gas" aria-label="Gas och broms">${pad('back', 'down', 'Bromsa och backa')}${pad('forward', 'up', 'Gasa')}</div>
            <div class="dh-menu" id="dh-menu" hidden><div class="dh-menu-box" role="dialog" aria-modal="true" aria-label="Pausmeny"><div class="dh-menu-body"></div><div class="dh-gfx" hidden></div><div class="dh-menu-foot"></div></div></div>`;
        const q = (s) => root.querySelector(s);
        this.el = {
            guide: q('.dh-guide'), call: q('.dh-callbox'), street: q('.dh-street'), wallet: q('.dh-wallet'), action: q('.dh-action'),
            speed: q('.dh-speed strong'), phone: q('#dh-phone-btn'), badge: q('#dh-phone-btn b'), map: q('.dh-map'),
            menu: q('.dh-menu'), body: q('.dh-menu-body'), gfx: q('.dh-gfx'), foot: q('.dh-menu-foot'), left: q('.dh-left'), right: q('.dh-right')
        };
        this.minimap = new Minimap(q('canvas'));
        root.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-hud]');
            if (!btn) { if (e.target === this.el.menu) this.closeMenu(); return; }
            if (e.detail > 0 && !this.menu) btn.blur();
            this.act(btn.dataset.hud);
        });
        root.querySelectorAll('[data-pad]').forEach((btn) => {
            const set = (down) => { btn.classList.toggle('on', down); this.game.ui.setDriveKey(DRIVE_KEYS[btn.dataset.pad], down); };
            btn.addEventListener('pointerdown', (e) => { e.preventDefault(); btn.setPointerCapture?.(e.pointerId); set(true); });
            for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(type, () => set(false));
            btn.addEventListener('contextmenu', (e) => e.preventDefault());
        });
        window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.touch = true; }, true);
        window.addEventListener('keydown', (e) => this.onKey(e), true);
        document.body.append(root);
        document.body.classList.add('dh-ready');
    }

    get story() { return this.game.story?.active ? this.game.story : null; }

    /** Sant när bilen körs och ingen annan ruta ligger över. */
    get visible() {
        const g = this.game;
        return g.gameState === 'drive' && !shown('market-modal') && !shown('start-modal') && !g.plotCard.isOpen && !this.story?.scene;
    }

    get padShown() { return this.settings.pad === 'on' || (this.settings.pad === 'auto' && this.touch); }

    paint(name, html) {
        if (this.sigs[name] === html) return;
        this.sigs[name] = html;
        this.el[name].innerHTML = html;
        this.el[name].hidden = !html;
    }

    text(name, value) {
        if (this.sigs[name] === value) return;
        this.sigs[name] = value;
        this.el[name].textContent = value;
    }

    css(name, value) {
        if (this.sigs[name] === value) return;
        this.sigs[name] = value;
        document.documentElement.style.setProperty(name, value);
    }

    /** Undertexten under körning. Samtal och sms visas vid minikartan. */
    subtitle(now, engine, large) {
        if (!now?.line || now.channel === 'sms') return '';
        const width = narrow() ? window.innerWidth - 52 : Math.min(640, window.innerWidth - 560) - 28;
        const size = (narrow() ? 16 : 18) * (large ? 1.25 : 1);
        const perLine = Math.max(16, Math.floor(width / (size * 0.5)));
        const limit = Math.max(24, perLine * 2 - 4 - (now.speaker.shortName || '').length);
        const text = subtitleAt(subtitlePages(now.line.text, limit), engine.timer / (now.duration || 1));
        return subtitleMarkup({ ...now, caller: null, line: { ...now.line, text } });
    }

    tick(dt) {
        const g = this.game;
        const driving = g.gameState === 'drive';
        document.body.classList.toggle('dh-on', driving);
        const visible = this.visible;
        if (this.menu && !visible) this.closeMenu();
        this.root.hidden = !visible;
        if (!visible) return;

        const story = this.story, engine = story?.engine || null, company = g.company, car = company.car;
        const held = !!engine && talkHeld(engine);
        const now = engine && !held ? engine.current : null;
        const pad = this.padShown;
        this.root.classList.toggle('with-pad', pad);
        this.root.classList.toggle('large', !!story?.large);
        document.body.classList.toggle('dh-pad-on', pad);

        this.paint('guide', guideMarkup(guideModel({ company, nav: g.navigation, engine, held, touch: pad })));
        this.paint('wallet', walletMarkup(company));
        this.paint('call', callMarkup(now));
        this.context = contextModel(company, engine);
        this.paint('action', contextMarkup(this.context));
        this.el.action.hidden = false;
        this.text('speed', String(kmh(car)));
        this.street = streetName(car, this.street);
        this.text('street', this.street);
        this.el.map.classList.toggle('wanted', engine?.objective?.type === 'open_map');

        this.el.phone.hidden = !engine;
        const unread = engine ? engine.state.inbox.filter((m) => !m.read).length : 0;
        this.el.badge.hidden = !unread;
        if (this.sigs.unread !== unread) { this.sigs.unread = unread; this.el.badge.textContent = unread; }

        this.minimap.draw({ company, nav: g.navigation, goal: this.goal(engine), built: g.cityView?.gfx?.map, dt });
        this.layout();
    }

    goal(engine) {
        const nav = this.game.navigation;
        if (nav) { const p = goalPoint(nav.place || nav.plotId); return p && { ...p, own: !nav.story }; }
        const route = engine && routeGoal(engine);
        return route ? goalPoint(route.goal) : null;
    }

    layout() {
        const h = window.innerHeight;
        this.css('--dh-sub', `${Math.round(h - this.el.action.getBoundingClientRect().top + 10)}px`);
        this.css('--dh-right', `${Math.round(this.el.right.getBoundingClientRect().bottom + 10)}px`);
        const below = narrow() ? this.el.left : this.el.guide;
        this.css('--dh-below', `${Math.round(Math.max(below.getBoundingClientRect().bottom, narrow() ? this.el.right.getBoundingClientRect().bottom : 0) + 10)}px`);
    }

    open() {
        const g = this.game;
        const c = contextModel(g.company, this.story?.engine || null);
        if (!c?.action) return;
        g.nearbyPlotId = c.plotId;
        g.openNearbyPlot();
    }

    act(action) {
        const g = this.game, story = this.story;
        switch (action) {
            case 'open': this.open(); break;
            case 'map': g.togglePlotMap(); break;
            case 'phone': story?.togglePhone(); break;
            case 'next': case 'skip': case 'route': story?.act(action); break;
            case 'stop': g.stopNavigation(); break;
            case 'menu': this.openMenu(); break;
            case 'resume': this.closeMenu(); break;
            case 'settings': this.showMenu('settings'); break;
            case 'back': this.showMenu('main'); break;
            case 'market': this.closeMenu(); g.showMarket(); break;
            case 'archive':
                this.closeMenu();
                g.showMarket();
                document.getElementById('market-campaign-btn')?.click();
                break;
            case 'sandbox':
                this.closeMenu();
                g.saveCompany();
                g.startLevel('sandbox');
                break;
            case 'reset': this.closeMenu(); driveEnv.reset = true; break;
            case 'camera': g.cityView?.rig?.toggle(); this.showMenu('settings', action); break;
            case 'arrows':
                this.save({ arrows: !this.settings.arrows });
                if (g.routeView) g.routeView.all = this.settings.arrows;
                this.showMenu('settings', action);
                break;
            case 'pad': {
                const order = ['auto', 'on', 'off'];
                this.save({ pad: order[(order.indexOf(this.settings.pad) + 1) % 3] });
                this.showMenu('settings', action);
                break;
            }
            case 'size': story?.act('size'); this.showMenu('settings', action); break;
            case 'sound': document.getElementById('btn-mute')?.click(); this.showMenu('settings', action); break;
        }
    }

    save(patch) {
        Object.assign(this.settings, patch);
        try { localStorage.setItem(STORE, JSON.stringify(this.settings)); } catch { /* sparas inte */ }
    }

    // ---- Pausmeny ----

    openMenu() {
        const g = this.game;
        if (this.menu || !this.visible) return;
        this.story?.togglePhone(false);
        this.wasPaused = g.isPaused;
        g.isPaused = true;
        g.clearDriveKeys();
        g.saveCompany();
        this.el.menu.hidden = false;
        document.body.classList.add('dh-paused');
        this.showMenu('main');
    }

    closeMenu() {
        if (!this.menu) return;
        this.menu = null;
        this.el.menu.hidden = true;
        document.body.classList.remove('dh-paused');
        this.game.isPaused = this.wasPaused;
        this.game.clearDriveKeys();
        if (this.root.contains(document.activeElement)) document.activeElement.blur();
    }

    showMenu(page, focus = null) {
        const g = this.game, s = this.settings;
        this.menu = page;
        const item = (id, label, note = '', cls = '') => `<button type="button" class="dh-item ${cls}" data-hud="${id}"><span>${label}</span>${note ? `<em>${note}</em>` : ''}</button>`;
        const controls = document.querySelector('.city-gfx-controls');
        if (controls && controls.parentElement !== this.el.gfx) this.el.gfx.append(controls);
        this.el.gfx.hidden = page !== 'settings' || !controls;
        if (page === 'main') {
            this.el.body.innerHTML = '<h2>Paus</h2>' + item('resume', 'Fortsätt', this.padShown ? '' : 'Esc', 'primary') + item('market', 'Fastighetsmarknad')
                + item('archive', 'Arkivet', 'Kampanjuppdrag') + item('sandbox', 'Sandlåda', 'Fritt bygge')
                + (NEW_CITY ? item('reset', 'Ställ bilen på vägen', this.padShown ? '' : 'R') : '') + item('settings', 'Inställningar');
            this.el.foot.innerHTML = '';
        } else {
            const rig = g.cityView?.rig;
            this.el.body.innerHTML = '<h2>Inställningar</h2>'
                + (g.routeView ? item('arrows', 'Pilar på gatan', s.arrows ? 'Hela vägen' : 'Före svängar') : '')
                + (this.story ? item('size', 'Textstorlek', this.story.large ? 'Stor' : 'Normal') : '')
                + item('sound', 'Ljud', g.audio?.isMuted ? 'Av' : 'På')
                + item('pad', 'Körknappar', { auto: 'Automatiskt', on: 'Visas', off: 'Dolda' }[s.pad] || 'Automatiskt')
                + (rig ? item('camera', 'Kamera', rig.mode === 'high' ? 'Hög' : 'Nära') : '');
            this.el.foot.innerHTML = item('back', 'Tillbaka');
        }
        (this.el.menu.querySelector(`[data-hud="${focus}"]`) || this.el.menu.querySelector('[data-hud]'))?.focus({ preventScroll: true });
    }

    // ---- Tangenter ----

    onKey(e) {
        if (e.ctrlKey || e.metaKey || e.altKey || this.game.gameState !== 'drive') return;
        const key = e.key || '';
        const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
        if (this.menu) {
            e.stopImmediatePropagation();
            if (key === 'Escape') { e.preventDefault(); if (!e.repeat) this.menu === 'settings' ? this.showMenu('main', 'settings') : this.closeMenu(); }
            else if (key === 'Tab' || key === 'ArrowDown' || key === 'ArrowUp') {
                e.preventDefault();
                const all = [...this.el.menu.querySelectorAll('button')].filter((b) => b.offsetParent);
                const step = key === 'ArrowUp' || e.shiftKey ? -1 : 1;
                all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
            }
            return;
        }
        if (!this.visible || this.story?.phoneOpen) return;
        if (KEYS.has(key.toLowerCase())) this.touch = false;
        if (key === 'Escape') {
            take();
            if (e.repeat) return;
            if (this.game.plotMapOpen) this.game.setPlotMapOpen(false); else this.openMenu();
            return;
        }
        const focused = e.target?.closest?.('#dh [data-hud]');
        if (focused && (key === 'Enter' || key === ' ')) {
            take();
            if (!e.repeat) this.act(focused.dataset.hud);
            return;
        }
        if (key === 'Enter' && e.target?.closest?.('button')) {
            // Enter trycker på knappen som har fokus.
            e.stopImmediatePropagation();
            return;
        }
        if (key === 'e' || key === 'E' || key === 'Enter') {
            take();
            if (!e.repeat) this.open();
        }
    }
}
