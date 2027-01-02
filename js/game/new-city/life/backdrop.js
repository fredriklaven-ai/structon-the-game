/**
 * Levande bakgrund: tåg, pendelbåt, måsar, fladdrande flaggor och virvlande löv.
 */

import * as THREE from 'three';
import { MeshBuilder } from '../../city-render/batch.js';
import { makeRng } from '../../city-render/core.js';
import { patchMaterial } from '../../city-render/materials.js';
import { LEVEL } from '../street-plan.js';
import { FLOCKS, TRAIN, boatAt, trainAt } from './ambient.js';
import { Geo } from './models.js';

function trainMesh(library) {
    const set = new MeshBuilder(), L = TRAIN.carLength, total = L * TRAIN.cars;
    const body = set.get('gloss'), dark = set.get('darkglass'), trim = set.get('paint');
    for (let i = 0; i < TRAIN.cars; i++) {
        const z0 = -total / 2 + i * L + 0.3, z1 = z0 + L - 0.6;
        trim.box(-1.2, 0.3, z0 + 1, 1.2, 1.0, z1 - 1, '#26282a');
        body.box(-1.5, 1.0, z0, 1.5, 3.9, z1, '#b9bcbd');
        trim.box(-1.3, 3.9, z0 + 0.3, 1.3, 4.15, z1 - 0.3, '#6d7174');
        trim.box(-1.52, 1.25, z0, 1.52, 1.6, z1, '#2f4f6f', { top: false });
        for (let z = z0 + 1.5; z < z1 - 2.5; z += 3) {
            dark.box(-1.53, 2.1, z, 1.53, 3.2, z + 2.3, '#1c2226', { top: false });
            set.get('lamp').box(-1.54, 2.3, z + 0.2, 1.54, 3.0, z + 2.1, [0.09, 0.075, 0.05], { top: false });
        }
        for (const z of [z0 + 5.2, z1 - 6.6]) trim.box(-1.55, 1.05, z, 1.55, 3.3, z + 1.4, '#c9a227', { top: false });
    }
    for (const s of [-1, 1]) {
        const z = s * (total / 2 - 0.3);
        const [a, b] = s > 0 ? [z, z + 0.05] : [z - 0.05, z];
        trim.box(-1.4, 1.0, a, 1.4, 2.0, b, '#2f4f6f');
        dark.box(-1.2, 2.2, a, 1.2, 3.4, b, '#151a1e');
        for (const x of [-1, 1]) set.get('glow').box(x - 0.2, 1.5, a - 0.02, x + 0.2, 1.7, b + 0.02, [1, 0.9, 0.7]);
    }
    const m = set.mesh(library.city, { name: 'train' });
    m.matrixAutoUpdate = true;
    return m;
}

function boatMesh(library) {
    const set = new MeshBuilder(), hull = set.get('paint');
    // Skrov med spetsig för mot +z.
    const outline = [[-3, -11], [3, -11], [3.4, -4], [3.4, 5], [2.2, 9.5], [0, 12], [-2.2, 9.5], [-3.4, 5], [-3.4, -4]];
    const ring = (k, y) => outline.map(([x, z]) => [x * k, y, z * (0.9 + 0.1 * k)]);
    const lo = ring(0.85, -0.6), mid = ring(1, 0.5), hi = ring(1.02, 1.8);
    const side = (A, B, col) => {
        for (let i = 0; i < A.length; i++) {
            const j = (i + 1) % A.length;
            hull.quad(A[j], A[i], B[i], B[j], col);
        }
    };
    side(lo, mid, '#23384a');
    side(mid, hi, '#e4e1d8');
    for (let i = 1; i < hi.length - 1; i++) set.get('wood').tri(hi[0], hi[i + 1], hi[i], '#8a7258');
    hull.box(-2.6, 1.8, -8, 2.6, 4.2, 6, '#e4e1d8');
    set.get('darkglass').box(-2.63, 2.6, -7.4, 2.63, 3.7, 6.03, '#1c2226', { top: false });
    for (let z = -7; z < 5; z += 1.8) set.get('lamp').box(-2.65, 2.8, z, 2.65, 3.5, z + 1.3, [0.07, 0.055, 0.035], { top: false });
    hull.box(-2.8, 4.2, -8.4, 2.8, 4.4, 6.4, '#c9c6bd', { bottom: true });
    hull.box(-1.6, 4.4, 1.5, 1.6, 6.2, 5, '#e4e1d8');
    set.get('darkglass').box(-1.63, 5.1, 2, 1.63, 5.9, 5.03, '#1c2226', { top: false });
    hull.box(-0.5, 4.4, -3, 0.5, 6.4, -1.6, '#23384a');
    hull.box(-0.52, 5.6, -3.02, 0.52, 6.0, -1.58, '#c9a227');
    set.get('metal').cylinder(0, 6.2, 3, 0.06, 0.04, 2.5, '#555555', 5);
    const m = set.mesh(library.city, { name: 'boat' });
    m.matrixAutoUpdate = true;
    return m;
}

function gulls() {
    const g = new Geo();
    g.use(0, '#e8e8e4').box(0, 0, 0, 0.16, 0.14, 0.55, { bottom: true });
    for (const s of [-1, 1]) {
        const wing = (pts, col) => { g.use(0, col); g.face(pts, [0, -5, 0]); g.face(pts, [0, 5, 0], 0.8); };
        wing([[s * 0.05, 0, 0.15], [s * 0.45, 0.05, 0.12], [s * 0.45, 0.05, -0.12], [s * 0.05, 0, -0.12]], '#c4c8cc');
        wing([[s * 0.45, 0.05, 0.12], [s * 0.85, 0, -0.08], [s * 0.45, 0.05, -0.12]], '#55585c');
    }
    const rng = makeRng(12), data = [];
    // Varvad ordning så att alla flockar finns kvar när antalet halveras.
    for (let i = 0; i < 12; i++) for (const f of FLOCKS) if (i < f.n) data.push([f.x, 14 + rng() * 16, f.z, f.r * (0.4 + rng() * 0.6), rng() * 6.28, (rng() < 0.5 ? -1 : 1) * (0.15 + rng() * 0.15)]);
    const geo = g.build();
    geo.setAttribute('iOrbit', new THREE.InstancedBufferAttribute(new Float32Array(data.flatMap((d) => d.slice(0, 4))), 4));
    geo.setAttribute('iFly', new THREE.InstancedBufferAttribute(new Float32Array(data.flatMap((d) => d.slice(4))), 2));
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), 'gulls', {
        vertexPars: 'attribute vec4 iOrbit; attribute vec2 iFly; uniform float uTime;',
        begin: `{
            float a = iFly.x + uTime * iFly.y;
            float flap = sin(uTime * 7.0 + iFly.x * 10.0) * smoothstep(-0.2, 0.6, sin(uTime * 0.7 + iFly.x * 3.0));
            transformed.y += abs(transformed.x) * flap * 0.6;
            transformed *= 1.6;
            float h = a + sign(iFly.y) * 1.5708;
            vec2 q = vec2(transformed.x * cos(h) + transformed.z * sin(h), -transformed.x * sin(h) + transformed.z * cos(h));
            transformed = vec3(iOrbit.x + sin(a) * iOrbit.w + q.x, iOrbit.y + sin(a * 2.0) * 2.0 + transformed.y, iOrbit.z + cos(a) * iOrbit.w + q.y);
        }`,
        light: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.25 * uDaylight;'
    });
    const mesh = new THREE.InstancedMesh(geo, mat, data.length);
    mesh.frustumCulled = false;
    mesh.name = 'gulls';
    return mesh;
}

const FLAGS = [
    ['#3d5a80', '#c9a640'], // nordisk korsflagga
    ['#d8d4c8', '#3d5a80'],
    ['#D9A21B', '#2a2c2e']
];

function flags(list) {
    const g = new Geo();
    const W = 2.6, H = 1.6, NX = 16, NY = 10;
    for (const f of list) {
        const [bg, fg] = FLAGS[f.kind];
        for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) {
            const on = f.kind === 0 ? i === 5 || i === 6 || j === 4 || j === 5 : f.kind === 1 ? j >= 4 && j <= 5 : i >= 6 && i <= 9 && j >= 3 && j <= 6;
            g.use(0, on ? fg : bg);
            const b = g.count;
            for (const [a, c] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]) {
                g.use(0, on ? fg : bg, a / NX, c / NY, f.x * 0.37 + f.z * 0.11);
                g.v([f.x + (a / NX) * W, f.y - H + (c / NY) * H, f.z + (a / NX) * W * 0.6], [0.51, 0, -0.86]);
            }
            g.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
    }
    const geo = g.build();
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), 'flags', {
        vertexPars: 'attribute vec4 aPart; uniform float uTime; uniform float uWind;',
        begin: `{
            float k = aPart.y, sp = 4.0 + uWind * 6.0;
            float w = sin(uTime * sp - k * 7.0 + aPart.w) * 0.22 * k * (0.6 + uWind);
            transformed.z += w; transformed.x -= w * 0.5;
            transformed.y -= k * k * 0.5 * (1.0 - uWind);
        }`,
        light: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.2 * uDaylight;'
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'flags';
    return mesh;
}

/** Löv som virvlar i en låda runt kameran. */
function leaves(count) {
    const rng = makeRng(5);
    const geo = new THREE.PlaneGeometry(0.1, 0.06).rotateZ(0.6);
    geo.attributes.position.setX(0, -0.07); geo.attributes.position.setY(0, 0);
    geo.attributes.position.setX(1, 0); geo.attributes.position.setY(1, 0.04);
    geo.attributes.position.setX(2, 0); geo.attributes.position.setY(2, -0.04);
    geo.attributes.position.setX(3, 0.07); geo.attributes.position.setY(3, 0);
    const seeds = new Float32Array(count * 4).map(() => rng());
    geo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    const uniforms = { uEye: { value: new THREE.Vector3() }, uAmount: { value: 1 } };
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), 'leaves-air', {
        uniforms,
        vertexPars: 'attribute vec4 iSeed; uniform float uTime; uniform float uWind; uniform vec3 uEye; uniform float uAmount; varying float vLeaf;',
        begin: `{
            const vec3 B = vec3(44.0, 6.0, 44.0);
            float t = uTime * (0.6 + uWind * 2.0) + iSeed.w * 100.0;
            vec3 p = iSeed.xyz * B + vec3(t * 1.6, -t * (0.5 + iSeed.w * 0.4), t * 0.9 + sin(t + iSeed.x * 9.0) * 1.5);
            p.xz = mod(p.xz - uEye.xz + B.xz * 0.5, B.xz) - B.xz * 0.5 + uEye.xz;
            p.y = mod(p.y, B.y) + 0.1;
            float a = t * 3.0 + iSeed.y * 20.0;
            vec3 q = vec3(position.x * cos(a), position.x * sin(a), position.y + position.x * 0.3 * sin(a * 0.7));
            vLeaf = iSeed.x;
            // Löv nära kameran och vid lådans kant krymper bort.
            float d = length(p - uEye);
            transformed = p + q * step(iSeed.w, uAmount) * smoothstep(5.0, 9.0, d) * (1.0 - smoothstep(16.0, 22.0, d));
        }`,
        pars: 'varying float vLeaf;',
        color: 'diffuseColor.rgb = mix(vec3(0.45, 0.24, 0.04), vec3(0.3, 0.12, 0.03), vLeaf);',
        light: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.3 * uDaylight;'
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    mesh.name = 'leaves';
    return { mesh, uniforms };
}

export class Backdrop {
    constructor(library, layout) {
        this.group = new THREE.Group();
        this.group.name = 'backdrop-life';
        this.train = trainMesh(library);
        this.boat = boatMesh(library);
        this.gulls = gulls();
        this.gullCount = this.gulls.count;
        this.flags = flags(layout.flags);
        this.leaves = leaves(120);
        this.group.add(this.train, this.boat, this.gulls, this.flags, this.leaves.mesh);
        this.time = 0;
    }

    update(dt, eye, quality, mood) {
        this.time += dt;
        const t = trainAt(this.time), b = boatAt(this.time);
        this.trainAt = t;
        this.train.position.set(t.x, 0.25, t.z);
        const half = (TRAIN.cars * TRAIN.carLength) / 2;
        this.train.visible = t.z + half > TRAIN.portal && Math.hypot(t.x - eye.x, t.z - eye.z) < 700;
        this.boat.position.set(b.x, LEVEL.water + Math.sin(this.time * 1.3) * 0.05, b.z);
        this.boat.rotation.set(0, b.heading, Math.sin(this.time * 0.9) * 0.015);
        this.boat.visible = Math.hypot(b.x - eye.x, b.z - eye.z) < 700;
        const low = quality.id === 'low';
        this.gulls.count = low ? Math.ceil(this.gullCount / 2) : this.gullCount;
        this.gulls.visible = mood.rain < 0.5;
        this.leaves.mesh.count = low ? 50 : 120;
        this.leaves.uniforms.uEye.value.set(eye.x, eye.y || 0, eye.z);
        // Löv i luften där det finns lövträd.
        const leafy = (eye.x > -110 && eye.x < 330 && eye.z > -10 && eye.z < 300) || eye.z < -210;
        this.leaves.uniforms.uAmount.value = leafy ? (mood.rain > 0.5 ? 0.3 : 1) : 0;
        this.leaves.mesh.visible = leafy;
    }
}
