/**
 * Tomtkarta för körläget.
 * Visar alla tomter och bilens läge. Kartan är samma förenklade stad
 * som körningen, inte en inmätt Stockholmskarta.
 */

import { CITY_PLOTS, LANDMARKS, LANDMASSES, ROADS } from './city.js';
import { canBuyPlot, hasAgreement, needsAgreement, plotById } from './development.js';
import { remainingPoints } from './navigation.js';
import { NEW_CITY } from './new-city/adapter.js';
import { NEW_LABEL_SHIFT, drawNewLand } from './drive-hud/overview.js';

export function plotStatus(company, plotId) {
    if ((company?.completed || []).some((item) => item.plotId === plotId)) return 'klar';
    if ((company?.ownedPlotIds || []).includes(plotId)) return 'köpt';
    return 'ledig';
}

export function plotStatusLabel(status) {
    if (status === 'klar') return 'Klar';
    if (status === 'köpt') return 'Köpt';
    return 'Ledig';
}

export function mapBounds() {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const include = (x, z, rx = 0, rz = 0) => {
        minX = Math.min(minX, x - rx);
        maxX = Math.max(maxX, x + rx);
        minZ = Math.min(minZ, z - rz);
        maxZ = Math.max(maxZ, z + rz);
    };
    for (const land of LANDMASSES) include(land.x, land.z, land.rx, land.rz);
    for (const site of Object.values(CITY_PLOTS)) include(site.x, site.z, 8, 8);
    const pad = 12;
    return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

export function projectToMap(x, z, width, height, bounds = mapBounds()) {
    const spanX = Math.max(1, bounds.maxX - bounds.minX);
    const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
    const scale = Math.min(width / spanX, height / spanZ);
    const usedW = spanX * scale;
    const usedH = spanZ * scale;
    const originX = (width - usedW) / 2;
    const originY = (height - usedH) / 2;
    return {
        x: originX + (x - bounds.minX) * scale,
        y: originY + (bounds.maxZ - z) * scale,
        scale
    };
}

export function plotMapEntries(company) {
    return Object.entries(CITY_PLOTS).map(([id, site]) => {
        const plot = plotById(id);
        const status = plotStatus(company, id);
        const agreement = needsAgreement(plot) && !hasAgreement(company, id) ? (plot.agreement?.cost || 0) : 0;
        const cost = status === 'ledig' && plot ? plot.price + agreement : 0;
        const affordable = status !== 'ledig' || !Number.isFinite(company?.cash)
            || canBuyPlot({ completed: [], ownedPlotIds: [], ...company }, plot).ok;
        return {
            id,
            name: plot?.name || id,
            district: site.district,
            x: site.x,
            z: site.z,
            status,
            label: plotStatusLabel(status),
            cost,
            affordable
        };
    });
}

/** Kort pris för kartans lista, till exempel 460 tkr eller 1,28 mkr. */
export function shortPrice(amount) {
    if (amount >= 1000000) return `${(amount / 1000000).toLocaleString('sv-SE', { maximumFractionDigits: 2 })} mkr`;
    return `${Math.round(amount / 1000)} tkr`;
}

/** Tomten närmast en punkt på kartan, eller null om klicket missar. */
export function plotAtMapPoint(px, py, width, height, radius = 16) {
    const bounds = mapBounds();
    let best = null;
    let bestDist = radius;
    for (const [id, site] of Object.entries(CITY_PLOTS)) {
        const p = projectToMap(site.x, site.z, width, height, bounds);
        const d = Math.hypot(p.x - px, p.y - py);
        if (d <= bestDist) {
            best = id;
            bestDist = d;
        }
    }
    return best;
}

const STATUS_COLOR = {
    ledig: '#e0b15a',
    köpt: '#5aa7d6',
    klar: '#3faf74'
};

const LABEL_SHIFT = {
    flygstraket: { dx: -18, dy: 16 },
    tegelkanten: { dx: 8, dy: -10 },
    citylaget: { dx: 8, dy: -12 },
    hamnlaget: { dx: -64, dy: 12 },
    solbacken: { dx: -58, dy: -8 },
    karrtomten: { dx: 8, dy: 4 }
};

function drawLabel(ctx, text, x, y, width, height) {
    ctx.font = '11px sans-serif';
    const textWidth = ctx.measureText(text).width;
    const left = Math.max(3, Math.min(x, width - textWidth - 3));
    const top = Math.max(12, Math.min(y, height - 4));
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(8, 16, 24, 0.85)';
    ctx.strokeText(text, left, top);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(text, left, top);
}

const ROUTE_COLOR = '#38bdf8';

function drawRoute(ctx, nav, width, height, bounds) {
    const points = remainingPoints(nav.route, nav.along).map((p) => projectToMap(p.x, p.z, width, height, bounds));
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.strokeStyle = '#082f49';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = ROUTE_COLOR;
    ctx.lineWidth = 4;
    ctx.stroke();

    const site = nav.place || CITY_PLOTS[nav.plotId];
    if (site) {
        const goal = projectToMap(site.x, site.z, width, height, bounds);
        ctx.beginPath();
        ctx.arc(goal.x, goal.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = '#082f49';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = ROUTE_COLOR;
        ctx.lineWidth = 3;
        ctx.stroke();
    }
    ctx.restore();
}

export function drawPlotMap(canvas, company, nav = null) {
    if (!canvas) return;
    const width = canvas.clientWidth || 280;
    const height = canvas.clientHeight || 220;
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const bounds = mapBounds();
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#24586c';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('N', 8, 16);

    ctx.fillStyle = '#6d7f58';
    if (NEW_CITY) drawNewLand(ctx, (x, z) => projectToMap(x, z, width, height, bounds));
    else for (const land of LANDMASSES) {
        const p = projectToMap(land.x, land.z, width, height, bounds);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, land.rx * p.scale, land.rz * p.scale, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.lineCap = 'round';
    ctx.strokeStyle = '#2c3036';
    ctx.lineWidth = Math.max(2, 4.2 * (projectToMap(0, 0, width, height, bounds).scale));
    for (const road of ROADS) {
        const a = projectToMap(road.x1, road.z1, width, height, bounds);
        const b = projectToMap(road.x2, road.z2, width, height, bounds);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
    }

    for (const landmark of LANDMARKS) {
        if (landmark.id === 'vasagatan' || landmark.id === 'gamla-stan') continue;
        const p = projectToMap(landmark.x, landmark.z, width, height, bounds);
        ctx.fillStyle = '#d8c7a6';
        ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    }

    if (nav?.route) drawRoute(ctx, nav, width, height, bounds);

    for (const entry of plotMapEntries(company)) {
        const p = projectToMap(entry.x, entry.z, width, height, bounds);
        ctx.fillStyle = STATUS_COLOR[entry.status];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0f1720';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    const car = company?.car;
    if (car) {
        const p = projectToMap(car.x, car.z, width, height, bounds);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(car.heading || 0);
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.lineTo(7, 8);
        ctx.lineTo(-7, 8);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0b1120';
        ctx.stroke();
        ctx.restore();
    }

    for (const entry of plotMapEntries(company)) {
        const p = projectToMap(entry.x, entry.z, width, height, bounds);
        const shift = (NEW_CITY ? NEW_LABEL_SHIFT : LABEL_SHIFT)[entry.id] || { dx: 8, dy: -8 };
        drawLabel(ctx, entry.name, p.x + shift.dx, p.y + shift.dy, width, height);
    }
    if (nav?.place?.name) {
        const p = projectToMap(nav.place.x, nav.place.z, width, height, bounds);
        drawLabel(ctx, nav.place.name, p.x + 13, p.y + 4, width, height);
    }
}
