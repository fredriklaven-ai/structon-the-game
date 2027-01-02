/**
 * Rund minikarta som vrids med bilen. Underlaget ritas en gång.
 */

import { CITY_PLOTS, LANDMASSES, ROADS, ROAD_HALF_WIDTH, plotBuildingPoint } from '../city.js';
import { remainingPoints } from '../navigation.js';
import { NEW_CITY } from '../new-city/adapter.js';
import { solidVolumes } from '../new-city/blocks.js';
import { BOUNDS, LAND, RAILWAY, ROADS as NEW_ROADS, center, places } from '../new-city/map.js';
import { plotStatus } from '../plot-map.js';

export const COLORS = {
    water: '#1d2a33', land: '#34383b', green: '#2f3b33', gravel: '#3b3833', block: '#474b4e', landmark: '#5c5a55',
    road: '#8d8a83', minor: '#75736d', rail: '#55585a', goal: '#E0A526', own: '#6C9BC4', text: '#F1EDE4', ink: '#121416',
    ledig: '#c9c3b6', köpt: '#6C9BC4', klar: '#6FA287'
};
const GROUND = { grass: COLORS.green, park: COLORS.green, gravel: COLORS.gravel };

/** Meter från bilen till kartans kant. Kartan zoomar ut med farten. */
export function viewRadius(speed, wide = NEW_CITY) {
    const t = Math.max(0, Math.min(1, (Math.abs(speed || 0) - 4) / 18));
    return wide ? 110 + 90 * t : 55 + 30 * t;
}

/**
 * Kartans vy: bilen ligger en bit under mitten och färdriktningen pekar uppåt.
 * `size` är kartans diameter i pixlar.
 */
export function mapView(car, size, radius) {
    const scale = size / 2 / radius;
    const cx = size / 2, cy = size * 0.58;
    const h = car.heading || 0, cos = Math.cos(h), sin = Math.sin(h);
    const a = cos * scale, b = -sin * scale, c = -sin * scale, d = -cos * scale;
    return {
        scale, cx, cy, heading: h,
        // Canvastransform från (x, z) till pixlar.
        matrix: [a, b, c, d, cx - a * car.x - c * car.z, cy - b * car.x - d * car.z],
        project(x, z) {
            const dx = x - car.x, dz = z - car.z;
            return { x: cx + (dx * cos - dz * sin) * scale, y: cy - (dx * sin + dz * cos) * scale };
        }
    };
}

/** Håller en punkt innanför kartans kant. */
export function clampToRim(p, size, inset = 10) {
    const r = size / 2, dx = p.x - r, dy = p.y - r, d = Math.hypot(dx, dy), max = r - inset;
    return d <= max ? { x: p.x, y: p.y, clamped: false } : { x: r + (dx / d) * max, y: r + (dy / d) * max, clamped: true };
}

/** Underlag i gemensam form för båda kartorna. */
export function mapLayers(built = null) {
    if (NEW_CITY) {
        return {
            bounds: BOUNDS, density: 1.5,
            land: LAND.map((l) => ({ ...l, color: GROUND[l.ground] || COLORS.land })),
            rails: RAILWAY.tracks.map((x) => ({ x1: x, z1: RAILWAY.z0, x2: x, z2: RAILWAY.z1 })),
            blocks: solidVolumes().map((b) => ({ ...b, color: ['station', 'tower', 'palace'].includes(b.kind) ? COLORS.landmark : COLORS.block })),
            roads: NEW_ROADS.map((r) => ({ ...r, width: r.halfWidth * 2 + 3, color: r.cls === 'main' || r.cls === 'bridge' || r.cls === 'link' ? COLORS.road : COLORS.minor })),
            plots: places('plot').map((p) => ({ id: p.id, ...center(p.lot), lot: p.lot }))
        };
    }
    const outer = ['solbacken', 'flygstraket'];
    return {
        bounds: built?.bounds || { x0: -200, x1: 192, z0: -112, z1: 188 }, density: 3,
        groundAt: built?.groundAt || null,
        land: LANDMASSES.map((l) => ({ ...l, ellipse: true, color: outer.includes(l.id) ? COLORS.green : COLORS.land })),
        rails: [],
        blocks: (built?.buildings || []).map((b) => ({ ...b, color: COLORS.block })).concat((built?.blockers || []).map((b) => ({ ...b, color: COLORS.landmark }))),
        roads: ROADS.map((r) => ({ ...r, width: ROAD_HALF_WIDTH * 1.3, color: COLORS.road })),
        plots: Object.entries(CITY_PLOTS).map(([id, s]) => ({ id, ...plotBuildingPoint(s), lot: null }))
    };
}

const line = (g, r) => { g.beginPath(); g.moveTo(r.x1, r.z1); g.lineTo(r.x2, r.z2); g.stroke(); };
const fill = (g, r, color = r.color) => { g.fillStyle = color; g.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0); };

function bake(layers) {
    const { bounds: b, density: k } = layers;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((b.x1 - b.x0) * k);
    canvas.height = Math.ceil((b.z1 - b.z0) * k);
    const g = canvas.getContext('2d');
    g.setTransform(k, 0, 0, k, -b.x0 * k, -b.z0 * k);
    g.fillStyle = COLORS.water;
    g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    if (layers.groundAt) {
        for (let x = b.x0; x < b.x1; x += 2) for (let z = b.z0; z < b.z1; z += 2) {
            const ground = layers.groundAt(x + 1, z + 1);
            if (ground) { g.fillStyle = GROUND[ground] || COLORS.land; g.fillRect(x, z, 2.2, 2.2); }
        }
    } else for (const l of layers.land) {
        if (!l.ellipse) { fill(g, l); continue; }
        g.fillStyle = l.color;
        g.beginPath(); g.ellipse(l.x, l.z, l.rx, l.rz, 0, 0, Math.PI * 2); g.fill();
    }
    g.lineCap = 'butt';
    g.strokeStyle = COLORS.rail; g.lineWidth = 2.5;
    for (const r of layers.rails) line(g, r);
    for (const r of layers.blocks) fill(g, r);
    g.lineCap = 'round';
    for (const r of layers.roads) { g.strokeStyle = r.color; g.lineWidth = r.width; line(g, r); }
    return canvas;
}

function diamond(g, x, y, r, color) {
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
    g.fillStyle = color; g.fill();
    g.lineWidth = 2; g.strokeStyle = COLORS.ink; g.stroke();
}

export class Minimap {
    constructor(canvas) {
        this.canvas = canvas;
        this.g = canvas.getContext('2d');
        this.radius = viewRadius(0);
        this.base = null;
    }

    /** goal: { x, z, own } eller null. */
    draw({ company, nav, goal, built, dt = 0.016 }) {
        const car = company.car, c = this.canvas, g = this.g;
        const size = c.clientWidth;
        if (!car || !size || !g) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr);
        if (!this.base) { this.layers = mapLayers(built); this.base = bake(this.layers); }
        this.radius += (viewRadius(car.speed) - this.radius) * Math.min(1, dt * 1.5);
        const v = mapView(car, size, this.radius);
        const color = goal?.own ? COLORS.own : COLORS.goal;

        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = COLORS.water;
        g.fillRect(0, 0, size, size);
        g.setTransform(...v.matrix.map((n) => n * dpr));
        const b = this.layers.bounds;
        g.drawImage(this.base, b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
        for (const p of this.layers.plots) {
            if (!p.lot) continue;
            g.globalAlpha = 0.35; fill(g, p.lot, COLORS[plotStatus(company, p.id)]); g.globalAlpha = 1;
        }
        if (nav?.route && !nav.arrived) {
            g.lineJoin = g.lineCap = 'round';
            g.beginPath();
            remainingPoints(nav.route, nav.along).forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
            g.strokeStyle = COLORS.ink; g.lineWidth = 7 / v.scale; g.stroke();
            g.strokeStyle = color; g.lineWidth = 4 / v.scale; g.stroke();
        }

        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        for (const p of this.layers.plots) {
            const at = v.project(p.x, p.z);
            if (clampToRim(at, size, 4).clamped) continue;
            const status = plotStatus(company, p.id);
            g.fillStyle = COLORS[status]; g.strokeStyle = COLORS.ink; g.lineWidth = 1.5;
            g.beginPath();
            // Formen skiljer status åt även utan färg.
            if (status === 'klar') g.rect(at.x - 4, at.y - 4, 8, 8); else g.arc(at.x, at.y, 4, 0, Math.PI * 2);
            g.fill(); g.stroke();
        }

        g.save();
        g.translate(v.cx, v.cy);
        g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3.5); g.lineTo(-6.5, 7); g.closePath();
        g.fillStyle = COLORS.text; g.fill();
        g.lineJoin = 'round'; g.lineWidth = 2; g.strokeStyle = COLORS.ink; g.stroke();
        g.restore();

        const r = size / 2 - 11;
        const nx = size / 2 - Math.sin(v.heading) * r, ny = size / 2 - Math.cos(v.heading) * r;
        g.beginPath(); g.arc(nx, ny, 9, 0, Math.PI * 2); g.fillStyle = COLORS.ink; g.fill();
        g.fillStyle = COLORS.text; g.font = '600 12px "IBM Plex Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('N', nx, ny + 0.5);

        if (goal) {
            const at = clampToRim(v.project(goal.x, goal.z), size, 11);
            diamond(g, at.x, at.y, 7, color);
        }
    }
}
