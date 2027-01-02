/**
 * Körvyn för den nya kartan. Har samma gränssnitt som CityView.
 * Världen ligger i en grupp med vänt z, så bilden blir rättvänd utan spegling.
 */

import * as THREE from 'three';
import { CITY_PLOTS } from '../city.js';
import { playerBuildingSpec } from '../development.js';
import { CityRenderer } from '../city-render/index.js';
import { controlsHost } from '../city-render/legacy.js';
import { center, places } from './map.js';
import { sharedUniforms } from '../city-render/atmosphere.js';
import { cityCollider } from './collision.js';
import { makeCompanyCar, poseCar } from './company-car.js';
import { planHeight } from './street-plan.js';
import { ChaseCamera, Suspension } from './rig.js';
import { Measurement } from './measure.js';
import { buildPlot, createWorld } from './world.js';
import { bindDriveKeys, createImpactSound } from './controls.js';
import { driveEnv } from './vehicle.js';
import { updateStreetLife } from './life/index.js';

function label(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const g = canvas.getContext('2d');
    g.font = 'bold 40px sans-serif';
    const w = Math.min(500, g.measureText(text).width + 48);
    g.fillStyle = 'rgba(28, 32, 36, 0.72)';
    g.fillRect(256 - w / 2, 16, w, 64);
    g.fillStyle = '#f4efe4';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 50);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
    s.scale.set(10, 1.875, 1);
    return s;
}

export class NewCityView {
    constructor(renderer) {
        this.renderer = renderer;
        this.world3d = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(55, 1, 0.3, 2400);
        const params = new URLSearchParams(window.location.search);
        this.measure = params.get('mat') === '1' ? new Measurement(Number(params.get('fart')) || 20) : null;
        this.gfx = new CityRenderer(this.world3d, this.camera, renderer, { flipZ: true, controls: controlsHost(), stats: !!this.measure });
        // Allt som läggs i `scene` står i spelkoordinater, även vägvisningen.
        this.scene = this.gfx.root;
        this.sun = this.gfx.sun;
        this.car = null;
        this.built = false;
        this.plotGroups = {};
        this.plotLooks = {};
        const css = document.createElement('style');
        css.textContent = '#game-canvas.city-mirrored{transform:none}';
        document.head.appendChild(css);
        this.rig = new ChaseCamera(cityCollider());
        this.suspension = new Suspension(planHeight);
        this.impacts = createImpactSound((k) => this.suspension.bump(k));
        bindDriveKeys({
            r: () => { driveEnv.reset = true; },
            c: () => this.rig.toggle()
        });
    }

    resize(width, height) {
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
    }

    ensureBuilt() {
        if (this.built) return;
        this.built = true;
        const { map, extra } = createWorld(this.gfx.library);
        this.gfx.build(map);
        if (extra) this.gfx.world.add(extra);
        this.labels = places().filter((p) => p.id !== 'vasagatan').map((p) => {
            const at = p.lot ? center(p.lot) : p.id === 'centralstationen' ? { x: -75, z: 149 } : p.at;
            const s = label(p.name);
            s.position.set(at.x, p.lot ? 9 : p.id === 'centralplan' ? 8 : p.id === 'centralstationen' ? 50 : 31, at.z);
            this.scene.add(s);
            return s;
        });
        this.car = makeCompanyCar(this.gfx);
        this.scene.add(this.car);
    }

    syncPlots(completed = []) {
        this.ensureBuilt();
        const done = new Map((completed || []).map((item) => [item.plotId, item]));
        for (const p of places('plot')) {
            const c = done.get(p.id) || null;
            const look = c ? `done:${c.useId}:${c.floors}:${c.area}:${(c.structure || []).length}` : 'open';
            if (this.plotLooks[p.id] === look) continue;
            this.plotLooks[p.id] = look;
            const old = this.plotGroups[p.id];
            if (old) {
                old.removeFromParent();
                old.traverse((n) => n.geometry?.dispose());
            }
            const group = buildPlot(this.gfx.library, p, c, c && playerBuildingSpec(c, CITY_PLOTS[p.id]));
            this.plotGroups[p.id] = group;
            this.scene.add(group);
        }
    }

    syncCar(carState, dt = 1 / 60) {
        this.ensureBuilt();
        if (!carState) return;
        const pose = this.suspension.update(carState, dt);
        poseCar(this.car, carState, pose);
        this.car.userData.headlight.intensity = 60 * sharedUniforms.uLamps.value;
        const c = this.rig.update(carState, dt, pose.y);
        this.gfx.placeCamera(c.x, c.y, c.z, c.tx, c.ty, c.tz);
        if (Math.abs(c.fov - this.camera.fov) > 0.01) {
            this.camera.fov = c.fov;
            this.camera.updateProjectionMatrix();
        }
        this.camera.updateMatrixWorld();
    }

    render(carState, width, height, completed = []) {
        this.resize(width, height);
        this.syncPlots(completed);
        const dt = this.gfx.tick();
        driveEnv.wet = this.gfx.atmosphere.mood.rain || 0;
        this.impacts(this.gfx.time);
        const m = this.measure;
        const state = m ? m.pose(dt) : carState;
        this.syncCar(state, dt);
        updateStreetLife(this, state, dt, completed);
        for (const s of this.labels) {
            const d = Math.hypot(s.position.x - state.x, s.position.z - state.z);
            s.visible = d < 220;
            const k = Math.max(0.6, Math.min(2.5, d / 50));
            s.scale.set(10 * k, 1.875 * k, 1);
        }
        this.gfx.render(state);
        if (m && !m.reported) {
            m.record(this.gfx.stats, dt, state);
            if (m.done) {
                m.reported = true;
                window.structonMeasure = m.summary();
                const r = window.structonMeasure;
                console.info('Mätsträckan klar', r);
                this.gfx.statsClock = null;
                this.gfx.statsEl.textContent = `Mätsträcka ${r.length} m, ${r.fps.toFixed(0)} fps\nritanrop  snitt ${r.drawCalls.avg}, högst ${r.drawCalls.max}\ntrianglar snitt ${Math.round(r.triangles.avg / 1000)}k, högst ${Math.round(r.triangles.max / 1000)}k`;
            }
        }
    }
}
