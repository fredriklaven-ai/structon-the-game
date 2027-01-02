/**
 * Sammanhållande rendering för 3D-staden. Känner inte till någon särskild karta.
 *
 * const gfx = new CityRenderer(scene, camera, renderer, { mirrored, mood, quality });
 * gfx.build({
 *     network,            // createNetwork([...]) från network.js
 *     bounds,             // { x0, x1, z0, z1 }
 *     groundAt(x, z),     // marktyp ur GROUND_TYPES eller null för vatten
 *     buildings,          // [{ x0, x1, z0, z1, floors, style, seed, ... }]
 *     furniture,          // placeStreetFurniture(network) eller egen lista
 *     blockers,           // extra hinder för kameran [{ x0, x1, z0, z1, height }]
 *     backdrop            // { x, z, radius } eller utelämnad
 * });
 * gfx.setMood('regn', 2);
 */

import * as THREE from 'three';
import { Atmosphere, sharedUniforms } from './atmosphere.js';
import { MaterialLibrary, patchMaterial } from './materials.js';
import { MeshBuilder } from './batch.js';
import { KIND } from './surfaces.js';
import { PostPipeline } from './post.js';
import { buildStreets } from './streets.js';
import { BuildingField, buildBuilding } from './buildings.js';
import { buildBackdrop, buildProps } from './props.js';
import { BakedShadows, Rain, StreetLights } from './effects.js';
import { makeCar } from './car.js';
import { SCALE, cameraClearance } from './core.js';
import { DEFAULT_MOOD, MOODS, MOOD_ORDER, isMood } from './moods.js';
import { FrameBudget, QUALITY_LEVELS, QUALITY_STORAGE_KEY, isQuality, lowerQuality, nextQuality, resolveQuality, withinBudget } from './quality.js';

export * from './core.js';
export * from './moods.js';
export * from './quality.js';
export * from './facade.js';
export * from './network.js';
export { placeStreetFurniture } from './placement.js';
export { MeshBuilder, ChunkedBuilder, frame, facing } from './batch.js';
export { buildBuilding, addBuilding, BuildingField } from './buildings.js';
export { buildStreets, GROUND_TYPES } from './streets.js';
export { buildProps, addSiteSign, addSiteFence, addProp, addLamp } from './props.js';

export const CAMERA = { back: 6.2, height: 2.1, lookAhead: 5, lookHeight: 1.7, fov: 55, fovFast: 62, fastSpeed: 25 };

function readStored() {
    try { return window.localStorage.getItem(QUALITY_STORAGE_KEY); } catch { return null; }
}

function store(id) {
    try { window.localStorage.setItem(QUALITY_STORAGE_KEY, id); } catch { /* privat läge */ }
}

function deviceInfo(renderer) {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
        gpu: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''),
        mobile: !!window.matchMedia?.('(pointer: coarse)').matches,
        cores: navigator.hardwareConcurrency || 4,
        memory: navigator.deviceMemory || 8,
        maxTextureSize: renderer.capabilities.maxTextureSize
    };
}

export class CityRenderer {
    /**
     * options: mirrored (bilden speglas i sidled), flipZ (världen vänds i z så att
     * +z norr hamnar rätt i Three.js; root bär då allt i spelkoordinater), mood, quality, camera,
     * controls (DOM-element för knapparna), search (adressens frågedel).
     */
    constructor(scene, camera, renderer, options = {}) {
        this.scene = scene;
        this.camera = camera;
        this.renderer = renderer;
        this.options = options;
        this.cameraRig = { ...CAMERA, ...options.camera };
        const search = options.search ?? window.location.search;
        const params = new URLSearchParams(search);
        const choice = isQuality(options.quality) ? { id: options.quality, auto: false }
            : resolveQuality({ search, stored: readStored(), device: deviceInfo(renderer) });
        this.auto = choice.auto;
        this.quality = QUALITY_LEVELS[choice.id];
        this.budget = new FrameBudget({ minFps: this.quality.minFps });
        camera.fov = this.cameraRig.fov;
        camera.near = 0.3;
        camera.far = 2400;
        camera.updateProjectionMatrix();

        const urlMood = params.get('mood');
        this.flip = options.flipZ ? -1 : 1;
        this.atmosphere = new Atmosphere(scene, renderer, isMood(urlMood) ? urlMood : options.mood || DEFAULT_MOOD, { flipZ: !!options.flipZ });
        this.atmosphere.setQuality(this.quality);
        this.library = new MaterialLibrary(renderer, { mirrored: !!options.mirrored || !!options.flipZ, quality: this.quality });
        this.post = new PostPipeline(renderer);
        this.post.configure(this.quality);
        this.atmosphere.onChange((m, settled) => {
            this.post.setMood(m);
            if (settled) this.bakeShadows();
        });

        this.world = new THREE.Group();
        this.world.name = 'city';
        this.root = scene;
        if (options.flipZ) {
            this.root = new THREE.Group();
            this.root.name = 'game-space';
            this.root.scale.z = -1;
            this.root.updateMatrixWorld(true);
            scene.add(this.root);
        }
        this.root.add(this.world);
        this.rain = new Rain();
        this.rain.setCount(this.quality.rainDrops);
        scene.add(this.rain.mesh);

        this.blockers = [];
        this.stats = { fps: 0, drawCalls: 0, triangles: 0 };
        this.time = 0;
        this.last = 0;
        this.dt = 0;
        this.cam = null;
        if (params.get('stats') === '1' || options.stats) this.showStats();
    }

    get sun() { return this.atmosphere.sun; }
    get mood() { return this.atmosphere.moodId; }

    /** Byter ljusläge. duration i sekunder tonar över mjukt. */
    setMood(id, duration = 0) {
        const resolved = this.atmosphere.setMood(id, duration);
        this.syncButtons();
        return resolved;
    }

    build(map) {
        this.map = map;
        this.field = new BuildingField(this.library, map.buildings || [], map.fieldOptions);
        this.blockers = [...this.field.buildings.map((b) => ({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, height: b.y + b.height })), ...(map.blockers || [])];
        this.streets = (map.buildStreets || buildStreets)(this.library, map);
        this.props = buildProps(this.library, map.furniture);
        this.lights = new StreetLights(this.props.lights);
        this.world.add(this.streets, this.field.group, this.props.group, this.lights.group);
        if (map.backdrop) {
            this.world.add(buildBackdrop(this.library, map.backdrop));
            sharedUniforms.uFogEnd.value = Math.max(1100, map.backdrop.radius * 2.5);
            this.camera.far = Math.max(2400, map.backdrop.radius * 4);
            this.camera.updateProjectionMatrix();
        }
        const flipRect = (b) => ({ ...b, z0: -b.z1, z1: -b.z0 });
        this.shadows = this.flip < 0 ? new BakedShadows(this.blockers.map(flipRect), flipRect(map.bounds)) : new BakedShadows(this.blockers, map.bounds);
        this.applyQuality();
        this.mountControls();
        return this.world;
    }

    makeCar(color, opts) {
        this.car = makeCar(color, opts);
        this.car.userData.headlight.visible = this.quality.headlights;
        return this.car;
    }

    buildBuilding(desc, lod = 0) {
        return buildBuilding(this.library, desc, lod);
    }

    /**
     * Klär en befintlig, statisk modell av enfärgade delar i PBR-ytor och slår
     * ihop den till ett enda objekt i stadens material. Formen behålls.
     * Delar med egen textur lämnas orörda.
     */
    dress(root) {
        root.updateMatrixWorld(true);
        const toLocal = new THREE.Matrix4().copy(root.matrixWorld).invert();
        const set = new MeshBuilder();
        const hsl = {};
        const size = new THREE.Vector3();
        const done = [];
        root.traverse((node) => {
            const mat = node.material;
            if (!node.isMesh || !mat?.isMeshStandardMaterial || mat.userData.cityPatched) return;
            // Delar med egen data behålls som de är, till exempel stommen i spelarens hus.
            if (Object.keys(node.userData).length) return;
            mat.color.getHSL(hsl, THREE.SRGBColorSpace);
            node.geometry.computeBoundingBox();
            node.geometry.boundingBox.getSize(size);
            const flat = size.y < 0.3 && size.x > 3 && size.z > 3;
            const green = hsl.h > 0.17 && hsl.h < 0.42 && hsl.s > 0.12;
            let key = null;
            if (mat.map) key = flat ? 'gravel' : null;
            else if (mat.roughness < 0.3) key = null;
            else if (green && flat) key = 'grass';
            else if (flat) key = 'gravel';
            else if (green && mat.metalness > 0.1) key = 'roofmetal';
            else if (mat.metalness < 0.2 && !green && Math.max(size.x, size.y, size.z) > 1.2) key = hsl.l < 0.6 ? 'stone' : 'plaster';
            else if (mat.metalness < 0.2 && !green && mat.roughness >= 0.95) key = 'concrete';

            if (mat.map && !key) {
                patchMaterial(mat, 'plain');
                mat.needsUpdate = true;
                return;
            }
            const c = mat.color.clone();
            let pen;
            if (key) {
                pen = set.get(key);
                if (key === 'grass') c.setRGB(1, 1, 1);
                else if (key === 'gravel') c.setRGB(0.9, 0.85, 0.8);
                else c.multiplyScalar(key === 'plaster' ? 0.8 : 1.1);
            } else if (mat.roughness < 0.3) {
                pen = set.get('darkglass');
                c.multiplyScalar(0.6);
            } else {
                if (hsl.s > 0.5) c.setHSL(hsl.h, hsl.s * 0.65, hsl.l * 0.85, THREE.SRGBColorSpace);
                pen = set.custom([KIND.PAINT, 0, mat.roughness, mat.metalness]);
            }
            const m = new THREE.Matrix4().multiplyMatrices(toLocal, node.matrixWorld);
            pen.geometry(node.geometry, m, [c.r, c.g, c.b]);
            done.push(node);
        });
        for (const n of done) {
            n.removeFromParent();
            n.geometry.dispose();
        }
        if (done.length) {
            const mesh = set.mesh(this.library.city, { name: 'dressed' });
            mesh.matrixAutoUpdate = true;
            root.add(mesh);
        }
        return root;
    }

    bakeShadows() {
        if (!this.shadows) return;
        if (this.quality.bakedShadows) this.shadows.bake(this.atmosphere.lightDir);
        else this.shadows.disable();
    }

    applyQuality() {
        const q = this.quality;
        this.rain.setCount(q.rainDrops);
        if (this.car) this.car.userData.headlight.visible = q.headlights;
        if (!this.field) return;
        this.props.trees.setDensity(q.treeDensity);
        this.lights.setRealLights(q.id !== 'low');
        for (const ch of this.field.chunks) {
            if (ch.levels[ch.level]) ch.levels[ch.level].visible = false;
            ch.level = -1;
        }
        this.bakeShadows();
    }

    setQuality(id, { save = true } = {}) {
        if (!isQuality(id)) return;
        if (save) {
            this.auto = false;
            store(id);
        }
        this.quality = QUALITY_LEVELS[id];
        this.library.setQuality(this.quality);
        this.atmosphere.setQuality(this.quality);
        this.post.configure(this.quality);
        this.applyQuality();
        this.budget = new FrameBudget({ minFps: this.quality.minFps });
        this.syncButtons();
    }

    mountControls() {
        const host = this.options.controls;
        if (!host || this.buttons) return;
        const row = document.createElement('div');
        row.className = 'city-gfx-controls';
        const css = document.createElement('style');
        css.textContent = `.city-gfx-controls{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.city-gfx-controls .btn{height:26px;min-height:0;min-width:0;padding:0 10px;font-size:11px;white-space:nowrap}
@media (max-width:600px){.city-gfx-controls .btn{padding:0 8px;font-size:10px;letter-spacing:0}}`;
        row.appendChild(css);
        const make = (id, title, fn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.id = id;
            b.className = 'btn btn-secondary';
            b.title = title;
            Object.assign(b.style, { height: '26px', minHeight: '0', padding: '0 10px', fontSize: '11px', whiteSpace: 'nowrap' });
            b.addEventListener('click', (e) => {
                fn();
                // Släpp fokus efter musklick så att mellanslag fortsätter bromsa.
                if (e.detail > 0) b.blur();
            });
            b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
            row.appendChild(b);
            return b;
        };
        this.buttons = {
            quality: make('drive-quality-btn', 'Byt grafikkvalitet i staden', () => this.setQuality(nextQuality(this.quality.id))),
            mood: make('drive-mood-btn', 'Byt ljus och väder i staden', () => this.setMood(MOOD_ORDER[(MOOD_ORDER.indexOf(this.mood) + 1) % MOOD_ORDER.length], 1.5))
        };
        host.appendChild(row);
        this.syncButtons();
    }

    syncButtons() {
        if (!this.buttons) return;
        this.buttons.quality.textContent = `Grafik: ${this.quality.label}`;
        this.buttons.mood.textContent = `Ljus: ${MOODS[this.mood].label}`;
    }

    showStats() {
        const el = document.createElement('pre');
        el.id = 'city-stats';
        Object.assign(el.style, {
            position: 'fixed', right: '12px', top: '84px', margin: '0', padding: '6px 10px', zIndex: '50',
            background: 'rgba(0,0,0,0.7)', color: '#cfe', font: '12px/1.4 monospace', pointerEvents: 'none', borderRadius: '4px'
        });
        document.body.appendChild(el);
        this.statsEl = el;
        this.statsClock = { t: 0, n: 0 };
        // Dölj mätaren när staden inte ritas, till exempel i byggläget.
        setInterval(() => { el.hidden = performance.now() / 1000 - this.last > 3; }, 1000);
    }

    follow(car, state, dt) {
        const R = this.cameraRig;
        const heading = state.heading || 0;
        const y = state.y ?? SCALE.roadY;
        car.position.set(state.x, y, state.z);
        car.rotation.y = heading;
        const speed = state.speed || 0;

        let c = this.cam;
        const jump = !c || Math.hypot(state.x - c.x, state.z - c.z) > 15;
        if (jump) c = this.cam = { x: state.x, z: state.z, heading, back: R.back, speed: 0, fast: 0 };
        const moved = (state.x - c.x) * Math.sin(heading) + (state.z - c.z) * Math.cos(heading);
        const u = car.userData;
        for (const w of u.wheels || []) w.rotation.x += moved / (u.wheelRadius || 0.34);
        if (u.tail) u.tail.emissiveIntensity = Math.abs(speed) < Math.abs(c.speed) - 0.05 || speed === 0 ? 1.2 : 0.5;
        if (u.reverse) u.reverse.emissiveIntensity = speed < -0.2 ? 2 : 0;
        if (u.headlight) u.headlight.intensity = 60 * sharedUniforms.uLamps.value;
        c.x = state.x;
        c.z = state.z;
        c.speed = speed;

        let diff = heading - c.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        c.heading += Math.abs(diff) > 2.5 ? diff : diff * (1 - Math.exp(-dt * 7));

        const free = cameraClearance(this.blockers, state.x, state.z, c.heading, R.back, R.height);
        c.back = jump || free < c.back ? free : c.back + (free - c.back) * (1 - Math.exp(-dt * 3));
        // När kameran trycks in höjs den något.
        const lift = (1 - c.back / R.back) * 1.2;
        const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
        this.placeCamera(state.x - fx * c.back, y + R.height + lift, state.z - fz * c.back, state.x + fx * R.lookAhead, y + R.lookHeight, state.z + fz * R.lookAhead);
        c.fast += (Math.min(1, Math.abs(speed) / R.fastSpeed) - c.fast) * (1 - Math.exp(-dt * 2));
        const fov = R.fov + (R.fovFast - R.fov) * c.fast;
        if (Math.abs(fov - this.camera.fov) > 0.01) {
            this.camera.fov = fov;
            this.camera.updateProjectionMatrix();
        }
        this.camera.updateMatrixWorld();
    }

    /** Ställer kameran i spelkoordinater. */
    placeCamera(x, y, z, tx, ty, tz) {
        this.camera.position.set(x, y, z * this.flip);
        this.camera.lookAt(tx, ty, tz * this.flip);
    }

    /** Stegar klockan. fixedStep används vid inspelning bild för bild. */
    tick() {
        const now = performance.now() / 1000;
        const raw = this.last ? now - this.last : 1 / 60;
        this.last = now;
        if (this.auto && this.fixedStep == null && this.budget.sample(raw)) {
            const lower = lowerQuality(this.quality.id);
            if (lower) this.setQuality(lower, { save: false });
        }
        if (this.statsClock) { this.statsClock.t += raw; this.statsClock.n++; }
        const dt = this.fixedStep ?? Math.min(raw, 0.1);
        this.time += dt;
        this.dt = dt;
        return dt;
    }

    cull() {
        if (!this.field) return;
        const x = this.camera.position.x, z = this.camera.position.z * this.flip;
        const view = this.quality.viewDistance;
        // Lådorna i fjärran får synas en bit bortom siktavståndet för detaljer.
        this.field.update(x, z, this.quality, view * 1.6);
        const limit = (group, d) => {
            for (const m of group.children) {
                if (!m.geometry) continue;
                const b = m.geometry.boundingBox;
                m.visible = Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)) < d;
            }
        };
        limit(this.props.group, view);
        limit(this.props.details, Math.min(view, this.quality.lod[1]));
        for (const m of this.streets.children) {
            if (m.name.startsWith('streets:')) {
                const b = m.geometry.boundingBox;
                m.visible = Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)) < view * 1.6;
            }
        }
    }

    render(state) {
        const r = this.renderer;
        const x = state?.x ?? this.camera.position.x, z = state?.z ?? this.camera.position.z * this.flip;
        const heading = state?.heading || 0;
        this.atmosphere.update(this.camera, x, z * this.flip, this.flip < 0 ? Math.PI - heading : heading, this.time, this.dt);
        this.cull();
        this.lights?.update(x, z, this.dt);
        this.rain.update();

        const autoReset = r.info.autoReset;
        r.info.autoReset = false;
        r.info.reset();
        const exposure = r.toneMappingExposure;
        if (this.post.active) {
            this.post.render(this.scene, this.camera, this.time);
        } else {
            r.toneMappingExposure = this.atmosphere.mood.exposure * 1.5;
            this.post.renderDirect(this.scene, this.camera);
            r.toneMappingExposure = exposure;
        }
        r.setRenderTarget(null);
        this.stats.drawCalls = r.info.render.calls;
        this.stats.triangles = r.info.render.triangles;
        r.info.autoReset = autoReset;

        const sc = this.statsClock;
        if (sc && (sc.t > 0.5 || !this.statsEl.textContent)) {
            this.stats.fps = sc.t ? sc.n / sc.t : 0;
            sc.t = sc.n = 0;
            const b = this.quality.budget;
            this.statsEl.textContent = `${this.stats.fps.toFixed(0)} fps  ${this.quality.label}\nritanrop  ${this.stats.drawCalls} / ${b.drawCalls}\ntrianglar ${Math.round(this.stats.triangles / 1000)}k / ${b.triangles / 1000}k`;
            this.statsEl.style.color = withinBudget(this.stats, this.quality) ? '#cfe' : '#f99';
        }
    }
}
