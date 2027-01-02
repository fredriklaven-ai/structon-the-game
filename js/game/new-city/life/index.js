/**
 * Gatulivet i den nya staden: trafik, signaler, gående, gatumiljö och ljud.
 * Vyn anropar updateStreetLife en gång per bildruta. ?liv=av stänger av det.
 */

import * as THREE from 'three';
import { QUALITY_LEVELS } from '../../city-render/quality.js';
import { CITY_PLOTS } from '../../city.js';
import { playerBuildingSpec } from '../../development.js';
import { cityCollider } from '../collision.js';
import { places } from '../map.js';
import { driveEnv, surfaceAt } from '../vehicle.js';
import { Backdrop } from './backdrop.js';
import { buildFurniture, buildHome, lightWindows } from './furniture.js';
import { PARKED, addObstacles, streetLayout } from './layout.js';
import { Pedestrians } from './pedestrians.js';
import { Crowd, Fleet, SignalLights } from './render.js';
import { createAssist } from './safety.js';
import { StreetSound } from './sound.js';
import { Traffic, trafficShare } from './traffic.js';

const dir = new THREE.Vector3();

export class StreetLife {
    constructor(view) {
        this.view = view;
        this.gfx = view.gfx;
        const top = QUALITY_LEVELS.high;
        this.traffic = new Traffic({ max: this.gfx.quality.vehicles });
        this.people = new Pedestrians({ max: this.gfx.quality.pedestrians, traffic: this.traffic });
        // Mätbilen går mitt i vägen och ska inte störa trafiken.
        this.traffic.ghost = !!view.measure;
        this.layout = streetLayout();
        this.traffic.parked = this.layout.parked;
        this.people.detours = this.layout.shelters.map((s) => s.detour);
        this.fleet = new Fleet(top.vehicles + PARKED);
        this.vehicles = [];
        this.crowd = new Crowd(top.pedestrians);
        this.signals = new SignalLights(this.traffic.net);
        this.group = new THREE.Group();
        this.group.name = 'street-life';
        this.furniture = buildFurniture(this.gfx.library, this.layout);
        this.backdrop = new Backdrop(this.gfx.library, this.layout);
        this.group.add(this.fleet.group, this.crowd.mesh, this.signals.mesh, this.furniture, this.backdrop.group);
        this.plots = places('plot');
        this.homes = {};
        this.sound = view.measure ? null : new StreetSound();
        view.scene.add(this.group);
        const life = this;
        this.world = { get people() { return life.people.people; }, get cars() { return life.traffic.cars; } };
        if (!view.measure) {
            driveEnv.assist = createAssist(this.world);
            addObstacles(cityCollider());
        }
        this.eye = { x: 0, z: 0, fx: 0, fz: 1 };
    }

    get paused() {
        const g = globalThis.structon;
        return !!g && (g.isPaused || g.gameState !== 'drive') && this.gfx.fixedStep == null;
    }

    /** Cyklar, brevlåda, krukor och tända fönster vid färdiga hus. */
    syncHomes(completed) {
        for (const p of this.plots) {
            const c = completed?.find?.((item) => item.plotId === p.id);
            const look = c ? `${c.useId}:${c.floors}:${c.area}:${(c.structure || []).length}` : '';
            const old = this.homes[p.id];
            if (c) lightWindows(this.view.plotGroups?.[p.id]);
            if ((old?.look || '') === look) continue;
            if (old) { old.mesh.removeFromParent(); old.mesh.geometry.dispose(); delete this.homes[p.id]; }
            if (!c) continue;
            const mesh = buildHome(this.gfx.library, p, c, playerBuildingSpec(c, CITY_PLOTS[p.id]));
            this.homes[p.id] = { look, mesh };
            this.group.add(mesh);
        }
    }

    update(state, dt, completed) {
        const q = this.gfx.quality, mood = this.gfx.mood, cam = this.gfx.camera;
        cam.getWorldDirection(dir);
        const l = Math.hypot(dir.x, dir.z) || 1;
        Object.assign(this.eye, { x: cam.position.x, y: cam.position.y, z: cam.position.z * this.gfx.flip, fx: dir.x / l, fz: (dir.z * this.gfx.flip) / l });
        this.traffic.max = q.vehicles;
        this.traffic.share = trafficShare(mood);
        this.people.max = q.pedestrians;
        this.people.setMood(mood);
        const step = this.paused && this.traffic.focus ? 0 : dt;
        if (step > 0 || !this.traffic.focus) {
            this.traffic.update(step, state, this.eye);
            this.people.update(step, state);
        }
        const range = Math.max(q.viewDistance, 160);
        const list = this.vehicles, reach = q.id === 'low' ? 110 : 180;
        list.length = 0;
        list.push(...this.traffic.cars);
        for (const c of this.layout.parked) if (Math.hypot(c.x - this.eye.x, c.z - this.eye.z) < reach) list.push(c);
        this.fleet.draw(list, this.traffic.time, this.eye, range);
        const air = this.gfx.atmosphere.mood;
        this.backdrop.update(step, this.eye, q, air);
        for (const m of this.furniture.children) {
            const s = m.geometry.boundingSphere;
            m.visible = Math.hypot(s.center.x - this.eye.x, s.center.z - this.eye.z) - s.radius < range;
        }
        this.syncHomes(completed);
        this.sound?.update(step, state, air, { cars: this.traffic.cars, train: this.backdrop.trainAt, surface: surfaceAt(state.x, state.z), active: !this.paused, duck: !!globalThis.structon?.story?.holds });
        this.crowd.draw(this.people.people, this.eye, Math.min(range, 180));
        this.signals.draw(this.traffic);
    }
}

/** Enda kroken från vyn. Skapar gatulivet vid första anropet. */
export function updateStreetLife(view, state, dt, completed) {
    if (view.life === undefined) {
        const off = new URLSearchParams(globalThis.location?.search || '').get('liv') === 'av';
        view.life = off ? null : new StreetLife(view);
    }
    if (view.life && state) view.life.update(state, dt, completed);
}
