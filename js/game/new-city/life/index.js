/**
 * Gatulivet i den nya staden: trafik, signaler och gående.
 * Vyn anropar updateStreetLife en gång per bildruta. ?liv=av stänger av det.
 */

import * as THREE from 'three';
import { QUALITY_LEVELS } from '../../city-render/quality.js';
import { driveEnv } from '../vehicle.js';
import { Pedestrians } from './pedestrians.js';
import { Crowd, Fleet, SignalLights } from './render.js';
import { createAssist } from './safety.js';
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
        this.fleet = new Fleet(top.vehicles);
        this.crowd = new Crowd(top.pedestrians);
        this.signals = new SignalLights(this.traffic.net);
        this.group = new THREE.Group();
        this.group.name = 'street-life';
        this.group.add(this.fleet.group, this.crowd.mesh, this.signals.mesh);
        view.scene.add(this.group);
        const life = this;
        this.world = { get people() { return life.people.people; }, get cars() { return life.traffic.cars; } };
        if (!view.measure) driveEnv.assist = createAssist(this.world);
        this.eye = { x: 0, z: 0, fx: 0, fz: 1 };
    }

    get paused() {
        const g = globalThis.structon;
        return !!g && (g.isPaused || g.gameState !== 'drive') && this.gfx.fixedStep == null;
    }

    update(state, dt) {
        const q = this.gfx.quality, mood = this.gfx.mood, cam = this.gfx.camera;
        cam.getWorldDirection(dir);
        const l = Math.hypot(dir.x, dir.z) || 1;
        Object.assign(this.eye, { x: cam.position.x, z: cam.position.z * this.gfx.flip, fx: dir.x / l, fz: (dir.z * this.gfx.flip) / l });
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
        this.fleet.draw(this.traffic.cars, this.traffic.time, this.eye, range);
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
