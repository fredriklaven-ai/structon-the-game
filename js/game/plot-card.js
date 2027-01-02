/**
 * Tomtkortet som visas innan en tomt köps.
 */

import { confirmPurchase, plotCardModel } from './plot-purchase.js';
import { toPerMonth } from './economy.js';

export const formatKr = (value) => `${Math.round(value || 0).toLocaleString('sv-SE')}\u00a0kr`;
const formatRent = (perSecond) => `${formatKr(toPerMonth(perSecond))}/mån`;
const row = (label, value, cls = '') => `<div class="pc-row ${cls}"><dt>${label}</dt><dd>${value}</dd></div>`;

export function plotCardMarkup(model, { canBuyHere = true, refused = false } = {}) {
    const s = model.selected;
    const agreement = model.agreement
        ? `${formatKr(model.agreement.cost)}, ${model.agreement.days} dagar`
        : 'Behövs inte';
    const tabs = model.options.length > 1
        ? `<div class="pc-tabs" role="group" aria-label="Tillåten användning">${model.options.map((o) =>
            `<button type="button" data-pc-use="${o.useId}" aria-pressed="${o.useId === s.useId}">${o.useName}</button>`).join('')}</div>`
        : `<p class="pc-use">${s.useName}</p>`;
    let notice = '';
    if (model.status === 'refused') {
        notice = `<p class="pc-notice bad" role="status">Det saknas ${formatKr(model.shortfall)} till ${model.agreement ? 'tomten och avtalet' : 'tomten'}.${refused ? ' Kassan räcker inte än.' : ''}</p>`;
    } else if (model.cashAfter < 0) {
        notice = `<p class="pc-notice warn">Kassan räcker till köpet. Det som saknas till bygget blir en skuld som betalas med halva hyran.</p>`;
    }
    if (!canBuyHere) notice += '<p class="pc-notice">Kör fram till tomten för att köpa den.</p>';
    const buyLabel = model.status === 'refused' ? 'Inte än' : `Köp för ${formatKr(model.price)}`;
    return `
        <section class="pc-panel" role="dialog" aria-modal="true" aria-labelledby="pc-title" tabindex="-1">
            <header class="pc-head">
                <div><p class="pc-kicker">${model.district}</p><h2 id="pc-title">${model.name}</h2></div>
                <button type="button" class="pc-close" data-pc="close" aria-label="Stäng tomtkortet">✕</button>
            </header>
            <div class="pc-body">
                <dl>
                    ${row('Pris', formatKr(model.price), 'strong')}
                    ${row('Exploateringsavtal', agreement)}
                    ${model.agreement ? `<p class="pc-sub">${model.agreement.includes.join(', ')}</p>` : ''}
                    ${row('Mark', model.soil)}
                    ${row('Grundläggning', `${model.foundation}${model.needsPiles ? ', pålar krävs' : ''}`)}
                    ${row('Tomt och bygglov', `${model.areaM2} m², högst ${model.maxFloors} vån`)}
                    ${row('Risk för tillbud', `${Math.round(model.incidentRisk * 100)} %`)}
                </dl>
                <h3>Tillåten användning</h3>
                ${tabs}
                <h3>Kalkyl för ${s.floors} våningar</h3>
                <dl>
                    ${row('Bygge', formatKr(s.buildCost))}
                    ${row('Byggtid', `${s.days.toLocaleString('sv-SE')} av ${model.deadlineDays} dagar`)}
                    ${row('Beräknad totalkostnad', formatKr(s.total), 'strong')}
                    ${row('Hyra', formatRent(s.rentPerSecond), 'good')}
                    ${row('Kassa efteråt', formatKr(model.cashAfter), model.cashAfter < 0 ? 'bad' : '')}
                </dl>
                <p class="pc-sub">${model.problems.join(' · ')}</p>
            </div>
            <footer class="pc-foot">
                ${notice}
                <div class="pc-actions">
                    <button type="button" class="pc-btn" data-pc="close">Tillbaka</button>
                    <button type="button" class="pc-btn ${model.status === 'refused' ? 'refused' : 'primary'}" data-pc="buy" ${canBuyHere ? '' : 'disabled'}>${buyLabel}</button>
                </div>
            </footer>
        </section>`;
}

export class PlotCard {
    constructor({ getCompany, onBought, onClose, events }) {
        Object.assign(this, { getCompany, onBought, onClose, events });
        this.root = null;
        this.plotId = null;
        this.onKey = (event) => {
            if (!this.isOpen) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                this.close();
            } else if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
            }
            event.stopPropagation();
        };
    }

    get isOpen() {
        return !!this.plotId;
    }

    open(plotId, { canBuyHere = true } = {}) {
        if (!plotCardModel(this.getCompany(), plotId)) return false;
        if (!this.root) {
            this.root = document.createElement('div');
            this.root.id = 'plot-card-overlay';
            this.root.className = 'pc-overlay';
            this.root.addEventListener('click', (event) => this.handleClick(event));
            document.body.append(this.root);
            window.addEventListener('keydown', this.onKey, true);
        }
        Object.assign(this, { plotId, canBuyHere, useId: null, refused: false });
        this.root.hidden = false;
        this.render();
        this.root.querySelector('.pc-panel').focus({ preventScroll: true });
        return true;
    }

    render() {
        const model = plotCardModel(this.getCompany(), this.plotId, this.useId);
        this.root.innerHTML = plotCardMarkup(model, { canBuyHere: this.canBuyHere, refused: this.refused });
    }

    handleClick(event) {
        const target = event.target.closest('[data-pc], [data-pc-use]');
        if (!target) {
            if (event.target === this.root) this.close();
            return;
        }
        if (target.dataset.pcUse) {
            this.useId = target.dataset.pcUse;
            this.render();
            this.root.querySelector(`[data-pc-use="${this.useId}"]`)?.focus();
        } else if (target.dataset.pc === 'close') {
            this.close();
        } else if (target.dataset.pc === 'buy' && this.canBuyHere) {
            const result = confirmPurchase(this.getCompany(), this.plotId, this.events);
            if (result.ok) {
                this.hide();
                this.onBought(result);
            } else {
                this.refused = true;
                this.render();
                this.root.querySelector('[data-pc="buy"]')?.focus();
            }
        }
    }

    hide() {
        this.plotId = null;
        if (this.root) {
            this.root.hidden = true;
            this.root.innerHTML = '';
        }
    }

    close() {
        if (!this.isOpen) return;
        this.hide();
        this.onClose();
    }
}
