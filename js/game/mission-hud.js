/**
 * Innehållet i uppdragsgränssnittet: målrad, scenruta, undertext och telefon.
 * Rena funktioner som ger data och markup.
 */

import { isProjectStarted, plotById } from './development.js';
import { formatDistance, hasArrived, maneuverIcon } from './navigation.js';

export const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kr = (v) => `${Math.round(v || 0).toLocaleString('sv-SE')}\u00a0kr`;

const TONES = {
    liv: '#B5654A', birger: '#6F7F8F', shirin: '#4F8A78', marten: '#5B5F7A', gunvor: '#8A6F8F',
    daniel: '#4F7396', amira: '#A8833F', ragnar: '#6E7F4F', petra: '#7A6A5A'
};

/** Enkel siluett tills porträtten finns. */
export function portrait(id, size = 72) {
    const tone = TONES[id] || '#6B6B6B';
    return `<svg class="st-portrait" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="4" fill="${tone}"/><circle cx="32" cy="25" r="11" fill="rgba(241,237,228,.82)"/><path d="M11 64c1-15 9-23 21-23s20 8 21 23Z" fill="rgba(241,237,228,.82)"/></svg>`;
}

/** Målet som vägvisningen ska leda till, eller null. */
export function routeGoal(engine) {
    const o = engine.objective;
    const target = engine.target;
    if (!o || !target) return null;
    const active = engine.company.active;
    const busy = o.plotId && active && active.plotId !== o.plotId && isProjectStarted(active) ? active.plotId : null;
    const plotId = busy || target.plotId;
    return plotId
        ? { key: `${engine.mission.id}/${o.id}/${plotId}`, goal: plotId, name: plotById(plotId)?.name || target.name, busy }
        : { key: `${engine.mission.id}/${o.id}/${target.id}`, goal: target, name: target.name, busy: null };
}

const BUILD_HINTS = {
    erect_frame: 'Välj komponenter och tryck Ge uppdrag.',
    submit_oath: 'Tryck Invig projektet och stämpla intyget.',
    complete_project: 'Klara lastprovet. Invig projektet igen om du har avbrutit.'
};

/** Sant när förloppet väntar på att ett samtal ska bli klart. */
export function waitingForTalk(engine) {
    const now = engine.current;
    const m = engine.mission;
    if (!now || now.blocking || !m) return false;
    const s = engine.state;
    if (engine.blocking) return true;
    if (s.step >= m.objectives.length) return [s.current, ...s.queue].some((e) => e && e.missionId === m.id && engine.hasFollower(e));
    return !s.entered && !!engine.awaitBriefing && m.objectives[s.step].type === 'drive_to' && !!engine.briefing();
}

export function objectiveModel(engine, { driving = true, car = null, nav = null, testing = false } = {}) {
    const m = engine.mission;
    const o = engine.objective;
    if (!m) return null;
    const number = [...engine.missions.keys()].indexOf(m.id) + 1;
    if (!o && waitingForTalk(engine)) {
        const now = engine.current;
        return {
            kicker: `Uppdrag ${number} · ${m.title}`, text: now.caller ? `Lyssna på ${now.caller.shortName}` : 'Lyssna klart',
            hint: 'Enter ger nästa replik.', icon: null, progress: null, canRoute: false, talk: true
        };
    }
    if (!o) return null;
    const model = { kicker: `Uppdrag ${number} · ${m.title}`, text: o.text, hint: '', icon: null, progress: null, canRoute: false };
    const route = routeGoal(engine);
    if (o.type === 'open_map') model.hint = 'Tryck M eller Karta.';
    else if (o.type === 'collect_rent') {
        const p = engine.progress;
        model.hint = `${kr(Math.floor(p.value / 100) * 100)} av ${kr(p.goal)}`;
        model.progress = Math.round((p.value / p.goal) * 20) / 20;
    } else if (route && driving) {
        const prefix = route.busy ? `Avsluta bygget på ${route.name} först. ` : '';
        if (hasArrived(car, route.goal)) {
            model.icon = 'arrive';
            model.hint = prefix + (o.type === 'drive_to' ? 'Sakta in och stanna.' : `Tryck E för att öppna ${route.name}.`);
        } else if (nav && !nav.arrived && nav.maneuver) {
            model.icon = nav.maneuver.kind;
            const left = formatDistance(nav.remaining);
            const same = nav.maneuver.text.endsWith(` ${left}`);
            model.hint = `${prefix}${nav.maneuver.text}${same ? '' : ` · ${left} kvar`}`;
        } else {
            model.hint = prefix + route.name;
            model.canRoute = true;
        }
    } else if (route && !driving) {
        model.hint = testing ? '' : (BUILD_HINTS[o.type] || '');
    }
    return model;
}

export function objectiveMarkup(model) {
    if (!model) return '';
    const icon = model.icon
        ? `<svg class="st-turn" viewBox="0 0 48 48" aria-hidden="true">${maneuverIcon(model.icon)}</svg>`
        : '<span class="st-diamond" aria-hidden="true"></span>';
    return `${icon}<div class="st-goal-text"><span class="st-kicker">${esc(model.kicker)}</span><strong>${esc(model.text)}</strong>`
        + (model.hint ? `<span class="st-hint">${esc(model.hint)}</span>` : '')
        + (model.progress !== null ? `<span class="st-bar"><i style="width:${model.progress * 100}%"></i></span>` : '')
        + (model.talk ? '<span class="st-actions"><button type="button" class="st-link" data-story="next">Nästa</button><button type="button" class="st-link" data-story="skip">Hoppa över</button></span>' : '')
        + (model.canRoute ? '<button type="button" class="st-link" data-story="route">Visa väg</button>' : '')
        + '</div>';
}

export function sceneMarkup(now) {
    const body = now.choice
        ? `<div class="st-choice"><p class="st-prompt">${esc(now.choice.prompt)}</p>${now.choice.options.map((o, i) =>
            `<button type="button" class="st-option" data-story="choose" data-id="${esc(o.id)}"><kbd>${i + 1}</kbd><span>${esc(o.label)}</span></button>`).join('')}</div>`
        : `${portrait(now.line.speaker, 88)}<div class="st-speech"><p class="st-name">${esc(now.speaker.name)}<span>${esc(now.speaker.role)}</span></p><p class="st-line">${esc(now.line.text)}</p></div>`;
    return `<p class="st-scene-title">${esc(now.title)}</p>
        <div class="st-box ${now.choice ? 'choosing' : ''}" role="dialog" aria-modal="true" aria-label="${esc(now.title || 'Scen')}" tabindex="-1">
            <div class="st-body" aria-live="polite">${body}</div>
            ${now.choice ? '' : '<div class="st-controls"><button type="button" class="st-link" data-story="skip">Hoppa över</button><button type="button" class="st-next" data-story="next">Nästa <kbd>Enter</kbd></button></div>'}
        </div>`;
}

export function subtitleMarkup(now) {
    if (!now?.line) return '';
    if (now.channel === 'sms') {
        return `<div class="st-sms">${portrait(now.line.speaker, 40)}<div><p class="st-kicker">Sms · ${esc(now.speaker.name)}</p><p>${esc(now.line.text)}</p></div></div>`;
    }
    const call = now.channel === 'phone' && now.caller
        ? `<p class="st-call"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z"/></svg>Samtal · ${esc(now.caller.name)}</p>` : '';
    return `${call}<p class="st-sub-line"><button type="button" data-story="next" title="Nästa replik (N)"><b style="color:${lighten(now.line.speaker)}">${esc(now.speaker.shortName)}:</b> ${esc(now.line.text)}</button></p>`;
}

function lighten(id) {
    const hex = (TONES[id] || '#888888').slice(1);
    const mix = [0, 2, 4].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.45 + 255 * 0.55));
    return `rgb(${mix.join(',')})`;
}

/** Spelarens val i den ordning de förekommer i manuset. */
export function choiceLog(engine) {
    const out = [];
    for (const m of engine.missions.values()) {
        for (const s of m.scenes || []) {
            const option = s.choice?.options.find((o) => o.id === engine.state.flags[s.choice.flag]);
            if (option) out.push({ mission: m.title, prompt: s.choice.prompt, label: option.label });
        }
    }
    return out;
}

export function phoneMarkup(engine, { large = false } = {}) {
    const m = engine.mission;
    const s = engine.state;
    const mission = m
        ? `<h3>${esc(m.title)}</h3><p class="st-muted">${esc(m.summary)}</p><ol class="st-steps">${m.objectives.map((o, i) =>
            `<li class="${i < s.step ? 'done' : i === s.step ? 'now' : ''}"><span aria-hidden="true">${i < s.step ? '✓' : i === s.step ? '◆' : '◇'}</span>${esc(o.text)}</li>`).join('')}</ol>`
        : '<h3>Akt I är klar</h3><p class="st-muted">Fortsättningen kommer senare. Kör fritt och bygg på de tomter som är kvar.</p>';
    const inbox = s.inbox.length
        ? [...s.inbox].reverse().map((msg) => `<div class="st-msg"><b>${esc(engine.character(msg.from).name)}</b><p>${esc(msg.text)}</p></div>`).join('')
        : '<p class="st-muted">Inga meddelanden än.</p>';
    const log = choiceLog(engine);
    const choices = log.length
        ? log.map((c) => `<div class="st-msg"><b>${esc(c.prompt)}</b><p>${esc(c.label)}</p></div>`).join('')
        : '<p class="st-muted">Inga val gjorda än.</p>';
    return `<header><h2>Telefon</h2><button type="button" class="st-x" data-story="phone" aria-label="Stäng telefonen">✕</button></header>
        <div class="st-phone-body">${mission}<h3>Meddelanden</h3>${inbox}<h3>Dina val</h3>${choices}</div>
        <footer><button type="button" class="st-link" data-story="size" aria-pressed="${large}">${large ? 'Normal text' : 'Större text'}</button></footer>`;
}

export function noticeMarkup({ kicker, title, text }) {
    return `<span class="st-kicker">${esc(kicker)}</span><strong>${esc(title)}</strong>${text ? `<span>${esc(text)}</span>` : ''}`;
}

export const rewardNotice = (e) => ({ kicker: e.label, title: `+${kr(e.amount)}`, text: e.kind === 'safety_net' ? 'Så att du har råd med nästa projekt.' : 'Pengarna finns i kassan.' });
