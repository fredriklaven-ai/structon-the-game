/**
 * Innehållet i kör-HUD:en. Rena funktioner som ger data och markup.
 */

import { CITY_PLOTS, LANDMASSES, ROADS, isLand, nearestLandmark, nearestPlot, nearestPointOnRoad, plotBuildingPoint, plotGuide } from '../city.js';
import { plotById, portfolioRentPerSecond, useById } from '../development.js';
import { toPerMonth } from '../economy.js';
import { STOP_SPEED } from '../mission-engine.js';
import { esc, objectiveModel, portrait, routeGoal } from '../mission-hud.js';
import { formatDistance, hasArrived, maneuverIcon, pointAlong } from '../navigation.js';
import { NEW_CITY } from '../new-city/adapter.js';
import { LAND, center, landAt, nearestRoad } from '../new-city/map.js';
import { BAY_REACH, goalPlace } from './places.js';

const kr = (v) => `${Math.round(v || 0).toLocaleString('sv-SE')}\u00a0kr`;

const ICONS = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>',
    call: '<path d="M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    left: '<path d="m15 6-6 6 6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    income: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    debt: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    home: '<path d="M4 11 12 4l8 7M6 10v10h12V10"/>'
};
export const icon = (name) => `<svg class="dh-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// ---- Kassa och fart ----

export const kmh = (car) => Math.round(Math.abs(car?.speed || 0) * 3.6);

export function walletMarkup(company) {
    const rent = toPerMonth(portfolioRentPerSecond(company));
    const debt = Math.ceil(company.debt || 0);
    return `<strong>${kr(company.cash)}</strong>`
        + (rent > 0 ? `<span class="dh-rent">${icon('income')}Hyra ${kr(rent)}/mån</span>` : '')
        + (debt > 0 ? `<span class="dh-debt">${icon('debt')}Skuld ${kr(debt)}</span>` : '');
}

// ---- Gatunamn ----

/** Gatan bilen kör på. Den gamla kartan saknar gatunamn och visar stadsdelen. */
export function streetName(car, previous = '') {
    if (!car) return '';
    if (NEW_CITY) {
        const hit = nearestRoad(car.x, car.z);
        if (hit.distance <= hit.road.halfWidth + hit.road.sidewalk + 2) {
            // I en korsning står det gamla namnet kvar tills bilen har svängt.
            const fx = Math.sin(car.heading || 0), fz = Math.cos(car.heading || 0);
            if (previous && hit.road.name !== previous && Math.abs(fx * hit.road.ux + fz * hit.road.uz) < 0.6 && hit.distance < hit.road.halfWidth) return previous;
            return hit.road.name;
        }
        return (landAt(car.x, car.z) || LAND[0]).name;
    }
    const mark = nearestLandmark(car.x, car.z);
    if (mark) return mark.name;
    if (!isLand(car.x, car.z)) {
        const road = ROADS.find((r) => { const p = nearestPointOnRoad(car.x, car.z, r); return Math.hypot(p.x - car.x, p.z - car.z) < 6; });
        if (road && previous) return previous;
    }
    let best = LANDMASSES[0], score = Infinity;
    for (const l of LANDMASSES) {
        const d = Math.hypot((car.x - l.x) / l.rx, (car.z - l.z) / l.rz);
        if (d < score) { score = d; best = l; }
    }
    return best.name;
}

// ---- Kontextrad ----

/** Tomter som berättelsen vill att spelaren möter först vid framkomsten. */
const HELD_BACK = { m01: { plotId: 'citylaget', until: 'm01_city' } };

export function plotHeldBack(engine, plotId) {
    const rule = engine && HELD_BACK[engine.state.missionId];
    if (!rule || rule.plotId !== plotId) return false;
    const s = engine.state;
    return !s.seen.includes(rule.until) || [s.current, ...s.queue].some((e) => e?.id === rule.until);
}

/** Det som går att göra där bilen står, eller null. */
export function contextModel(company, engine = null) {
    const car = company.car;
    if (!car || Math.abs(car.speed || 0) > STOP_SPEED) return null;
    const near = nearestPlot(car.x, car.z, NEW_CITY ? BAY_REACH : undefined);
    const plot = near && plotById(near.id);
    if (!plot || plotHeldBack(engine, plot.id)) return null;
    const done = (company.completed || []).find((c) => c.plotId === plot.id);
    if (done) {
        const rent = toPerMonth(done.rentPerSecond);
        return { plotId: plot.id, action: false, text: `${plot.name} · ${useById(done.useId)?.name || 'Hus'}`, detail: rent > 0 ? `${kr(rent)}/mån` : '' };
    }
    const owned = (company.ownedPlotIds || []).includes(plot.id);
    const target = engine ? routeGoal(engine)?.goal : null;
    return { plotId: plot.id, action: true, primary: target === plot.id || !engine?.mission, text: `${owned ? 'Öppna' : 'Titta på'} ${plot.name}` };
}

export function contextMarkup(m) {
    if (!m) return '';
    if (!m.action) return `<p class="dh-context info">${icon('home')}<span>${esc(m.text)}</span>${m.detail ? `<em>${esc(m.detail)}</em>` : ''}</p>`;
    return `<button type="button" class="dh-context${m.primary ? ' primary' : ''}" data-hud="open"><kbd>E</kbd>${esc(m.text)}</button>`;
}

// ---- Mål och nästa sväng ----

/** Målrutan uppe till vänster. */
export function guideModel({ company, nav = null, engine = null, held = false, touch = false }) {
    const car = company.car;
    const own = nav && !nav.story && nav.maneuver ? nav : null;
    const story = engine ? objectiveModel(engine, { driving: true, car, nav: nav?.story ? nav : null }) : null;
    if (own) {
        const name = own.place?.name || plotById(own.plotId)?.name || '';
        return { kicker: 'Egen väg', text: name, ...turnParts(own), canStop: true, canRoute: !!story?.canRoute, routeLabel: 'Tillbaka till uppdraget' };
    }
    if (story) {
        if (story.talk && held) return { kicker: story.kicker, text: 'Telefonen ringer …' };
        const model = { ...story };
        if (engine.objective?.type === 'open_map') model.hint = touch ? 'Tryck på minikartan.' : 'Tryck M eller klicka på minikartan.';
        if (touch) model.hint = model.talk ? '' : model.hint.replace('Tryck E för att öppna', 'Öppna');
        if (nav?.story && nav.maneuver && !hasArrived(car, routeGoal(engine).goal)) {
            const route = routeGoal(engine);
            Object.assign(model, turnParts(nav), { hint: route.busy ? `Avsluta bygget på ${route.name} först.` : '' });
        }
        return model;
    }
    if (engine?.mission || !car) return null;
    const near = plotGuide(car.x, car.z, car.heading, Infinity);
    if (!near || near.close) return null;
    return { kicker: 'Fri körning', text: plotById(near.id)?.name || near.id, hint: `Närmaste tomt · ${formatDistance(near.distance)} åt ${near.compass}` };
}

function turnParts(nav) {
    const left = formatDistance(nav.remaining);
    const same = nav.maneuver.text.endsWith(` ${left}`);
    return { icon: nav.maneuver.kind, turn: nav.maneuver.text, left: same ? '' : `${left} kvar` };
}

export function guideMarkup(m) {
    if (!m) return '';
    const mark = m.icon ? `<svg class="dh-turn" viewBox="0 0 48 48" aria-hidden="true">${maneuverIcon(m.icon)}</svg>` : '<span class="dh-diamond" aria-hidden="true"></span>';
    const buttons = (m.talk ? '<button type="button" data-hud="next">Nästa</button><button type="button" data-hud="skip">Hoppa över</button>' : '')
        + (m.canRoute ? `<button type="button" data-hud="route">${esc(m.routeLabel || 'Visa väg')}</button>` : '');
    return `${mark}<div class="dh-guide-text"><span class="dh-kicker">${esc(m.kicker)}</span><strong>${esc(m.text)}</strong>`
        + (m.turn ? `<span class="dh-step">${esc(m.turn)}${m.left ? ` <em>· ${esc(m.left)}</em>` : ''}</span>` : '')
        + (m.hint ? `<span class="dh-hint">${esc(m.hint)}</span>` : '')
        + (m.progress != null ? `<span class="dh-bar"><i style="width:${m.progress * 100}%"></i></span>` : '')
        + (buttons ? `<span class="dh-buttons">${buttons}</span>` : '')
        + `</div>${m.canStop ? `<button type="button" class="dh-stop" data-hud="stop" aria-label="Avsluta vägvisningen" title="Avsluta vägvisningen">${icon('close')}</button>` : ''}`;
}

// ---- Telefon vid minikartan ----

export function callMarkup(now) {
    if (!now?.line || now.blocking) return '';
    if (now.channel === 'sms') {
        return `<button type="button" class="dh-call sms" data-hud="phone">${portrait(now.line.speaker, 36)}<span><b>Sms · ${esc(now.speaker.name)}</b><span>${esc(now.line.text)}</span></span></button>`;
    }
    if (now.channel !== 'phone' || !now.caller) return '';
    return `<p class="dh-call">${icon('call')}<span><b>Samtal</b><span>${esc(now.caller.name)}</span></span></p>`;
}

/** Delar en lång replik i bitar som ryms på två rader, helst vid ett skiljetecken. */
export function subtitlePages(text, limit) {
    const clean = String(text || '').trim();
    if (clean.length <= limit) return [clean];
    const ideal = clean.length / Math.ceil(clean.length / limit);
    let cut = -1, best = Infinity;
    for (let i = 1; i <= limit && i < clean.length; i++) {
        if (clean[i] !== ' ') continue;
        const score = Math.abs(i - ideal) - (/[.!?…,;:]/.test(clean[i - 1]) ? ideal * 0.35 : 0);
        if (score < best) { best = score; cut = i; }
    }
    if (cut < 0) return [clean];
    return [clean.slice(0, cut), ...subtitlePages(clean.slice(cut + 1), limit)];
}

/** Biten som ska visas när `share` (0–1) av replikens tid har gått. */
export function subtitleAt(pages, share) {
    const total = pages.reduce((n, p) => n + p.length, 0);
    let at = 0;
    for (const p of pages) {
        at += p.length / (total || 1);
        if (share < at) return p;
    }
    return pages[pages.length - 1];
}

// ---- Mål i världen ----

/** Punkten som minikartan och markören visar. */
export function goalPoint(goal) {
    if (!goal) return null;
    if (NEW_CITY) {
        const p = goalPlace(goal);
        if (p) return { x: p.bay.x, z: p.bay.z, site: p.lot ? center(p.lot) : p.at };
        return typeof goal === 'object' ? { x: goal.x, z: goal.z, site: goal } : null;
    }
    const site = typeof goal === 'object' ? goal : CITY_PLOTS[goal];
    return site ? { x: site.x, z: site.z, site: typeof goal === 'object' ? goal : plotBuildingPoint(site) } : null;
}

export const ARROW_LEAD = 40;
const ARROW_TAIL = 8;

/** Sträckor längs rutten där pilar visas på gatan. */
export function arrowSpans(route, along, { all = false, ahead = 110 } = {}) {
    const from = along + 4, to = Math.min(route.length, along + ahead);
    if (all) return to > from ? [[from, to]] : [];
    const spans = [];
    for (const t of route.turns) {
        const a = Math.max(from, t.at - ARROW_LEAD), b = Math.min(to, t.at + ARROW_TAIL);
        if (b <= a) continue;
        const last = spans[spans.length - 1];
        if (last && a <= last[1]) last[1] = b; else spans.push([a, b]);
    }
    return spans;
}

/** Pilarna ligger fast på gatan, räknade bakåt från målet. */
export function arrowPoints(route, along, options = {}, spacing = 5, lane = 0) {
    const out = [];
    for (const [a, b] of arrowSpans(route, along, options)) {
        for (let k = Math.floor((route.length - a) / spacing); k >= 0; k--) {
            const s = route.length - k * spacing;
            if (s > b) break;
            const p = pointAlong(route, s);
            // Höger om färdriktningen (sin, cos) är (cos, -sin).
            out.push({ x: p.x + Math.cos(p.heading) * lane, z: p.z - Math.sin(p.heading) * lane, heading: p.heading, k, s });
        }
    }
    return out;
}
