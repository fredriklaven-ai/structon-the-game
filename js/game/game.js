/**
 * STRUCTON THE GAME - Huvudspelsmotor & Tillståndshanterare
 * Kopplar ihop fysik, väder, ljud, nivåprogression, UI och besiktningsrapporter.
 */

import { PhysicsEngine } from '../engine/physics.js';
import { EnvironmentEngine } from '../engine/environment.js';
import { AudioManager } from './audio.js';
import { UIManager } from './ui.js';
import { LEVELS, SANDBOX_LEVEL, facadeStyleForLevel } from './levels.js';
import { MATERIALS } from '../engine/materials.js';
import { TerrainEngine, buildAnchorNodes } from '../engine/terrain.js';
import { View3D } from './view3d.js';
import { CityView } from './city-view.js';
import { byggherreBrief } from './coords3d.js';
import { buildGuide } from './build-guide.js';
import {
    defaultDesign,
    designMaterials,
    designProblems,
    erectDesignedFrame,
    frameChoices,
    interpretIntent,
    strutChoices
} from './projektering.js';
import {
    createCar,
    driveInputFromKeys,
    nearestLandmark,
    nearestPlot,
    plotGuide,
    plotSite,
    stepCar
} from './city.js';
import { drawPlotMap, plotAtMapPoint, plotMapEntries, shortPrice } from './plot-map.js';
import { formatDistance, hasArrived, maneuverIcon, startNavigation, updateNavigation } from './navigation.js';
import { RouteMarkers } from './drive-hud/route-markers.js';
import { DriveHud } from './drive-hud/hud.js';
import {
    PLOTS,
    createCompany,
    chooseUse,
    resumePlot,
    orderMaterial,
    materialReady,
    levelFromProject,
    plotById,
    useById,
    usesForPlot,
    checkDevelopmentConstraints,
    needsAgreement,
    hasAgreement,
    signAgreement,
    collectRent,
    portfolioRentPerSecond,
    isProjectStarted
} from './development.js';
import { disastersAreLive, liveDisastersApplyIn, physicsRunsInState } from './sandbox.js';
import { readCompany, writeCompany } from './company-save.js';
import { projectDays } from './schedule.js';
import { ensureRiskRoll } from './risk.js';
import { newAttemptId, pendingSettlement, resolveSettlement, settleActiveProject } from './settlement.js';
import { reportMarkup, syncProjectControls } from './project-view.js';
import { gameEvents } from './events.js';
import { PlotCard } from './plot-card.js';
import { rentRuns, scaledFrameCost, toPerMonth } from './economy.js';
import { estimateProject } from './estimate.js';
import { Story } from './story.js';
import { interimGuide, interimResult, startInterimTest, stepInterimTest } from './interim-bracing.js';

/** Byt ut en canvas som redan bundits till WebGL så 2D-kontexten kan tas. */
export function reclaimCanvas(canvas) {
    if (!canvas?.parentNode) return canvas;
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    return fresh;
}

export class StructonGame {
    constructor() {
        this.canvas = document.getElementById('game-canvas');
        this.physics = new PhysicsEngine();
        this.environment = new EnvironmentEngine();
        this.audio = new AudioManager();
        this.view3d = null;
        try {
            this.view3d = View3D.create(this, this.canvas);
        } catch (err) {
            console.warn('3D-vyn kunde inte startas, använder 2D:', err);
            this.view3d = null;
            this.canvas = reclaimCanvas(this.canvas);
        }
        this.ui = new UIManager(this, this.canvas);
        if (this.view3d) this.ui.attachView3D(this.view3d);
        this.cityView = this.view3d ? new CityView(this.view3d.renderer) : null;
        this.driveKeys = { forward: false, back: false, left: false, right: false, brake: false };
        this.nearbyPlotId = null;
        this.plotMapOpen = false;
        this.navigation = null;
        this.routeView = this.cityView ? new RouteMarkers(this.cityView.scene) : null;
        this.sandboxLive = false;
        this.rentSaveTimer = 0;

        // Speltillstånd
        this.gameState = 'build'; // 'build', 'oath', 'cladding', 'test', 'simulate', 'report'
        this.currentLevelIndex = 0;
        this.currentLevel = null;
        this.isSandbox = false;
        this.hammurabiStamped = false;

        // Fasadmontage före lastpåföring
        this.facadeProgress = 0;
        this.claddingDuration = 3.8;
        this.claddingHoldTimer = 0;
        this.claddingHoldDuration = 0.55;
        this.claddingRooms = [];
        this.lastFacadeMountIndex = -1;

        // 2.5D-vy under lastfas: byggnaden vrids upp så stommen syns genom fasaden
        this.viewTilt = 0;
        this.viewTiltTarget = 0;

        // Testscenario och tidtagning
        this.testTimer = 0;
        this.testDuration = 10.0;
        this.isPaused = false;
        this.lastFrameTime = performance.now();

        // Spelardata och framsteg
        this.userProgress = this.loadUserProgress();
        this.company = this.loadCompany();
        if (!this.company.car) this.company.car = createCar();
        if (!this.company.agreements) this.company.agreements = [];
        this.developmentMode = false;
        this.events = gameEvents;
        this.plotCard = new PlotCard({
            getCompany: () => this.company,
            events: this.events,
            onBought: (result) => this.afterPlotOpened(result, false),
            onClose: () => this.closePlotCard()
        });

        this.story = new Story(this);
        this.driveHud = new DriveHud(this);

        this.initCallbacks();
        this.bindDOMButtons();
        this.showStartScreen();
        this.startLoop();
    }

    initCallbacks() {
        // Ljudtriggning vid brott
        this.physics.onMemberBroken = (member) => {
            this.audio.playCrack(member.materialKey);
            if (this.physics.stats.brokenMembersCount >= 3) {
                this.audio.playCollapse();
            }
        };

        // Ljudtriggning vid blixt
        this.environment.onLightning = () => {
            this.audio.playThunder();
        };

        // Ljud vid skalv
        this.environment.onEarthquakeStep = (mag) => {
            this.audio.updateEarthquake(mag);
        };
    }

    loadUserProgress() {
        try {
            const data = localStorage.getItem('structon_progress');
            return data ? JSON.parse(data) : { completedLevels: {}, stars: {} };
        } catch (e) {
            return { completedLevels: {}, stars: {} };
        }
    }

    saveUserProgress() {
        try {
            localStorage.setItem('structon_progress', JSON.stringify(this.userProgress));
        } catch (e) {
            console.warn(e);
        }
    }

    loadCompany() {
        return readCompany();
    }

    saveCompany() {
        return writeCompany(this.company);
    }

    materialIsReady(materialKey) {
        return materialReady(this.company, materialKey);
    }

    noteBuiltMember(member) {
        if (this.sandboxLive && this.isSandbox) {
            this.physics.foundGroundContactNodes();
        }
        if (!this.developmentMode || !member) return;
        this.syncConstructionDays();
    }

    syncConstructionDays() {
        if (!this.developmentMode || !this.company.active || pendingSettlement(this.company)) return;
        const project = this.company.active;
        const plot = plotById(project.plotId);
        if (!plot) return;
        const terrain = this.physics.terrain;
        project.daysUsed = projectDays(plot, useById(project.useId), project, this.physics.members,
            terrain ? (x) => terrain.surfaceY(x) : undefined);
        this.saveCompany();
        this.updateHUD();
    }

    showStartScreen() {
        if (this.showPendingReport()) return;
        const modal = document.getElementById('start-modal');
        if (!modal) {
            this.showMarket();
            return;
        }
        modal.style.display = 'flex';
        const startBtn = document.getElementById('start-game-btn');
        if (startBtn && this.company.story?.started) {
            startBtn.innerText = 'Fortsätt';
            const again = document.createElement('button');
            again.className = 'btn btn-secondary';
            again.id = 'restart-game-btn';
            again.innerText = 'Börja om';
            again.onclick = () => {
                if (!confirm('Börja om från början? Dina hus och framsteg i berättelsen raderas.')) return;
                writeCompany(createCompany());
                window.location.reload();
            };
            startBtn.after(again);
        }
        if (startBtn) {
            startBtn.onclick = () => {
                modal.style.display = 'none';
                this.enterCity();
            };
        }
    }

    showMarket() {
        if (this.showPendingReport()) return;
        if (this.gameState !== 'market') this.marketReturnState = this.gameState;
        this.developmentMode = true;
        this.gameState = 'market';
        this.isPaused = true;
        this.clearDriveKeys();
        const modal = document.getElementById('market-modal');
        if (!modal) return;
        const cash = this.company.cash.toLocaleString('sv-SE');
        const activePlotId = this.company.active?.plotId || null;
        const cards = PLOTS.map((plot) => {
            const done = this.company.completed.find((item) => item.plotId === plot.id);
            const owned = this.company.ownedPlotIds.includes(plot.id);
            const busyElsewhere = !!activePlotId && activePlotId !== plot.id && isProjectStarted(this.company.active);
            const canContinue = owned && !done && !busyElsewhere;
            const agreementDue = plot.zone === 'development' && !this.company.agreements?.includes(plot.id)
                ? (plot.agreement?.cost || 0)
                : 0;
            const affordable = this.company.cash >= plot.price + agreementDue && !done && !owned;
            const enabled = !!done || canContinue || (!owned && !done);
            const rent = done ? toPerMonth(done.rentPerSecond) : 0;
            const buyBtn = `
                    <button class="btn btn-sm ${enabled && !done ? 'btn-primary' : 'btn-disabled'}" data-buy="${plot.id}" ${enabled && !done ? '' : 'disabled'}>
                        ${done ? 'Uthyrd' : owned ? (busyElsewhere ? 'Väntar' : 'Fortsätt') : 'Köp tomt'}
                    </button>`;
            const routeBtn = hasArrived(this.company.car, plot.id)
                ? ''
                : `<button class="btn btn-sm btn-secondary" data-route="${plot.id}" aria-label="Visa vägen till ${plot.name}">Visa väg</button>`;
            return `
                <article class="plot-card ${enabled && (owned || affordable) ? '' : 'locked'}">
                    <h3>${plot.name}</h3>
                    <p class="plot-zone">${plot.zone === 'city' ? 'Stad · riven tomt' : 'Exploateringsområde · avtal krävs'}</p>
                    <p class="plot-price">${plot.price.toLocaleString('sv-SE')} kr · ${plot.areaM2} m²${agreementDue ? ` · avtal ${agreementDue.toLocaleString('sv-SE')} kr` : ''}</p>
                    <p>Grund: ${plot.foundation} · Tid: ${plot.deadlineDays} dagar · Bygglov: ${plot.maxFloors} våningar</p>
                    <p>Tillbudsrisk: ${Math.round(plot.incidentRisk * 100)}% ${plot.incidentKind}</p>
                    <p class="plot-problems">${done ? `Din fastighet · hyra ${rent.toLocaleString('sv-SE')} kr/mån` : plot.problems.join(' · ')}</p>
                    <div class="plot-actions">${buyBtn}${routeBtn}</div>
                </article>
            `;
        }).join('');
        const resumeBtn = activePlotId && this.currentLevel?.development
            ? '<button class="btn btn-primary" id="market-resume-btn">Tillbaka till bygget</button>'
            : '';
        modal.innerHTML = `
            <div class="modal-content market-panel">
                <div class="card-header">
                    <h2>Fastighetsmarknad</h2>
                    <strong>${cash} kr</strong>
                </div>
                <p class="market-lead">Kör till tomten. Du kan äga flera fastigheter; ett bygge i taget. Färdiga hus ger hyra medan du kör och bygger. En hyresmånad är en minut.${this.company.debt > 0 ? ` Skuld ${Math.round(this.company.debt).toLocaleString('sv-SE')} kr betalas med halva hyran.` : ''} Köp bara när bilen står vid tomten.</p>
                <div class="plot-grid">${cards}</div>
                ${resumeBtn}
                <button class="btn btn-secondary" id="market-drive-btn">Tillbaka till bilen</button>
                <button class="btn btn-secondary" id="market-campaign-btn">Kampanjuppdrag</button>
            </div>
        `;
        modal.style.display = 'flex';
        modal.querySelectorAll('[data-buy]').forEach((btn) => {
            btn.addEventListener('click', () => this.buyAndChooseUse(btn.dataset.buy));
        });
        modal.querySelectorAll('[data-route]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this.enterCity();
                this.navigateTo(btn.dataset.route);
            });
        });
        document.getElementById('market-resume-btn')?.addEventListener('click', () => {
            modal.style.display = 'none';
            const interrupted = this.marketReturnState === 'cladding'
                || this.marketReturnState === 'test'
                || this.marketReturnState === 'oath'
                || this.marketReturnState === 'simulate';
            if (interrupted) this.stopTest(true);
            else this.resumeBuildFromMarket();
        });
        document.getElementById('market-drive-btn')?.addEventListener('click', () => {
            this.enterCity();
        });
        document.getElementById('market-campaign-btn')?.addEventListener('click', () => {
            modal.style.display = 'none';
            this.campaignFromMarket = true;
            this.developmentMode = false;
            this.renderLevelMenu();
            document.getElementById('level-modal').style.display = 'flex';
        });
    }

    buyAndChooseUse(plotId) {
        const owned = this.company.ownedPlotIds.includes(plotId);
        const buildingSame = this.company.active?.plotId === plotId
            && this.currentLevel?.development?.plotId === plotId
            && this.physics.members.length > 0;
        if (buildingSame) {
            const interrupted = this.marketReturnState === 'cladding'
                || this.marketReturnState === 'test'
                || this.marketReturnState === 'oath'
                || this.marketReturnState === 'simulate';
            if (interrupted) {
                const modal = document.getElementById('market-modal');
                if (modal) modal.style.display = 'none';
                this.clearDriveKeys();
                this.setDriveChrome(false);
                this.stopTest(true);
            } else this.resumeBuildFromMarket();
            return;
        }
        const near = nearestPlot(this.company.car?.x || 0, this.company.car?.z || 0);
        if (!owned) {
            this.openPlotCard(plotId, near?.id === plotId);
            return;
        }
        if (!near || near.id !== plotId) {
            this.showToast('Kör fram till tomten innan du köper eller fortsätter.');
            return;
        }
        const result = resumePlot(this.company, plotId);
        if (!result.ok) {
            this.showToast(result.reason);
            return;
        }
        this.afterPlotOpened(result, true);
    }

    openPlotCard(plotId, canBuyHere = true) {
        this.clearDriveKeys();
        this.isPaused = true;
        if (this.company.car) this.company.car.speed = 0;
        if (!this.plotCard.open(plotId, { canBuyHere })) this.closePlotCard();
    }

    closePlotCard() {
        if (this.gameState === 'drive') this.isPaused = false;
    }

    afterPlotOpened(result, owned) {
        const plotId = result.plot.id;
        this.saveCompany();
        if (!owned && result.opened === false) {
            this.showToast(`${result.plot.name} är köpt. Avsluta bygget innan du börjar här.`);
            this.showMarket();
            return;
        }
        if (needsAgreement(result.plot) && !hasAgreement(this.company, plotId)) {
            this.showAgreement(result.plot);
            return;
        }
        if (this.company.active?.useId) {
            this.beginPropertyProject(plotId, this.company.active.useId);
            return;
        }
        this.showUsePicker(result.plot);
    }

    showAgreement(plot) {
        const modal = document.getElementById('market-modal');
        if (!modal || !plot) return;
        const agreement = plot.agreement || {};
        modal.innerHTML = `
            <div class="modal-content market-panel">
                <div class="card-header">
                    <h2>Exploateringsavtal</h2>
                    <strong>${this.company.cash.toLocaleString('sv-SE')} kr</strong>
                </div>
                <p class="market-lead">${plot.name} ligger utanför staden. Kommunen kräver avtal innan området får bebyggas.</p>
                <p>Avgiften är ${(agreement.cost || 0).toLocaleString('sv-SE')} kr och tar ${agreement.days || 0} dagar.</p>
                <p class="plot-problems">${(agreement.includes || []).join(' · ')}</p>
                <button class="btn btn-primary" id="sign-agreement-btn">Teckna exploateringsavtal</button>
                <button class="btn btn-secondary" id="agreement-drive-btn">Tillbaka till bilen</button>
            </div>
        `;
        modal.style.display = 'flex';
        document.getElementById('agreement-drive-btn')?.addEventListener('click', () => {
            if (this.company.active?.plotId === plot.id && !this.company.active.useId && !hasAgreement(this.company, plot.id)) {
                this.company.active = null;
                this.saveCompany();
            }
            this.enterCity();
        });
        document.getElementById('sign-agreement-btn')?.addEventListener('click', () => {
            const signed = signAgreement(this.company, plot.id);
            if (!signed.ok) {
                this.showToast(signed.reason);
                return;
            }
            this.saveCompany();
            if (!signed.already) this.events.emit('agreement_signed', { plotId: plot.id });
            this.showToast(signed.already ? 'Avtalet är redan tecknat.' : `Exploateringsavtal tecknat. ${signed.days} dagar räknas mot tidsfristen.`);
            if (this.company.active?.useId) this.beginPropertyProject(plot.id, this.company.active.useId);
            else this.showUsePicker(plot);
        });
    }

    showUsePicker(plot) {
        const modal = document.getElementById('market-modal');
        if (!modal) return;
        const uses = usesForPlot(plot).map((use) => `
            <button class="btn btn-primary use-btn" data-use="${use.id}">
                ${use.name}<br>
                <span>${use.minFloors} vån · pelare ${use.minColumnSpacing} m · ${estimateProject(plot, use).rentPerMonth.toLocaleString('sv-SE')} kr/mån</span>
            </button>
        `).join('');
        modal.innerHTML = `
            <div class="modal-content market-panel">
                <div class="card-header">
                    <h2>${plot.name}</h2>
                    <strong>${this.company.cash.toLocaleString('sv-SE')} kr</strong>
                </div>
                <p class="market-lead">Välj användning. Kraven styr våningar, pelaravstånd och stomme.</p>
                <div class="use-grid">${uses}</div>
            </div>
        `;
        modal.style.display = 'flex';
        modal.querySelectorAll('[data-use]').forEach((btn) => {
            btn.addEventListener('click', () => this.beginPropertyProject(plot.id, btn.dataset.use));
        });
    }

    beginPropertyProject(plotId, useId) {
        const alreadyChosen = this.company.active?.plotId === plotId && this.company.active?.useId === useId;
        const chosen = alreadyChosen
            ? { ok: true, plot: plotById(plotId), use: useById(useId) }
            : chooseUse(this.company, useId);
        if (!chosen.ok || !chosen.plot || !chosen.use) {
            this.showToast(chosen.reason || 'Välj användning först.');
            return;
        }
        const modal = document.getElementById('market-modal');
        if (modal) modal.style.display = 'none';
        this.developmentMode = true;
        this.isPaused = false;
        ensureRiskRoll(this.company, plotId);
        this.saveCompany();
        this.setDriveChrome(false);
        this.startLevel(levelFromProject(chosen.plot, chosen.use));
        if (this.company.active?.designed && this.company.active?.design) {
            this.assignProjectTeam({ silent: true });
        }
        this.showToast(`Projektera huset och ge uppdraget till projekteringsgruppen. Tidsfrist ${chosen.plot.deadlineDays} dagar.`);
        if (!alreadyChosen) this.events.emit('use_chosen', { plotId, useId });
    }

    clearDriveKeys() {
        this.driveKeys = { forward: false, back: false, left: false, right: false, brake: false };
    }

    resumeBuildFromMarket() {
        const modal = document.getElementById('market-modal');
        if (modal) modal.style.display = 'none';
        this.clearDriveKeys();
        this.setDriveChrome(false);
        this.isPaused = false;
        this.gameState = 'build';
    }

    enterCity() {
        if (this.showPendingReport()) return;
        const market = document.getElementById('market-modal');
        if (market) market.style.display = 'none';
        this.developmentMode = true;
        this.gameState = 'drive';
        this.isSandbox = false;
        this.sandboxLive = false;
        this.isPaused = false;
        this.campaignFromMarket = false;
        this.clearDriveKeys();
        const sandboxDrawer = document.getElementById('sandbox-drawer');
        if (sandboxDrawer) sandboxDrawer.style.display = 'none';
        const testHud = document.getElementById('test-hud');
        if (testHud) testHud.style.display = 'none';
        if (!this.company.car) this.company.car = createCar();
        this.setDriveChrome(true);
        this.cityView?.syncPlots(this.company.completed);
        this.updateNavigation();
        this.updateDriveHud();
        this.saveCompany();
        this.story?.begin();
        if (this.story?.failed || this.story?.engine?.state.finished) this.showToast('Kör mot tomten som står i rutan. WASD eller pilarna styr bilen.');
    }

    setDriveChrome(driving) {
        const toolbox = document.querySelector('.toolbox');
        const dock = document.querySelector('.bottom-dock');
        const brief = document.getElementById('byggherre-brief');
        const driveHud = document.getElementById('drive-hud');
        const buildControls = document.getElementById('build-controls');
        if (toolbox) toolbox.style.display = driving ? 'none' : '';
        if (dock) dock.style.display = driving ? 'none' : '';
        if (brief) brief.style.display = driving ? 'none' : '';
        const guide = document.getElementById('build-guide');
        if (guide) guide.hidden = driving;
        const projektering = document.getElementById('projektering');
        if (projektering) projektering.hidden = driving || !this.developmentMode;
        if (driveHud) driveHud.style.display = driving ? 'flex' : 'none';
        if (buildControls) buildControls.style.display = driving ? 'none' : 'flex';
        document.body.classList.toggle('drive-mode', driving);
        if (!driving) {
            this.setPlotMapOpen(false);
            this.renderRouteGuide();
        }
    }

    /** Startar vägvisning till en tomt. Samma tomt igen avslutar den. */
    navigateTo(plotId, { toggle = false } = {}) {
        const plot = plotById(plotId);
        if (!plot || this.gameState !== 'drive') return;
        if (toggle && this.navigation?.plotId === plotId) {
            this.stopNavigation();
            return;
        }
        if (hasArrived(this.company.car, plotId)) {
            this.navigation = null;
            this.showToast(`Du är redan vid ${plot.name}.`);
        } else {
            this.navigation = startNavigation(this.company.car, plotId);
            // Vägvisningsrutan bekräftar valet, så ingen extra notis behövs.
            if (this.navigation) {
                document.getElementById('toast')?.classList.remove('show');
                // På smala skärmar täcker kartan vägen och vägvisningen.
                if (window.matchMedia?.('(max-width: 640px) and (min-height: 421px)').matches) this.setPlotMapOpen(false);
            } else this.showToast(`Hittade ingen väg till ${plot.name}.`);
        }
        this.updateDriveHud();
    }

    stopNavigation() {
        if (!this.navigation) return;
        this.navigation = null;
        this.showToast('Vägvisningen är avslutad.');
        this.updateDriveHud();
    }

    updateNavigation() {
        if (!this.navigation) return;
        this.navigation = updateNavigation(this.navigation, this.company.car);
        if (!this.navigation.arrived) return;
        if (this.navigation.story || this.navigation.place) {
            this.navigation = null;
            return;
        }
        const plot = plotById(this.navigation.plotId);
        this.navigation = null;
        this.nearbyPlotId = plot.id;
        this.showToast(this.completedPlot(plot.id)
            ? `Du är framme vid ${plot.name}.`
            : `Du är framme vid ${plot.name}. Öppna tomten för att fortsätta.`);
    }

    syncRouteView() {
        this.routeView?.sync(this.navigation);
    }

    renderRouteGuide() {
        const panel = document.getElementById('route-guide');
        if (!panel) return;
        const nav = this.gameState === 'drive' ? this.navigation : null;
        panel.hidden = !nav;
        document.body.classList.toggle('route-active', !!nav);
        if (!nav) return;
        const icon = document.getElementById('route-guide-icon');
        if (icon && icon.dataset.kind !== nav.maneuver.kind) {
            icon.dataset.kind = nav.maneuver.kind;
            icon.innerHTML = maneuverIcon(nav.maneuver.kind);
        }
        const step = document.getElementById('route-guide-step');
        if (step && step.textContent !== nav.maneuver.text) step.textContent = nav.maneuver.text;
        const goal = document.getElementById('route-guide-goal');
        const goalText = `${nav.place?.name || plotById(nav.plotId)?.name || nav.plotId} · ${formatDistance(nav.remaining)} kvar`;
        if (goal && goal.textContent !== goalText) goal.textContent = goalText;
    }

    setPlotMapOpen(open) {
        const wasOpen = this.plotMapOpen;
        this.plotMapOpen = !!open && this.gameState === 'drive';
        if (this.plotMapOpen && !wasOpen) this.events?.emit('map_opened');
        const panel = document.getElementById('plot-map');
        const button = document.getElementById('drive-map-btn');
        if (panel) panel.hidden = !this.plotMapOpen;
        if (button) button.innerText = this.plotMapOpen ? 'Stäng karta' : 'Karta';
        document.body.classList.toggle('plot-map-open', this.plotMapOpen);
        this.syncDriveOverlaySpace();
        if (this.plotMapOpen) this.renderPlotMap();
    }

    syncDriveOverlaySpace() {
        const hud = document.getElementById('drive-hud');
        if (!this.plotMapOpen || !hud || hud.style.display === 'none') {
            document.documentElement.style.removeProperty('--drive-hud-space');
            document.documentElement.style.removeProperty('--drive-toast-space');
            return;
        }
        const top = hud.getBoundingClientRect().top;
        const space = Math.max(120, Math.ceil(window.innerHeight - top + 10));
        document.documentElement.style.setProperty('--drive-hud-space', `${space}px`);
        const toast = document.getElementById('toast');
        const toastSpace = toast?.classList.contains('show')
            ? Math.ceil(toast.getBoundingClientRect().height + 16)
            : 0;
        document.documentElement.style.setProperty('--drive-toast-space', `${toastSpace}px`);
    }

    togglePlotMap() {
        if (this.gameState !== 'drive') return;
        this.setPlotMapOpen(!this.plotMapOpen);
    }

    renderPlotMap() {
        if (!this.plotMapOpen) return;
        drawPlotMap(document.getElementById('plot-map-canvas'), this.company, this.navigation);
        const legend = document.getElementById('plot-map-legend');
        if (!legend) return;
        const entries = plotMapEntries(this.company);
        const target = this.navigation?.plotId || '';
        // Bygg bara om listan när något ändras, annars tappas klick mellan bildrutorna.
        const signature = `${target}|${entries.map((e) => `${e.id}:${e.status}:${e.cost}:${e.affordable}`).join(',')}`;
        if (legend.dataset.signature === signature) return;
        legend.dataset.signature = signature;
        const focused = legend.contains(document.activeElement) ? document.activeElement.dataset.route : null;
        legend.innerHTML = entries.map((entry) => {
            const active = entry.id === target;
            const price = entry.status === 'ledig'
                ? `<span class="plot-map-price ${entry.affordable ? '' : 'short'}" title="${entry.affordable ? 'Pris inklusive avtal' : 'Kassan räcker inte'}">${shortPrice(entry.cost)}</span>`
                : '';
            const action = active ? `Avsluta vägvisning till ${entry.name}` : `Visa vägen till ${entry.name}`;
            return `<li><button type="button" data-route="${entry.id}" aria-pressed="${active}" title="${action}">`
                + `<span class="plot-map-name">${entry.name}</span>${price}<span class="${entry.status}">${entry.label}</span></button></li>`;
        }).join('');
        if (focused) legend.querySelector(`[data-route="${focused}"]`)?.focus();
    }

    updateDrive(dt) {
        if (this.gameState !== 'drive' || this.isPaused || this.story?.holdsCar) return;
        this.company.car = stepCar(this.company.car || createCar(), driveInputFromKeys(this.driveKeys), dt);
        const near = nearestPlot(this.company.car.x, this.company.car.z);
        this.nearbyPlotId = near?.id || null;
        this.updateNavigation();
        this.tickRent(dt);
        this.updateDriveHud();
    }

    tickRent(dt) {
        if (!rentRuns({ gameState: this.gameState, developmentMode: this.developmentMode, paused: this.isPaused || !!this.story?.holds, hidden: document.hidden })) return;
        collectRent(this.company, dt);
        this.rentSaveTimer += dt;
        if (this.rentSaveTimer >= 4) {
            this.rentSaveTimer = 0;
            this.saveCompany();
        }
    }

    frameCost(cost) {
        const project = this.currentLevel?.development;
        return this.developmentMode && project ? scaledFrameCost(plotById(project.plotId), useById(project.useId), cost) : cost;
    }

    completedPlot(plotId) {
        return this.company.completed.find((item) => item.plotId === plotId) || null;
    }

    updateDriveHud() {
        const speedEl = document.getElementById('drive-speed');
        const placeEl = document.getElementById('drive-place');
        const actionBtn = document.getElementById('drive-plot-btn');
        if (speedEl) speedEl.innerText = `${Math.round(Math.abs(this.company.car?.speed || 0) * 3.6)} km/h`;
        const plot = this.nearbyPlotId ? plotById(this.nearbyPlotId) : null;
        const guide = this.company.car
            ? plotGuide(this.company.car.x, this.company.car.z, this.company.car.heading)
            : null;
        const done = plot ? this.completedPlot(plot.id) : null;
        const rentRate = toPerMonth(portfolioRentPerSecond(this.company));
        const debt = Math.ceil(this.company.debt || 0);
        if (placeEl) {
            const landmark = this.company.car ? nearestLandmark(this.company.car.x, this.company.car.z) : null;
            if (plot && done) {
                const use = useById(done.useId);
                const noun = use ? use.name.toLowerCase() : 'hus';
                const ready = done.useId === 'villa' ? 'färdig' : 'färdigt';
                placeEl.innerText = `${plot.name} · ${ready} ${noun}`;
            } else if (plot) {
                placeEl.innerText = `${plot.name} · ${plot.zone === 'city' ? 'riven stadstomt' : 'exploateringsområde'}`;
            } else if (this.navigation) {
                placeEl.innerText = landmark ? landmark.name : 'Följ vägvisningen';
            } else if (guide) {
                const guided = plotById(guide.id);
                const guidedDone = this.completedPlot(guide.id);
                const meters = Math.round(guide.distance);
                const status = guidedDone ? 'färdigt hus' : (guide.zone === 'city' ? 'tomt' : 'exploatering');
                placeEl.innerText = `${guided?.name || guide.id} · ${status} · ${meters} m ${guide.steer}, ${guide.compass}`;
            } else {
                placeEl.innerText = landmark ? landmark.name : 'Kör på stadens gator';
            }
        }
        const rentEl = document.getElementById('drive-rent');
        if (rentEl) {
            rentEl.innerText = [
                rentRate > 0 ? `Hyra ${rentRate.toLocaleString('sv-SE')} kr/mån` : '',
                debt > 0 ? `Skuld ${debt.toLocaleString('sv-SE')} kr` : ''
            ].filter(Boolean).join(' · ');
            rentEl.style.display = rentRate > 0 || debt > 0 ? '' : 'none';
        }
        if (actionBtn) {
            const canOpen = !!plot && !done;
            actionBtn.style.display = canOpen ? 'inline-flex' : 'none';
            actionBtn.innerText = plot ? `${this.company.ownedPlotIds.includes(plot.id) ? 'Öppna' : 'Titta på'} ${plot.name}` : 'Öppna tomt';
        }
        const levelNameEl = document.getElementById('hud-level-name');
        if (levelNameEl) levelNameEl.innerText = 'Staden';
        const budgetEl = document.getElementById('hud-budget');
        if (budgetEl) budgetEl.innerText = `${this.company.cash.toLocaleString('sv-SE')} kr`;
        this.renderRouteGuide();
        this.renderPlotMap();
        this.syncDriveOverlaySpace();
    }

    openNearbyPlot() {
        if (!this.nearbyPlotId) {
            this.showToast('Kör närmare en tomt.');
            return;
        }
        if (this.story?.deferOpen(this.nearbyPlotId, () => this.openNearbyPlot())) return;
        if (this.completedPlot(this.nearbyPlotId)) {
            this.showToast('Huset står redan på tomten.');
            return;
        }
        this.isPaused = true;
        this.buyAndChooseUse(this.nearbyPlotId);
        const modal = document.getElementById('market-modal');
        if (modal && modal.style.display === 'none') this.isPaused = false;
    }

    orderSelectedMaterial(materialKey) {
        const result = orderMaterial(this.company, materialKey);
        if (!result.ok) {
            this.showToast(result.reason);
            return;
        }
        this.updateMaterialPalette();
        this.updateHUD();
        this.saveCompany();
        this.showToast(result.already
            ? 'Materialet är redan beställt.'
            : `Material beställt. Används det kostar ledtiden ${result.leadDays} ${result.leadDays === 1 ? 'dag' : 'dagar'}.`);
    }

    startLevel(index) {
        if (this.showPendingReport()) return;
        if (index && typeof index === 'object') {
            this.isSandbox = false;
            this.currentLevel = index;
            this.currentLevelIndex = -1;
        } else if (index === 'sandbox') {
            this.isSandbox = true;
            this.developmentMode = false;
            this.currentLevel = SANDBOX_LEVEL;
        } else {
            this.developmentMode = false;
            this.campaignFromMarket = false;
            this.company.active = null;
            this.isSandbox = false;
            this.currentLevelIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
            this.currentLevel = LEVELS[this.currentLevelIndex];
        }

        this.gameState = 'build';
        this.sandboxLive = false;
        this.clearDriveKeys();
        this.setDriveChrome(false);
        this.facadeProgress = 0;
        this.claddingHoldTimer = 0;
        this.claddingRooms = [];
        this.lastFacadeMountIndex = -1;
        this.viewTilt = 0;
        this.viewTiltTarget = 0;
        this.hammurabiStamped = false;
        this.isPaused = false;
        const hammurabiModal = document.getElementById('hammurabi-modal');
        if (hammurabiModal) hammurabiModal.style.display = 'none';
        this.physics.reset();
        this.environment.reset();
        this.audio.updateWind(0);
        this.audio.updateEarthquake(0);

        const terrain = new TerrainEngine(this.currentLevel.ground || {});
        this.physics.terrain = terrain;
        this.environment.terrain = terrain;
        terrain.onTunnelCollapse = (tunnel) => {
            this.audio.playCrack('concrete_cast');
            this.showToast(`Bergtaket över ${tunnel.name || 'tunneln'} rasade under huslasten!`);
        };

        const anchors = buildAnchorNodes(terrain, this.currentLevel.ground || {});
        for (const n of anchors) {
            const node = this.physics.addNode(n.x, n.y, n.fixed, n.soil);
            node.isBedrockPinned = n.isBedrock || false;
            node.initialBedrockPinned = node.isBedrockPinned;
            node.isGroundAnchor = true;
        }

        // Visa hela tomten, klyftor, vatten, sprickor och tunnlar
        this.ui.fitOverview();

        // Visa/dölj sandlådekontroller
        const sandboxDrawer = document.getElementById('sandbox-drawer');
        if (sandboxDrawer) {
            sandboxDrawer.style.display = this.isSandbox ? 'flex' : 'none';
        }
        if (this.isSandbox) this.applySandboxDisasters();
        const testHud = document.getElementById('test-hud');
        if (testHud) {
            testHud.style.display = 'none';
        }

        this.updateMaterialPalette();
        if (this.developmentMode) this.syncConstructionDays();
        this.updateHUD();
        this.ui.saveState();
        const t = this.physics.terrain;
        const geo = [];
        if (t?.tunnels.length) geo.push('bergstunnel');
        if (t?.ravines.length) geo.push('klyfta');
        if (t?.cracks.length) geo.push('spricka');
        this.updateByggherreBrief();
        this.showToast(geo.length
            ? `Byggherre · ${this.currentLevel.name} · ${geo.join(', ')} – kontrollera bergtäckning`
            : `Byggherreuppdrag: ${this.currentLevel.name}`);
    }

    updateByggherreBrief() {
        const brief = byggherreBrief(this.currentLevel);
        const roleEl = document.getElementById('hud-role');
        const goalEl = document.getElementById('hud-brief-goal');
        const scenarioEl = document.getElementById('hud-brief-scenario');
        if (roleEl) roleEl.innerText = brief.role;
        if (goalEl) {
            const plot = this.developmentMode ? plotById(this.company.active?.plotId) : null;
            const use = this.developmentMode ? useById(this.company.active?.useId) : null;
            goalEl.innerText = plot && use
                ? `${use.name}: minst ${use.minFloors} vån, pelare ${use.minColumnSpacing} m, bygglov ${plot.maxFloors} vån / ${plot.maxHeight} m`
                : brief.goal;
        }
        if (scenarioEl) scenarioEl.innerText = brief.scenario ? `Lastfall: ${brief.scenario}` : '';
    }

    updateMaterialPalette() {
        const container = document.getElementById('material-list');
        if (!container) return;

        container.innerHTML = '';
        const allowed = this.currentLevel.allowedMaterials || [];
        const tool = this.ui.activeTool;
        const keys = allowed.filter((key) => this._materialMatchesTool(key, tool));

        // I fastighetsläget syns alla material så de kan beställas innan bygget.
        const paletteKeys = this.developmentMode
            ? allowed.filter((k) => MATERIALS[k])
            : (keys.length ? keys : allowed.filter((k) => MATERIALS[k]));

        for (const key of paletteKeys) {
            const mat = MATERIALS[key];
            if (!mat) continue;

            const card = document.createElement('div');
            card.className = `mat-card ${this.ui.selectedMaterial === key ? 'active' : ''}`;
            card.dataset.material = key;

            const ready = !this.developmentMode || this.materialIsReady(key);
            card.innerHTML = `
                <div class="mat-badge" style="background-color: ${mat.color}; border: 1px solid ${mat.borderColor}"></div>
                <div class="mat-info">
                    <span class="mat-name">${mat.shortName}</span>
                    <span class="mat-cost">${ready ? `${mat.costPerMeter.toLocaleString('sv-SE')} kr/m` : 'Beställ'}</span>
                </div>
            `;

            card.addEventListener('click', () => {
                this.audio.init();
                this.audio.playClick();
                if (this.developmentMode && !this.materialIsReady(key)) {
                    this.orderSelectedMaterial(key);
                    return;
                }
                if (mat.isPile) this.ui.activeTool = 'pile';
                else if (mat.isColumn) this.ui.activeTool = 'column';
                else if (mat.isStrut) this.ui.activeTool = 'strut';
                else if (mat.isFoundation) this.ui.activeTool = 'foundation';
                else this.ui.activeTool = 'build';
                document.querySelectorAll('.tool-btn').forEach((btn) => btn.classList.remove('active'));
                document.getElementById(`tool-${this.ui.activeTool}`)?.classList.add('active');
                this.ui.selectedMaterial = key;
                document.querySelectorAll('.mat-card').forEach(c => c.classList.remove('active'));
                card.classList.add('active');
            });

            container.appendChild(card);
        }

        // Välj första om nuvarande material inte finns i paletten
        if (paletteKeys.length && !paletteKeys.includes(this.ui.selectedMaterial)) {
            this.ui.selectedMaterial = paletteKeys[0];
            const first = container.querySelector('.mat-card');
            if (first) first.classList.add('active');
        }
    }

    _materialMatchesTool(key, tool) {
        const mat = MATERIALS[key];
        if (!mat) return false;
        switch (tool) {
            case 'pile':
                return !!mat.isPile;
            case 'column':
                return !!mat.isColumn;
            case 'strut':
                return !!mat.isStrut;
            case 'tension':
                return !!mat.isTensionOnly && !mat.isPretension;
            case 'cable':
                return !!mat.isPretension;
            case 'foundation':
                return !!mat.isFoundation && !mat.isPile;
            case 'build':
                return !mat.isPile && !mat.isStrut && !mat.isColumn && !mat.isTensionOnly && !mat.isFoundation;
            default:
                return true;
        }
    }

    startTest() {
        if (this.physics.members.length === 0) {
            this.showToast('Du måste bygga en konstruktion innan du testar!');
            return;
        }
        if (this.developmentMode) {
            const plot = plotById(this.company.active?.plotId);
            const use = useById(this.company.active?.useId);
            if (!plot || !use) {
                this.showToast('Välj tomt och användning innan invigningen.');
                return;
            }
            const check = checkDevelopmentConstraints(plot, use, this.physics.stats, this.physics.members);
            if (!check.ok) {
                this.showToast(check.reasons[0]);
                return;
            }
            this.syncConstructionDays();
        }

        this.audio.init();
        this.audio.resume();
        this.audio.playClick();

        // Myndighetsintyg enligt Hammurabi måste stämplas innan simuleringen
        this.showHammurabiOath();
    }

    showHammurabiOath() {
        this.gameState = 'oath';
        this.hammurabiStamped = false;
        this.isPaused = true;

        const modal = document.getElementById('hammurabi-modal');
        if (!modal) {
            this.beginCladdingPhase();
            return;
        }

        const lvl = this.currentLevel;
        const height = this.physics.stats.buildingHeight;
        const cost = this.frameCost(this.physics.stats.totalCost);

        modal.innerHTML = `
            <div class="modal-content hammurabi-scroll" role="dialog" aria-labelledby="hammurabi-title">
                <div class="hammurabi-crest">𒀭</div>
                <header class="hammurabi-header">
                    <p class="hammurabi-eyebrow">Till myndigheterna</p>
                    <h2 id="hammurabi-title">Intyg enligt Hammurabis byggregler</h2>
                    <p class="hammurabi-project">${lvl?.name || 'Byggprojekt'} · ${height} m · ${cost.toLocaleString('sv-SE')} kr</p>
                </header>

                <section class="hammurabi-body">
                    <p class="hammurabi-lead">
                        Innan invigningen får fortsätta ska byggherren intyga att konstruktionen
                        uppfyller Hammurabis byggregler.
                    </p>
                    <figure class="hammurabi-figure">
                        <img class="hammurabi-code-img" src="img/hammurabi-lagen.png"
                            alt="Kilskrift ur Hammurabis lag (Codex Hammurabi)" loading="lazy" />
                        <figcaption class="hammurabi-figcaption">
                            228–240 §§, bestämmelser för byggmästare och skeppsbyggare;
                        </figcaption>
                    </figure>
                    <blockquote class="hammurabi-law">
                        <span class="hammurabi-law-label">Paragraf 229</span>
                        <p>
                            Om ett hus rasar och ägaren dör, ska byggmästaren avrättas.
                        </p>
                    </blockquote>
                    <p class="hammurabi-affirm">
                        Jag intygar härmed att byggnaden är uppförd enligt dessa regler
                        och att den kommer att hålla.
                    </p>
                </section>

                <section class="hammurabi-stamp-section">
                    <p class="hammurabi-stamp-hint" id="hammurabi-stamp-hint">
                        Sätt din stämpel längst ned på dokumentet
                    </p>
                    <div class="hammurabi-stamp-row">
                        <button type="button" class="hammurabi-seal-btn" id="hammurabi-seal-btn" title="Din stämpel">
                            <span class="seal-face">𒈗</span>
                            <span class="seal-caption">Din stämpel</span>
                        </button>
                        <button type="button" class="hammurabi-stamp-pad" id="hammurabi-stamp-pad" aria-label="Stämpelyta">
                            <span class="stamp-pad-guide">Stämpla här</span>
                            <span class="stamp-impression" id="hammurabi-impression">
                                <span class="seal-face">𒈗</span>
                                <span class="stamp-date">Intygat</span>
                            </span>
                        </button>
                    </div>
                </section>

                <div class="hammurabi-actions">
                    <button type="button" class="btn btn-secondary" id="hammurabi-cancel-btn">Avbryt</button>
                    <button type="button" class="btn btn-primary" id="hammurabi-submit-btn" disabled>
                        Lämna in intyg &amp; invig
                    </button>
                </div>
            </div>
        `;

        modal.style.display = 'flex';
        this.emitProject('oath_opened');

        const sealBtn = document.getElementById('hammurabi-seal-btn');
        const pad = document.getElementById('hammurabi-stamp-pad');
        const hint = document.getElementById('hammurabi-stamp-hint');
        const submitBtn = document.getElementById('hammurabi-submit-btn');
        const cancelBtn = document.getElementById('hammurabi-cancel-btn');

        const applyStamp = () => {
            if (this.hammurabiStamped) return;
            this.hammurabiStamped = true;
            this.audio.playStamp();
            pad.classList.add('stamped');
            sealBtn.classList.add('used');
            if (hint) hint.textContent = 'Stämpeln är satt — lämna in intyget för att fortsätta';
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.classList.add('ready');
            }
        };

        if (pad) pad.addEventListener('click', applyStamp);
        if (sealBtn) sealBtn.addEventListener('click', applyStamp);
        if (submitBtn) {
            submitBtn.addEventListener('click', () => this.submitHammurabiOath());
        }
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => this.cancelHammurabiOath());
        }
    }

    submitHammurabiOath() {
        if (!this.hammurabiStamped) {
            this.showToast('Du måste sätta din stämpel på dokumentet först.');
            return;
        }
        const modal = document.getElementById('hammurabi-modal');
        if (modal) modal.style.display = 'none';
        this.isPaused = false;
        this.audio.playClick();
        this.emitProject('oath_submitted');
        this.beginCladdingPhase();
    }

    cancelHammurabiOath() {
        const modal = document.getElementById('hammurabi-modal');
        if (modal) modal.style.display = 'none';
        this.hammurabiStamped = false;
        this.isPaused = false;
        this.gameState = 'build';
        this.audio.playClick();
        this.showToast('Intyget avbröts — åter i byggläge.');
        this.emitProject('oath_cancelled');
    }

    emitProject(type, payload = {}) {
        const project = this.developmentMode ? this.currentLevel?.development : null;
        if (project) this.events.emit(type, { ...project, ...payload });
    }

    beginCladdingPhase() {
        this.physics.resetToBlueprint();
        if (this.physics.terrain) this.physics.terrain.resetRuntime();

        // Fasaderna monteras och klär in stommen innan lasterna påförs.
        const facadeStyle = this.resolveFacadeStyle();
        this.claddingRooms = this.physics.getFacadeBays(facadeStyle).map(room => ({
            ...room,
            style: facadeStyle
        }));
        this.facadeProgress = 0;
        this.claddingHoldTimer = 0;
        this.lastFacadeMountIndex = -1;
        this.viewTilt = 0;
        this.viewTiltTarget = 0;
        // Tydlig montagefas: minst ~3.5 s så spelaren hinner se fasaderna innan last
        this.claddingDuration = Math.max(3.5, Math.min(6.5, 2.8 + this.claddingRooms.length * 0.45));
        this.gameState = 'cladding';
        this.testTimer = 0;
        const scenario = this.currentLevel.testScenario;
        this.testDuration = scenario.duration;

        // Inga katastroflaster under fasadmontage
        this.environment.setDisasterLevels({
            wind: 0,
            rain: 0,
            earthquake: 0,
            landslide: false
        });
        this.audio.updateWind(0);
        this.audio.updateEarthquake(0);

        const buildEl = document.getElementById('build-controls');
        const testEl = document.getElementById('test-controls');
        if (buildEl) buildEl.style.display = 'none';
        if (testEl) testEl.style.display = 'flex';
        const testHud = document.getElementById('test-hud');
        if (testHud) testHud.style.display = 'flex';

        this.showToast(this.claddingRooms.length
            ? 'Monterar fasader som klär in stommen...'
            : 'Stommen saknar slutna fack – lasterna påförs direkt.');

        if (!this.claddingRooms.length) {
            this.beginLoadPhase();
        }
    }

    resolveFacadeStyle() {
        return facadeStyleForLevel(this.currentLevel);
    }

    beginLoadPhase() {
        const scenario = this.currentLevel.testScenario;
        // Grundlägg bärande basnoder på fast mark innan lasterna påförs, så att
        // en byggnad som står på fast jord/berg inte glider eller välter i väg.
        this.physics.foundGroundContactNodes();
        const project = this.developmentMode ? this.currentLevel.development : null;
        this.interimTest = project ? startInterimTest(this.physics, plotById(project.plotId), useById(project.useId)) : null;
        this.facadeProgress = 1;
        this.gameState = 'test';
        this.testTimer = 0;
        this.attemptId = newAttemptId();
        this.viewTiltTarget = 1; // Vrid upp byggnaden till 2.5D-vy under laster
        this.viewTilt = Math.max(this.viewTilt, 0.15); // Börja tippa direkt när lasterna kommer
        this.environment.setDisasterLevels({
            wind: scenario.wind,
            rain: scenario.rain,
            earthquake: scenario.earthquake,
            landslide: scenario.landslide
        });
        this.audio.updateWind(scenario.wind);
        this.audio.updateEarthquake(scenario.earthquake);
        this.showToast(`Lasterna påförs: ${scenario.name}!`);
        this.emitProject('load_test_started');
    }

    /** Mjuka upp tilt under lastfas (0 = 2D, 1 = full 2.5D). */
    updateViewTilt(dt) {
        const target = (this.gameState === 'test' || this.gameState === 'report')
            ? this.viewTiltTarget
            : 0;
        if (this.gameState !== 'test' && this.gameState !== 'report') {
            this.viewTiltTarget = 0;
        }
        const speed = target > this.viewTilt ? 2.8 : 3.5;
        const delta = target - this.viewTilt;
        if (Math.abs(delta) < 0.001) {
            this.viewTilt = target;
            return;
        }
        this.viewTilt += Math.sign(delta) * Math.min(Math.abs(delta), speed * dt);
    }

    updateCladding(dt) {
        if (this.gameState !== 'cladding') return;

        if (this.facadeProgress < 1) {
            this.facadeProgress = Math.min(1, this.facadeProgress + dt / this.claddingDuration);

            const rooms = this.claddingRooms;
            if (rooms.length) {
                const mountIndex = Math.min(
                    rooms.length - 1,
                    Math.floor(this.facadeProgress * rooms.length)
                );
                if (mountIndex > this.lastFacadeMountIndex) {
                    this.lastFacadeMountIndex = mountIndex;
                    this.audio.playFacadeMount(rooms[mountIndex]?.style || 'glass');
                }
            }
            return;
        }

        // Kort paus med färdig fasad innan lasterna påförs
        this.claddingHoldTimer += dt;
        if (this.claddingHoldTimer >= this.claddingHoldDuration) {
            this.beginLoadPhase();
        }
    }

    stopTest(returnToBuild = true) {
        if (this.showPendingReport()) return;
        this.interimTest = null;
        this.environment.reset();
        this.audio.updateWind(0);
        this.audio.updateEarthquake(0);
        this.facadeProgress = 0;
        this.claddingHoldTimer = 0;
        this.claddingRooms = [];
        this.lastFacadeMountIndex = -1;
        this.viewTilt = 0;
        this.viewTiltTarget = 0;
        this.hammurabiStamped = false;
        this.isPaused = false;

        const hammurabiModal = document.getElementById('hammurabi-modal');
        if (hammurabiModal) hammurabiModal.style.display = 'none';

        const testHud = document.getElementById('test-hud');
        if (testHud) testHud.style.display = 'none';

        this.physics.resetToBlueprint();
        if (this.physics.terrain) this.physics.terrain.resetRuntime();

        if (returnToBuild) {
            this.gameState = 'build';
            const buildEl = document.getElementById('build-controls');
            const testEl = document.getElementById('test-controls');
            if (buildEl) buildEl.style.display = 'flex';
            if (testEl) testEl.style.display = 'none';
            this.showToast('Återgick till byggläge.');
            if (this.isSandbox) {
                this.sandboxLive = false;
                this.applySandboxDisasters({ silent: true });
            }
        }
    }

    finishTest() {
        if (this.showPendingReport()) return;
        if (this.developmentMode && this.currentLevel?.development && !this.company.active) return;
        this.gameState = 'report';
        this.environment.reset();
        this.audio.updateWind(0);
        this.audio.updateEarthquake(0);

        const testHud = document.getElementById('test-hud');
        if (testHud) testHud.style.display = 'none';

        const stats = this.interimTest ? interimResult(this.physics) : this.physics.stats;
        this.interimTest = null;
        const lvl = this.currentLevel;
        if (this.developmentMode && plotById(this.company.active?.plotId) && useById(this.company.active?.useId)) {
            this.finishDevelopment(stats);
            return;
        }
        const remainingBudget = lvl.budget - stats.totalCost;
        const heightReached = stats.buildingHeight >= lvl.targetHeight;
        const noCollapse = stats.brokenMembersCount === 0;
        const stressOk = stats.maxStressRatio <= (lvl.starThresholds ? lvl.starThresholds.maxStressAllowed : 0.95);
        const isPassed = heightReached && noCollapse && stressOk && remainingBudget >= 0;

        let stars = 0;
        if (isPassed) {
            if (remainingBudget >= lvl.starThresholds.stars3_budget && stats.maxStressRatio < 0.75) {
                stars = 3;
            } else if (remainingBudget >= lvl.starThresholds.stars2_budget) {
                stars = 2;
            } else {
                stars = 1;
            }

            // Spara framsteg
            this.userProgress.completedLevels[lvl.id] = true;
            this.userProgress.stars[lvl.id] = Math.max(this.userProgress.stars[lvl.id] || 0, stars);
            this.saveUserProgress();

            this.audio.playVictory();
        } else {
            this.audio.playAlarm();
        }

        this.showInspectionReport(isPassed, stars, remainingBudget);
    }

    finishDevelopment(stats) {
        const settlement = settleActiveProject(this.company, {
            stats,
            members: this.physics.members,
            id: this.attemptId || newAttemptId()
        });
        if (!settlement) return;
        this.saveCompany();
        if (settlement.result.ok) {
            this.audio.playVictory();
            this.cityView?.syncPlots(this.company.completed);
        } else {
            this.audio.playAlarm();
        }
        this.events.emit('project_settled', { plotId: settlement.plotId, useId: settlement.useId, result: settlement.result });
        this.saveCompany();
        this.showPendingReport();
    }

    /** Visar den frysta rapporten tills spelaren har valt. */
    showPendingReport() {
        const settlement = pendingSettlement(this.company);
        if (!settlement) return false;
        const modal = document.getElementById('report-modal');
        if (!modal) return false;
        for (const id of ['start-modal', 'market-modal', 'level-modal', 'hammurabi-modal']) {
            const other = document.getElementById(id);
            if (other) other.style.display = 'none';
        }
        this.developmentMode = true;
        this.gameState = 'report';
        if (this.story) this.story.wanted = true;
        this.clearDriveKeys();
        modal.innerHTML = reportMarkup(settlement, plotById(settlement.plotId), useById(settlement.useId), this.company.cash);
        modal.style.display = 'flex';
        document.getElementById('report-retry-btn')?.addEventListener('click', () => this.closeReport(settlement.id, 'retry'));
        document.getElementById('report-market-btn')?.addEventListener('click', () => this.closeReport(settlement.id, 'close'));
        return true;
    }

    closeReport(id, action) {
        const settlement = resolveSettlement(this.company, id, action);
        if (!settlement) return;
        this.events.emit('report_closed', { plotId: settlement.plotId, useId: settlement.useId, ok: settlement.result.ok, action });
        const modal = document.getElementById('report-modal');
        if (modal) modal.style.display = 'none';
        if (action === 'retry') {
            this.saveCompany();
            // Efter en omladdning finns ingen stomme i minnet, så projektet öppnas på nytt.
            if (this.currentLevel?.development?.plotId === settlement.plotId) this.stopTest(true);
            else this.beginPropertyProject(settlement.plotId, settlement.useId);
            return;
        }
        this.stopTest(false);
        const site = plotSite(settlement.plotId);
        if (site) this.company.car = createCar({ x: site.x, z: site.z, heading: 0 });
        this.saveCompany();
        this.enterCity();
    }

    showInspectionReport(isPassed, stars, remainingBudget) {
        const modal = document.getElementById('report-modal');
        if (!modal) return;

        const stats = this.physics.stats;
        const lvl = this.currentLevel;

        let comment = '';
        if (isPassed) {
            if (stars === 3) {
                comment = '⭐⭐⭐ Mästerlig ingenjörskonst! Byggnaden uppvisade exceptionell styvhet, perfekt bärförmåga och låg materialkostnad.';
            } else if (stars === 2) {
                comment = '⭐⭐ Mycket stabil konstruktion! Den stod emot alla laster med god säkerhetsmarginal.';
            } else {
                comment = '⭐ Godkänd besiktning! Byggnaden höll ihop, men spänningsnivåerna var nära gränsvärdet eller budgeten var stram.';
            }
        } else {
            if (stats.buildingHeight < lvl.targetHeight) {
                comment = `❌ Bygghöjden nådde inte kravet på ${lvl.targetHeight} meter (nådde ${stats.buildingHeight}m).`;
            } else if (stats.brokenMembersCount > 0) {
                comment = `❌ Konstruktionen havererade! ${stats.brokenMembersCount} bärverkselement knäcktes eller bröts av. Förstärk med kryss-strävor eller starkare pelare.`;
            } else if (remainingBudget < 0) {
                comment = `❌ Budgetöverskridande! Konstruktionen kostade ${Math.abs(remainingBudget).toLocaleString('sv-SE')} kr för mycket.`;
            } else {
                comment = '❌ Spänningarna i bärverket överskred säkerhetskravet.';
            }
        }

        modal.innerHTML = `
            <div class="modal-content">
                <div class="report-header ${isPassed ? 'success' : 'fail'}">
                    <h2>${isPassed ? '✅ BESIKTNING GODKÄND FÖR BYGGHERREN' : '⚠️ BESIKTNING UNDERKÄND'}</h2>
                    <div class="stars-container">
                        ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}
                    </div>
                </div>
                <div class="report-body">
                    <p class="engineer-comment">${comment}</p>
                    <div class="report-stats">
                        <div class="report-row"><span>Uppnådd Höjd:</span> <strong>${stats.buildingHeight} m (Mål: ${lvl.targetHeight}m)</strong></div>
                        <div class="report-row"><span>Max Toppsvaj:</span> <strong>${stats.maxTopSway} m</strong></div>
                        <div class="report-row"><span>Högsta Spänningsutnyttjande:</span> <strong>${Math.round(stats.maxStressRatio * 100)}%</strong></div>
                        <div class="report-row"><span>Knäckta/Skadade Element:</span> <strong>${stats.brokenMembersCount} st</strong></div>
                        <div class="report-row"><span>Total Byggkostnad:</span> <strong>${stats.totalCost.toLocaleString('sv-SE')} kr</strong></div>
                        <div class="report-row"><span>Kvarvarande Budget:</span> <strong style="color: ${remainingBudget >= 0 ? '#34D399' : '#F87171'}">${remainingBudget.toLocaleString('sv-SE')} kr</strong></div>
                    </div>
                </div>
                <div class="report-actions">
                    <button class="btn btn-secondary" id="report-retry-btn">🛠️ Förbättra Konstruktionen</button>
                    ${isPassed && this.currentLevelIndex < LEVELS.length - 1 ? '<button class="btn btn-primary" id="report-next-btn">🚀 Nästa Nivå</button>' : ''}
                </div>
            </div>
        `;

        modal.style.display = 'flex';

        document.getElementById('report-retry-btn').addEventListener('click', () => {
            modal.style.display = 'none';
            this.stopTest(true);
        });

        const nextBtn = document.getElementById('report-next-btn');
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                modal.style.display = 'none';
                this.stopTest(false);
                this.startLevel(this.currentLevelIndex + 1);
            });
        }
    }

    startLoop() {
        const loop = (timestamp) => {
            const elapsed = Math.max(0, (timestamp - this.lastFrameTime) / 1000);
            const dt = Math.min(0.05, elapsed);
            this.lastFrameTime = timestamp;
            this.story?.tick(Math.min(0.25, elapsed));
            this.driveHud?.tick(Math.min(0.25, elapsed));

            if (!this.isPaused && !this.story?.holds) {
                if (this.gameState !== 'drive' && this.currentLevel?.development) this.tickRent(dt);
                if (this.gameState === 'drive') {
                    this.updateDrive(dt);
                } else if (this.gameState === 'cladding') {
                    // Fasadmontage: stommen står stilla medan fasaderna monteras
                    this.physics.calculateStats();
                    this.updateCladding(dt);
                } else if (physicsRunsInState(this.gameState, this.sandboxLive, this.ui?.isInteracting)) {
                    if (this.interimTest && this.gameState === 'test') stepInterimTest(this.interimTest, this.physics, this.testTimer + dt);
                    else this.physics.step(dt, this.environment);
                    this.environment.update(dt);

                    if (this.gameState === 'test') {
                        this.testTimer += dt;
                        if (this.testTimer >= this.testDuration) {
                            this.finishTest();
                        }
                    }
                } else {
                    // I byggläge: Statisk ritningsvy (inga fallande balkar under pågående bygge!)
                    this.physics.calculateStats();
                    this.physics.updateDebris(dt);
                }
            }
            // Tilt animeras även vid paus så 2.5D-vyn alltid kan visas
            this.updateViewTilt(dt);

            // Rendera 3D-vy (eller 2D-fallback)
            this.ui.render();
            this.updateHUD();

            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    }

    updateHUD() {
        if (this.gameState === 'drive') {
            this.updateDriveHud();
            this.updateBuildGuide();
            return;
        }
        const stats = this.physics.stats;
        const lvl = this.currentLevel;
        if (!lvl) return;

        const heightEl = document.getElementById('hud-height');
        const budgetEl = document.getElementById('hud-budget');
        const stressEl = document.getElementById('hud-stress');
        const levelNameEl = document.getElementById('hud-level-name');
        const timerEl = document.getElementById('test-timer-val');
        const timerLabel = document.getElementById('test-hud-label');

        if (levelNameEl) levelNameEl.innerText = lvl.name;
        if (heightEl) heightEl.innerText = `${stats.buildingHeight}m / ${lvl.targetHeight}m`;
        
        const budgetLabel = document.getElementById('hud-budget-label');
        if (budgetLabel) budgetLabel.innerText = this.developmentMode ? 'Kassa' : 'Budget';
        if (budgetEl) {
            const rem = this.developmentMode
                ? (this.gameState === 'report' ? this.company.cash : this.company.cash - this.frameCost(stats.totalCost))
                : lvl.budget - stats.totalCost;
            budgetEl.innerText = `${rem.toLocaleString('sv-SE')} kr`;
            budgetEl.style.color = rem < 0 ? '#EF4444' : '#38BDF8';
        }
        const dayEl = document.getElementById('hud-days');
        if (dayEl) {
            const plot = this.developmentMode ? plotById(this.company.active?.plotId) : null;
            dayEl.innerText = plot
                ? `${this.company.active.daysUsed} / ${plot.deadlineDays}`
                : '–';
        }

        if (stressEl) {
            const pct = Math.min(100, Math.round(stats.maxStressRatio * 100));
            stressEl.innerText = `${pct}%`;
            stressEl.style.color = pct > 90 ? '#EF4444' : pct > 70 ? '#F59E0B' : '#34D399';
        }

        if (timerEl) {
            if (this.gameState === 'cladding') {
                const pct = Math.round(this.facadeProgress * 100);
                timerEl.innerText = `${pct}%`;
                if (timerLabel) timerLabel.innerText = '🏗️ Fasadmontage';
            } else if (this.gameState === 'test') {
                const timeLeft = Math.max(0, this.testDuration - this.testTimer).toFixed(1);
                timerEl.innerText = `${timeLeft}s`;
                if (timerLabel) timerLabel.innerText = '⏱️ Testtid Kvar';
            } else if (this.sandboxLive && this.isSandbox) {
                timerEl.innerText = 'LIVE';
                if (timerLabel) timerLabel.innerText = 'Katastroflabb';
            }
        }

        this.updateBuildGuide();
    }

    updateBuildGuide() {
        const panel = document.getElementById('build-guide');
        if (!panel) return;
        const startModal = document.getElementById('start-modal');
        const startOpen = startModal && startModal.style.display !== 'none';
        const show = this.gameState === 'build' && !startOpen;
        panel.hidden = !show;
        if (!show) {
            document.querySelectorAll('.guide-next').forEach((el) => el.classList.remove('guide-next'));
            const projektering = document.getElementById('projektering');
            if (projektering) projektering.hidden = true;
            return;
        }

        const plot = this.developmentMode ? plotById(this.company.active?.plotId) : null;
        const use = this.developmentMode ? useById(this.company.active?.useId) : null;
        const guideInput = {
            developmentMode: this.developmentMode,
            orderedMaterials: this.company.active?.orderedMaterials || [],
            members: this.physics.members,
            buildingHeight: this.physics.stats?.buildingHeight || 0,
            buildingDepth: this.physics.stats?.buildingDepth || 0,
            targetHeight: this.currentLevel?.targetHeight || 0,
            activeTool: this.ui?.activeTool,
            dragging: !!this.ui?.isInteracting,
            plot,
            use,
            surfaceY: (x) => this.physics.terrain ? this.physics.terrain.surfaceY(x) : 0,
            columnMaterial: use?.materials?.find((key) => MATERIALS[key]?.isColumn) || 'column_wood',
            beamMaterial: use?.materials?.find((key) => key === 'wood' || key === 'steel' || key === 'concrete_reinforced') || 'wood',
            columnLabel: MATERIALS[use?.materials?.find((key) => MATERIALS[key]?.isColumn) || 'column_wood']?.shortName || 'pelare',
            beamLabel: MATERIALS[use?.materials?.find((key) => key === 'wood' || key === 'steel' || key === 'concrete_reinforced') || 'wood']?.shortName || 'balkar',
            pileMaterial: use?.materials?.find((key) => MATERIALS[key]?.isPile) || 'pile_driven',
            strongMaterial: use?.materials?.find((key) => key === 'column_steel' || key === 'column_rc' || key === 'steel') || 'column_steel',
            strutMaterial: use?.materials?.find((key) => MATERIALS[key]?.isStrut) || this.currentLevel?.allowedMaterials?.find((key) => MATERIALS[key]?.isStrut) || 'strut_wood',
            minFloors: use?.minFloors || this.currentLevel?.minFloors || 0,
            testScenario: plot?.testScenario || this.currentLevel?.testScenario || null,
            ground: plot?.ground || this.currentLevel?.ground || null,
            maxStressAllowed: this.developmentMode
                ? 0.9
                : (this.currentLevel?.starThresholds?.maxStressAllowed ?? 0.95),
            design: this.company.active?.design || null,
            designed: !!this.company.active?.designed
        };
        const guide = interimGuide(buildGuide(guideInput), guideInput);
        this.renderProjektering();
        syncProjectControls(document.getElementById('projektering'), {
            plot,
            use,
            project: this.company.active,
            hasFrame: this.physics.members.length > 0,
            onChange: (on) => {
                this.saveCompany();
                this.showToast(on
                    ? 'Trafikanordningsplanen förebygger tillbud och betalas vid avräkningen.'
                    : 'Ingen trafikanordningsplan. Tillbud kan inträffa.');
            }
        });

        const howText = guide.how.join('\n');
        const signature = `${guide.id}|${guide.next}|${guide.recommendTool}|${guide.recommendMaterial}|${howText}`;
        if (panel.dataset.signature !== signature) {
            panel.dataset.signature = signature;
            const stepEl = document.getElementById('build-guide-step');
            const titleEl = document.getElementById('build-guide-title');
            const nextEl = document.getElementById('build-guide-next');
            const howEl = document.getElementById('build-guide-how');
            if (stepEl) stepEl.innerText = `Steg ${guide.step} av ${guide.total}`;
            if (titleEl) titleEl.innerText = guide.title;
            if (nextEl) nextEl.innerText = guide.next;
            if (howEl && howEl.dataset.how !== howText) {
                howEl.dataset.how = howText;
                howEl.innerHTML = guide.how.map((line) => `<li>${line}</li>`).join('');
            }
            panel.classList.toggle('ready', guide.ready);
        }

        document.querySelectorAll('.tool-btn').forEach((btn) => {
            btn.classList.toggle('guide-next', !!guide.recommendTool && btn.id === `tool-${guide.recommendTool}`);
        });
        document.querySelectorAll('.mat-card').forEach((card) => {
            card.classList.toggle('guide-next', !!guide.recommendMaterial && card.dataset.material === guide.recommendMaterial);
        });
    }

    ensureDesign() {
        const plot = plotById(this.company.active?.plotId);
        const use = useById(this.company.active?.useId);
        if (!plot || !use || !this.company.active) return null;
        if (!this.company.active.design) this.company.active.design = defaultDesign(plot, use);
        return this.company.active.design;
    }

    renderProjektering() {
        const panel = document.getElementById('projektering');
        if (!panel) return;
        const show = this.developmentMode && this.gameState === 'build';
        panel.hidden = !show;
        if (!show) return;
        const plot = plotById(this.company.active?.plotId);
        const use = useById(this.company.active?.useId);
        const design = this.ensureDesign();
        if (!plot || !use || !design) return;
        const signature = JSON.stringify({
            design,
            designed: !!this.company.active.designed,
            plot: plot.id,
            use: use.id,
            intent: this.company.active.intent || '',
            summary: this.company.active.intentSummary || '',
            notes: this.company.active.intentNotes || []
        });
        if (panel.dataset.signature === signature) return;
        panel.dataset.signature = signature;

        const frames = frameChoices(use).map((item) => `<option value="${item.id}" ${design.frame === item.id ? 'selected' : ''}>${item.label}</option>`).join('');
        const maxFloors = plot.maxFloors;
        const floorOptions = [];
        for (let floors = use.minFloors; floors <= maxFloors; floors++) {
            if (floors * 3.2 > plot.maxHeight + 0.05) continue;
            floorOptions.push(`<option value="${floors}" ${Number(design.floors) === floors ? 'selected' : ''}>${floors} våningar</option>`);
        }
        const spacingOptions = [use.minColumnSpacing, Number(design.spacing), use.minColumnSpacing + 1]
            .filter((spacing, index, list) => list.indexOf(spacing) === index)
            .map((spacing) => `<option value="${spacing}" ${Number(design.spacing) === spacing ? 'selected' : ''}>${spacing} m</option>`)
            .join('');
        const depthOptions = [use.minDepth, Math.max(use.minDepth, 4), use.minDepth + 1]
            .filter((depth, index, list) => list.indexOf(depth) === index)
            .map((depth) => `<option value="${depth}" ${Number(design.depth) === depth ? 'selected' : ''}>${depth} m</option>`)
            .join('');
        const strutOptions = strutChoices(use)
            .map((item) => `<option value="${item.id}" ${design.struts === item.id ? 'selected' : ''}>${item.label}</option>`)
            .join('');

        const intent = this.company.active.intent || '';
        const summary = this.company.active.intentSummary || '';
        const notes = this.company.active.intentNotes || [];
        panel.innerHTML = `
            <span class="brief-kicker">Projekteringsgruppen</span>
            <strong>Beskriv huset</strong>
            <label class="intent-label">Avsikt
                <textarea id="intent-text" rows="3" placeholder="Till exempel: tre våningar, pelare 4 m, djup 4,5 m, trästomme med bjälklag och strävor"></textarea>
            </label>
            <button class="btn" id="interpret-intent-btn" type="button">Låt gruppen projektera</button>
            ${summary ? `<p class="intent-summary">${summary.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : ''}
            ${notes.map((note) => `<p class="intent-note">${String(note).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('')}
            <strong>Styr komponenterna</strong>
            <label>Stomme <select data-design="frame">${frames}</select></label>
            <label>Våningar <select data-design="floors">${floorOptions.join('')}</select></label>
            <label>Pelaravstånd <select data-design="spacing">${spacingOptions}</select></label>
            <label>Djup <select data-design="depth">${depthOptions}</select></label>
            <label>Bjälklag <select data-design="floorBeams">
                <option value="yes" ${design.floorBeams ? 'selected' : ''}>Bjälklag på varje våning</option>
                <option value="no" ${design.floorBeams ? '' : 'selected'}>Inget bjälklag</option>
            </select></label>
            <label>Strävor <select data-design="struts">${strutOptions}</select></label>
            ${plot.needsPiles ? `<label>Grund <select data-design="piles">
                <option value="yes" ${design.piles ? 'selected' : ''}>Pålar till berg</option>
                <option value="no" ${design.piles ? '' : 'selected'}>Utan pålar</option>
            </select></label>` : ''}
            <button class="btn btn-primary" id="assign-team-btn" type="button">Ge uppdrag</button>
        `;
        const intentField = panel.querySelector('#intent-text');
        if (intentField) {
            intentField.value = intent;
            intentField.addEventListener('input', (event) => {
                if (!this.company.active) return;
                this.company.active.intent = event.target.value;
            });
        }
        panel.querySelector('#interpret-intent-btn')?.addEventListener('click', () => this.applyBuildingIntent());
        panel.querySelectorAll('[data-design]').forEach((field) => {
            field.addEventListener('change', () => this.updateDesignField(field.dataset.design, field.value));
        });
        panel.querySelector('#assign-team-btn')?.addEventListener('click', () => this.assignProjectTeam());
    }

    applyBuildingIntent() {
        const plot = plotById(this.company.active?.plotId);
        const use = useById(this.company.active?.useId);
        const field = document.getElementById('intent-text');
        const text = field ? field.value : (this.company.active?.intent || '');
        if (!plot || !use || !this.company.active) return;
        const result = interpretIntent(text, plot, use);
        this.company.active.intent = text;
        if (!result.ok) {
            this.showToast(result.reason);
            return;
        }
        const before = { ...this.ensureDesign() };
        this.company.active.design = result.design;
        this.company.active.designed = false;
        this.company.active.intentSummary = result.summary;
        this.company.active.intentNotes = result.notes;
        const panel = document.getElementById('projektering');
        if (panel) panel.dataset.signature = '';
        this.saveCompany();
        this.updateHUD();
        this.showToast(result.notes[0] || 'Projekteringsgruppen har föreslagit en stomme. Styr komponenterna innan huset reses.');
        for (const [field, equals] of Object.entries(result.design)) {
            if (before[field] !== equals) this.emitProject('design_changed', { field, equals });
        }
    }

    updateDesignField(key, value) {
        const design = this.ensureDesign();
        if (!design) return;
        if (key === 'floors' || key === 'spacing' || key === 'depth') design[key] = Number(value);
        else if (key === 'floorBeams' || key === 'piles') design[key] = value === 'yes';
        else design[key] = value;
        this.company.active.designed = false;
        this.company.active.intentSummary = '';
        this.company.active.intentNotes = [];
        const panel = document.getElementById('projektering');
        if (panel) panel.dataset.signature = '';
        this.saveCompany();
        this.updateHUD();
        this.emitProject('design_changed', { field: key, equals: design[key] });
    }

    assignProjectTeam({ silent = false } = {}) {
        const plot = plotById(this.company.active?.plotId);
        const use = useById(this.company.active?.useId);
        const design = this.ensureDesign();
        if (!plot || !use || !design) return;
        const problems = designProblems(plot, use, design);
        if (problems.length) {
            if (!silent) this.showToast(problems[0]);
            return;
        }
        for (const key of designMaterials(plot, use, design)) {
            const ordered = orderMaterial(this.company, key);
            if (!ordered.ok) {
                if (!silent) this.showToast(ordered.reason);
                return;
            }
        }
        this.startLevel(this.currentLevel);
        const built = erectDesignedFrame(this.physics, design, plot, use);
        if (!built.ok) {
            if (!silent) this.showToast(built.reason || 'Projekteringsgruppen kunde inte resa huset.');
            return;
        }
        this.company.active.designed = true;
        this.ui?.saveState();
        this.focusDesignedHouse();
        this.updateMaterialPalette();
        this.syncConstructionDays();
        this.saveCompany();
        this.updateHUD();
        if (!silent) this.showToast('Projekteringsgruppen har rest huset efter dina komponentval.');
        this.emitProject('frame_erected');
    }

    focusDesignedHouse() {
        const view = this.view3d;
        if (!view) {
            this.ui?.fitOverview();
            return;
        }
        const surf = this.physics.terrain ? this.physics.terrain.surfaceY(0) : 0;
        const height = this.physics.stats?.buildingHeight || 6.4;
        view.target.set(0, surf + Math.max(2.4, height * 0.45), 2);
        view.distance = Math.max(16, height * 2.4);
        view._applyCamera();
    }

    showToast(message) {
        const toast = document.getElementById('toast');
        if (!toast) return;
        toast.innerText = message;
        toast.classList.add('show');
        this.syncDriveOverlaySpace();
        clearTimeout(this.toastTimeout);
        this.toastTimeout = setTimeout(() => {
            toast.classList.remove('show');
            this.syncDriveOverlaySpace();
        }, 2800);
    }

    bindDOMButtons() {
        // Verktygsväljare
        const tools = ['build', 'column', 'strut', 'tension', 'cable', 'foundation', 'pile', 'delete', 'inspect'];
        tools.forEach(tool => {
            const btn = document.getElementById(`tool-${tool}`);
            if (btn) {
                btn.addEventListener('click', () => {
                    this.audio.init();
                    this.audio.playClick();
                    this.ui.activeTool = tool;
                    document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    this.updateMaterialPalette();
                });
            }
        });

        // Invigning & avbryt
        const startTestBtn = document.getElementById('btn-start-test');
        if (startTestBtn) {
            startTestBtn.addEventListener('click', () => this.startTest());
        }
        const stopTestBtn = document.getElementById('btn-stop-test');
        if (stopTestBtn) {
            stopTestBtn.addEventListener('click', () => this.stopTest(true));
        }

        const zoomOut = document.getElementById('btn-zoom-out');
        const zoomIn = document.getElementById('btn-zoom-in');
        const zoomFit = document.getElementById('btn-zoom-fit');
        if (zoomOut) zoomOut.addEventListener('click', () => { this.audio.init(); this.ui.zoomBy(0.8); });
        if (zoomIn) zoomIn.addEventListener('click', () => { this.audio.init(); this.ui.zoomBy(1.25); });
        if (zoomFit) zoomFit.addEventListener('click', () => { this.audio.init(); this.ui.fitOverview(); });
        const depthBack = document.getElementById('btn-depth-back');
        const depthFwd = document.getElementById('btn-depth-fwd');
        if (depthBack) depthBack.addEventListener('click', () => { this.audio.init(); this.ui.nudgeBuildZ(-this.ui.gridSize); });
        if (depthFwd) depthFwd.addEventListener('click', () => { this.audio.init(); this.ui.nudgeBuildZ(this.ui.gridSize); });

        // Undo & Clear
        const undoBtn = document.getElementById('btn-undo');
        if (undoBtn) {
            undoBtn.addEventListener('click', () => this.ui.undo());
        }
        const clearBtn = document.getElementById('btn-clear');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                if (confirm('Vill du rensa hela konstruktionen?')) {
                    if (this.developmentMode && this.currentLevel) this.startLevel(this.currentLevel);
                    else this.startLevel(this.isSandbox ? 'sandbox' : this.currentLevelIndex);
                }
            });
        }

        // Ljud av/på
        const muteBtn = document.getElementById('btn-mute');
        if (muteBtn) {
            muteBtn.addEventListener('click', () => {
                this.audio.init();
                const isMuted = this.audio.toggleMute();
                muteBtn.innerText = isMuted ? '🔇' : '🔊';
            });
        }

        // Spänningskarta-växlare
        const heatmapBtn = document.getElementById('btn-heatmap');
        if (heatmapBtn) {
            heatmapBtn.addEventListener('click', () => {
                this.ui.isHeatmapActive = !this.ui.isHeatmapActive;
                heatmapBtn.classList.toggle('active', this.ui.isHeatmapActive);
            });
        }

        const levelClose = document.getElementById('level-modal-close');
        if (levelClose) {
            levelClose.addEventListener('click', () => {
                document.getElementById('level-modal').style.display = 'none';
                if (this.campaignFromMarket || this.gameState === 'market') this.showMarket();
            });
        }

        document.getElementById('drive-plot-btn')?.addEventListener('click', () => this.openNearbyPlot());
        document.getElementById('drive-map-btn')?.addEventListener('click', () => this.togglePlotMap());
        document.getElementById('plot-map-close')?.addEventListener('click', () => this.setPlotMapOpen(false));
        // Släpp fokus efter musklick så att Enter och mellanslag styr bilen igen.
        const releaseFocus = (e, el) => { if (e.detail > 0) el.blur(); };
        document.getElementById('route-guide-stop')?.addEventListener('click', (e) => {
            releaseFocus(e, e.currentTarget);
            this.stopNavigation();
        });
        document.getElementById('plot-map-legend')?.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-route]');
            if (!btn) return;
            releaseFocus(e, btn);
            this.navigateTo(btn.dataset.route, { toggle: true });
        });
        document.getElementById('plot-map-canvas')?.addEventListener('click', (e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const plotId = plotAtMapPoint(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
            if (plotId) this.navigateTo(plotId, { toggle: true });
        });
        window.addEventListener('resize', () => this.syncDriveOverlaySpace());
        document.querySelectorAll('[data-drive]').forEach((btn) => {
            const set = (down) => this.ui.setDriveKey(
                btn.dataset.drive === 'forward' ? 'w'
                    : btn.dataset.drive === 'back' ? 's'
                        : btn.dataset.drive === 'left' ? 'a'
                            : btn.dataset.drive === 'right' ? 'd'
                                : ' ',
                down
            );
            btn.addEventListener('pointerdown', (e) => { e.preventDefault(); set(true); });
            btn.addEventListener('pointerup', () => set(false));
            btn.addEventListener('pointerleave', () => set(false));
            btn.addEventListener('pointercancel', () => set(false));
        });

        // Nivåmeny
        const menuBtn = document.getElementById('btn-menu');
        const levelModal = document.getElementById('level-modal');
        if (menuBtn && levelModal) {
            menuBtn.addEventListener('click', () => {
                if (this.gameState === 'drive' || this.developmentMode || this.campaignFromMarket) this.showMarket();
                else {
                    this.renderLevelMenu();
                    levelModal.style.display = 'flex';
                }
            });
        }

        // Sandlåde-sliders
        this.bindSandboxSliders();
    }

    renderLevelMenu() {
        const grid = document.getElementById('level-grid');
        if (!grid) return;
        grid.innerHTML = '';

        LEVELS.forEach((lvl, idx) => {
            const isCompleted = this.userProgress.completedLevels[lvl.id];
            const stars = this.userProgress.stars[lvl.id] || 0;
            const isUnlocked = idx === 0 || this.userProgress.completedLevels[LEVELS[idx - 1].id];

            const card = document.createElement('div');
            card.className = `level-card ${isUnlocked ? 'unlocked' : 'locked'} ${this.currentLevelIndex === idx ? 'current' : ''}`;
            card.innerHTML = `
                <h3>${lvl.name}</h3>
                <p class="lvl-sub">${lvl.subtitle}</p>
                <div class="lvl-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
                <p class="lvl-desc">${lvl.description.substring(0, 75)}...</p>
                <button class="btn btn-sm ${isUnlocked ? 'btn-primary' : 'btn-disabled'}">
                    ${isUnlocked ? 'Spela Uppdrag' : '🔒 Låst'}
                </button>
            `;

            if (isUnlocked) {
                card.addEventListener('click', () => {
                    document.getElementById('level-modal').style.display = 'none';
                    this.startLevel(idx);
                });
            }

            grid.appendChild(card);
        });

        // Sandlådekort
        const sandCard = document.createElement('div');
        sandCard.className = 'level-card sandbox-card unlocked';
        sandCard.innerHTML = `
            <h3>🏖️ Sandlådeläge</h3>
            <p class="lvl-sub">Fritt bygge & Katastroflabb</p>
            <div class="lvl-stars">⭐⭐⭐</div>
            <p class="lvl-desc">Obegränsad budget, alla material och live-laster medan du bygger.</p>
            <button class="btn btn-sm btn-primary">Öppna Labbet</button>
        `;
        sandCard.addEventListener('click', () => {
            document.getElementById('level-modal').style.display = 'none';
            this.startLevel('sandbox');
        });
        grid.appendChild(sandCard);
    }

    applySandboxDisasters({ silent = false } = {}) {
        if (!this.isSandbox) {
            this.sandboxLive = false;
            return;
        }
        const sliderWind = document.getElementById('slider-wind');
        const sliderRain = document.getElementById('slider-rain');
        const sliderQuake = document.getElementById('slider-quake');
        const checkSlide = document.getElementById('check-slide');
        const wind = sliderWind ? parseFloat(sliderWind.value) : 0;
        const rain = sliderRain ? parseFloat(sliderRain.value) / 100 : 0;
        const quake = sliderQuake ? parseFloat(sliderQuake.value) : 0;
        const landslide = checkSlide ? checkSlide.checked : false;
        const live = disastersAreLive({ wind, rain, earthquake: quake, landslide });

        const windLabel = document.getElementById('val-wind');
        const rainLabel = document.getElementById('val-rain');
        const quakeLabel = document.getElementById('val-quake');
        if (windLabel) windLabel.innerText = `${wind} m/s`;
        if (rainLabel) rainLabel.innerText = `${Math.round(rain * 100)}%`;
        if (quakeLabel) quakeLabel.innerText = `Mag ${quake.toFixed(1)}`;

        if (!liveDisastersApplyIn(this.gameState)) return;

        this.environment.setDisasterLevels({ wind, rain, earthquake: quake, landslide });
        this.audio.updateWind(wind);
        this.audio.updateEarthquake(quake);

        if (live && !this.sandboxLive) {
            this.physics.foundGroundContactNodes();
            if (!silent) this.showToast('Lasterna är live. Stommen svajar medan du bygger.');
        }
        if (!live && this.sandboxLive) {
            this.physics.resetToBlueprint();
            if (this.physics.terrain) this.physics.terrain.resetRuntime();
            if (!silent) this.showToast('Lasterna av. Stommen är tillbaka på ritningen.');
        }
        this.sandboxLive = live;
        const testHud = document.getElementById('test-hud');
        if (testHud && this.gameState === 'build') {
            testHud.style.display = live ? 'flex' : 'none';
        }
    }

    bindSandboxSliders() {
        const sliderWind = document.getElementById('slider-wind');
        const sliderRain = document.getElementById('slider-rain');
        const sliderQuake = document.getElementById('slider-quake');
        const checkSlide = document.getElementById('check-slide');
        const onChange = () => this.applySandboxDisasters();
        if (sliderWind) sliderWind.addEventListener('input', onChange);
        if (sliderRain) sliderRain.addEventListener('input', onChange);
        if (sliderQuake) sliderQuake.addEventListener('input', onChange);
        if (checkSlide) checkSlide.addEventListener('change', onChange);
    }
}

// Starta spelet när sidan laddats
window.addEventListener('DOMContentLoaded', () => {
    window.structon = new StructonGame();
});
