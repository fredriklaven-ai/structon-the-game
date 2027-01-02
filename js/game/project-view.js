/**
 * Markup för avräkningsrapporten och för tid och risk i projekteringspanelen.
 */

import { designMaterials } from './projektering.js';
import { toPerMonth } from './economy.js';
import { INCIDENT_DAYS, INCIDENT_SHARE, TRAFFIC_PLAN_COST, setTrafficPlan } from './risk.js';
import { DELAY_COST_PER_DAY, MAX_LATE_DAYS, assessDelay, constructionSchedule, equivalentBays } from './schedule.js';

const kr = (value) => `${Math.round(value || 0).toLocaleString('sv-SE')}\u00a0kr`;
const num = (value) => (Number(value) || 0).toLocaleString('sv-SE', { maximumFractionDigits: 1 });
const dayText = (days) => `${num(days)} ${days === 1 ? 'dag' : 'dagar'}`;
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
));
const row = (label, value) => `<div class="report-row"><span>${label}</span> <strong>${value}</strong></div>`;

export function reportMarkup(settlement, plot, use, cash = settlement.cashAfter) {
    const r = settlement.result;
    const notes = [r.ok
        ? `${plot.name} blev ${use.name}. Huset står i staden och ger hyra. En hyresmånad är en minut.`
        : r.reasons.join(' ')];
    if (r.incident) {
        notes.push(`Tillbud under bygget: ${r.incidentKind || 'på arbetsplatsen'}. Ingen skadades, men det kostade ${dayText(r.incidentDays)} och ${kr(r.incidentCost)}.`);
    }
    return `
        <div class="modal-content" role="dialog" aria-labelledby="report-title">
            <div class="report-header ${r.ok ? 'success' : 'fail'}">
                <h2 id="report-title">${r.ok ? 'Fastigheten är klar' : 'Projektet gick inte ihop'}</h2>
            </div>
            <div class="report-body">
                <p class="engineer-comment">${escapeHtml(notes.join(' '))}</p>
                <div class="report-stats">
                    ${row('Area:', `${num(r.area)} m² · ${r.floors} våningar`)}
                    ${row('Pelaravstånd:', `${num(r.spacing)} m`)}
                    ${Number.isFinite(r.daysUsed) ? row('Byggtid:', `${num(r.daysUsed)} av ${dayText(r.deadlineDays)}`) : ''}
                    ${row('Stomme:', kr(r.structureCost))}
                    ${row('Utveckling:', kr(r.siteCost))}
                    ${row(r.lateDays ? `Försening, ${dayText(r.lateDays)}:` : 'Försening:', kr(r.delayCost))}
                    ${row('Projektrisk:', kr(r.overrun))}
                    ${r.incident ? row('Tillbud:', kr(r.incidentCost)) : ''}
                    ${r.trafficPlan ? row('Trafikanordningsplan:', kr(r.trafficPlanCost)) : ''}
                    ${row('Totalt:', kr(r.totalCost))}
                    ${row(r.quality === 'high' ? 'Hyra (+10 % för god marginal):' : r.quality === 'low' ? 'Hyra (−10 % för liten marginal):' : 'Hyra:', `${kr(toPerMonth(r.rentPerSecond))}/mån`)}
                    ${row('Kassa:', kr(cash))}
                    ${settlement.debtAfter > 0 ? row('Skuld (betalas med halva hyran):', kr(settlement.debtAfter)) : ''}
                </div>
            </div>
            <div class="report-actions">
                ${r.ok ? '' : '<button class="btn btn-secondary" id="report-retry-btn">Bygg om</button>'}
                <button class="btn btn-primary" id="report-market-btn">Nästa fastighet</button>
            </div>
        </div>
    `;
}

/** Planerade dagar för komponentvalen, innan stommen har rests. */
export function designSchedule(plot, use, design) {
    return constructionSchedule(plot, {
        materialCount: designMaterials(plot, use, design).length,
        floors: Number(design.floors) || 0,
        bays: equivalentBays(plot, use, (Number(design.spacing) || 0) * (Number(design.depth) || 0)),
        struts: !!design.struts && design.struts !== 'none',
        piles: !!(design.piles || plot.needsPiles)
    });
}

export function scheduleSummary(plot, days, label = 'Byggtid') {
    const { lateDays, tooLate } = assessDelay(plot, days);
    const base = `${label} ${num(days)} av ${dayText(plot.deadlineDays)}`;
    if (tooLate) return { text: `${base}. Mer än ${MAX_LATE_DAYS} dagar sent underkänns.`, late: true };
    if (lateDays) return { text: `${base}. ${dayText(lateDays)} sent kostar ${kr(lateDays * DELAY_COST_PER_DAY)}.`, late: true };
    return { text: `${base}.`, late: false };
}

/**
 * Lägger till tid och trafikanordningsplan i projekteringspanelen.
 * Tål att anropas varje bildruta och bygger bara om när något ändrats.
 */
export function syncProjectControls(panel, { plot, use, project, hasFrame, onChange }) {
    if (!panel || panel.hidden || !plot || !use || !project?.design) return;
    let box = panel.querySelector('#project-controls');
    if (!box) {
        box = document.createElement('div');
        box.id = 'project-controls';
        box.className = 'project-controls';
        const risk = Math.round((plot.incidentRisk || 0) * 100);
        box.title = `Risk för tillbud ${risk} %. Ett tillbud kostar ${Math.round(INCIDENT_SHARE * 100)} % av utvecklingen och ${INCIDENT_DAYS} dagar.`;
        box.innerHTML = `
            <p class="project-schedule" id="project-schedule"></p>
            <label for="traffic-plan">Trafikanordningsplan <span>${risk} % risk för tillbud</span></label>
            <select id="traffic-plan">
                <option value="no">Ingen plan, tillbud kan inträffa</option>
                <option value="yes">Beställ plan för ${kr(TRAFFIC_PLAN_COST)}</option>
            </select>
        `;
        box.querySelector('select').addEventListener('change', (event) => {
            onChange(setTrafficPlan(box.project, event.target.value === 'yes'));
        });
        const assign = panel.querySelector('#assign-team-btn');
        if (assign) assign.before(box);
        else panel.append(box);
    }
    box.project = project;
    const built = !!project.designed && hasFrame;
    const days = built ? project.daysUsed : designSchedule(plot, use, project.design).total;
    const signature = `${built}|${days}|${!!project.trafficPlan}`;
    if (box.dataset.signature === signature) return;
    box.dataset.signature = signature;
    const summary = scheduleSummary(plot, days, built ? 'Byggtid' : 'Förslaget tar');
    const line = box.querySelector('#project-schedule');
    line.textContent = summary.text;
    line.classList.toggle('late', summary.late);
    box.querySelector('select').value = project.trafficPlan ? 'yes' : 'no';
}
