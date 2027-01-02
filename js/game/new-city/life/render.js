/**
 * Ritar trafik, gående och levande signaler. En instansierad mesh per
 * fordonsmodell och en för alla gående.
 */

import * as THREE from 'three';
import { rgb } from '../../city-render/batch.js';
import { patchMaterial } from '../../city-render/materials.js';
import { cityFurniture } from '../blocks.js';
import { LEVEL } from '../street-plan.js';
import { Geo, personModel, vehicleModels } from './models.js';

function instanced(geo, material, max, attrs, name) {
    const g = geo.clone();
    const mesh = new THREE.InstancedMesh(g, material, max);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (const [key, size] of Object.entries(attrs)) {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
        a.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute(key, a);
    }
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    return mesh;
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function put(mesh, i, x, y, z, heading, sx = 1, sy = sx, sz = sx) {
    M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, heading), S.set(sx, sy, sz));
    mesh.setMatrixAt(i, M);
}
function flush(mesh, n) {
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    for (const a of Object.values(mesh.geometry.attributes)) if (a.isInstancedBufferAttribute) a.needsUpdate = true;
}

// ---- Fordon ----
// iState: x broms, y blinkers (-1 vänster, 1 höger), z ljus på.
export function vehicleMaterial() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 });
    patchMaterial(mat, 'traffic', {
        vertexPars: 'attribute vec4 aPart; attribute vec3 iColor; attribute vec3 iState; varying vec4 vPart; varying vec3 vLocal;',
        vertex: `vLocal = position;
            float part = aPart.x;
            float on = 0.0;
            if (part > 2.5 && part < 3.5) on = iState.z;
            else if (part > 3.5 && part < 4.5) on = iState.z * (0.35 + iState.x * 1.65);
            else if (part > 4.5 && part < 5.5) on = step(0.5, -iState.y);
            else if (part > 5.5 && part < 6.5) on = step(0.5, iState.y);
            else if (part > 6.5 && part < 7.5) on = 1.0;
            vPart = vec4(part, on, 0.0, 0.0);
            #ifdef USE_COLOR
            if (part < 0.5) vColor.rgb *= iColor;
            #endif`,
        pars: 'varying vec4 vPart; varying vec3 vLocal;',
        color: `int part = int(vPart.x + 0.5);
            if (part == 0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.12, 0.1), (1.0 - smoothstep(0.25, 0.6, vLocal.y)) * 0.35);`,
        rough: 'roughnessFactor = part == 0 ? 0.32 : part == 2 || part == 9 ? 0.08 : part == 8 ? 0.35 : part == 1 ? 0.75 : 0.3;',
        emissive: `if (part == 3) totalEmissiveRadiance = vec3(1.0, 0.92, 0.8) * vPart.y * (0.6 + 3.0 * uLamps);
            else if (part == 4) totalEmissiveRadiance = vec3(1.0, 0.05, 0.02) * vPart.y * 2.2;
            else if (part == 5 || part == 6) totalEmissiveRadiance = vec3(1.0, 0.45, 0.03) * vPart.y * 4.0;
            else if (part == 7) totalEmissiveRadiance = vColorTint * 1.2;
            else if (part == 9) totalEmissiveRadiance = vec3(1.0, 0.85, 0.62) * (0.01 + 0.22 * uLamps * uLamps + 0.03 * uLamps) * (0.5 + 0.5 * smoothstep(1.7, 2.6, vLocal.y)) * (0.55 + 0.45 * smoothstep(1.6, 1.9, vLocal.y + 0.3 * step(0.6, fract(vLocal.z * 1.25))));`
    });
    const compile = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh) => {
        compile(sh);
        sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', 'float metalnessFactor = part == 0 ? 0.3 : part == 2 ? 0.5 : part == 9 ? 0.2 : part == 8 ? 0.8 : 0.0;');
    };
    return mat;
}

/** Mjuk skuggfläck under fordon och gående. */
function blobMaterial() {
    return new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
        vertexShader: `varying vec2 vQ; void main(){ vQ = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec2 vQ; void main(){ vec2 q = abs(vQ); float d = length(max(q - vec2(0.35, 0.5), 0.0) / vec2(0.65, 0.5)); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.6 * (1.0 - smoothstep(0.2, 1.0, d))); }`
    });
}

export class Fleet {
    constructor(max) {
        this.group = new THREE.Group();
        this.group.name = 'traffic';
        this.max = max;
        const mat = vehicleMaterial();
        this.meshes = {};
        for (const [type, geo] of Object.entries(vehicleModels())) {
            const m = instanced(geo, mat, max, { iColor: 3, iState: 3 }, `traffic:${type}`);
            this.meshes[type] = m;
            this.group.add(m);
        }
        const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
        this.blobs = instanced(plane, blobMaterial(), max, {}, 'traffic:shadows');
        this.blobs.castShadow = this.blobs.receiveShadow = false;
        this.blobs.renderOrder = 1;
        this.group.add(this.blobs);
    }

    /** list: [{ type, color, x, z, heading, halfWidth, halfLength, braking, blink, parked }] */
    draw(list, time, eye, range) {
        const n = {};
        let k = 0;
        const flash = (time * 1.5) % 1 < 0.5;
        for (const c of list) {
            const m = this.meshes[c.type];
            const i = n[c.type] || 0;
            if (i >= this.max || k >= this.max) continue;
            if (eye && Math.hypot(c.x - eye.x, c.z - eye.z) > range) continue;
            n[c.type] = i + 1;
            const y = c.y ?? LEVEL.road;
            put(m, i, c.x, y, c.z, c.heading);
            m.geometry.attributes.iColor.setXYZ(i, ...rgb(c.color));
            m.geometry.attributes.iState.setXYZ(i, c.braking ? 1 : 0, flash ? c.blink || 0 : 0, c.parked ? 0 : 1);
            put(this.blobs, k++, c.x, y + 0.03, c.z, c.heading, c.halfWidth + 0.45, 1, c.halfLength + 0.5);
        }
        for (const [type, m] of Object.entries(this.meshes)) flush(m, n[type] || 0);
        flush(this.blobs, k);
    }
}

// ---- Gående ----
const COATS = ['#2c3440', '#3b3d3f', '#6b5a48', '#4a5244', '#7a3b32', '#8a7a62', '#23262b', '#56657a', '#a08a4a', '#5c4a55'];
const LEGS = ['#23262c', '#2f3a4c', '#4a4640', '#1c1c1e', '#5a5448'];
const SKIN = ['#d9b49a', '#c49a7c', '#a67a5c', '#7a5640', '#e0bfa8'];
const HAIR = ['#2a211c', '#4a3626', '#8a6c48', '#b8a078', '#8c8a86', '#1a1716'];
const EXTRA = ['#1e2228', '#7a2a26', '#2c4a6a', '#6a4a30', '#3c5a48', '#8a7038', '#8f897c'];

const PERSON_PARS = `attribute vec4 aPart; attribute vec4 iAnim;`;
// iAnim: x stegfas, y utslag, z tillbehör (bitmask 1 väska, 2 paraply, 4 kappa), w frö.
const PERSON_MOVE = `{
    float acc = aPart.z;
    float bits = iAnim.z;
    bool bag = mod(bits, 2.0) > 0.5, umb = mod(floor(bits / 2.0), 2.0) > 0.5, coat = bits > 3.5;
    if ((acc > 0.5 && acc < 1.5 && !bag) || (acc > 1.5 && acc < 2.5 && !umb) || (acc > 2.5 && acc < 3.5 && !coat) || (acc > 3.5 && umb)) transformed = vec3(0.0, 1.0, 0.0);
    float j = aPart.y;
    if (abs(j) > 0.5) {
        bool arm = abs(j) > 1.5;
        float sw = sin(iAnim.x) * sign(j) * iAnim.y;
        float a = arm ? -sw * 0.3 : sw * 0.36;
        if (arm && j < 0.0 && bag) a *= 0.3;
        if (!arm && transformed.y < 0.49) {
            // Knät böjs när benet förs framåt.
            float k = max(0.0, -cos(iAnim.x) * sign(j)) * 0.7 * iAnim.y;
            vec2 r = transformed.yz - vec2(0.5, 0.0);
            transformed.yz = vec2(0.5, 0.0) + vec2(r.x * cos(k) - r.y * sin(k), r.x * sin(k) + r.y * cos(k));
        }
        vec2 q = transformed.yz - vec2(aPart.w, 0.0);
        float c = cos(a), s = sin(a);
        transformed.yz = vec2(aPart.w, 0.0) + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    }
    transformed.y += abs(cos(iAnim.x)) * 0.03 * iAnim.y;
}`;

function personMaterial() {
    return patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), 'people', {
        vertexPars: `${PERSON_PARS} attribute vec3 iCoat; attribute vec3 iLegs; attribute vec3 iSkin; attribute vec3 iHair; attribute vec3 iExtra;`,
        begin: PERSON_MOVE,
        vertex: `#ifdef USE_COLOR
            int role = int(aPart.x + 0.5);
            vColor.rgb *= role == 0 ? iCoat : role == 1 ? iLegs : role == 2 ? iSkin : role == 3 ? iHair : role == 5 ? iExtra : vec3(1.0);
            #endif`,
        light: 'reflectedLight.indirectDiffuse *= 1.25;'
    });
}

function personDepth() {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${PERSON_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${PERSON_MOVE}`);
    };
    m.customProgramCacheKey = () => 'people-depth';
    return m;
}

const choose = (list, seed, k) => rgb(list[Math.floor(((seed * k * 9301.7) % 1) * list.length)]);

export class Crowd {
    constructor(max) {
        this.max = max;
        this.mesh = instanced(personModel(), personMaterial(), max, { iAnim: 4, iCoat: 3, iLegs: 3, iSkin: 3, iHair: 3, iExtra: 3 }, 'people');
        this.mesh.customDepthMaterial = personDepth();
    }

    draw(list, eye, range) {
        const A = this.mesh.geometry.attributes;
        let i = 0;
        for (const p of list) {
            if (i >= this.max) break;
            if (eye && Math.hypot(p.x - eye.x, p.z - eye.z) > range) continue;
            const w = p.height * (0.95 + ((p.seed * 7.3) % 0.12));
            put(this.mesh, i, p.x, p.y, p.z, p.heading, w, p.height, w);
            A.iAnim.setXYZW(i, p.phase, p.gait, (p.bag ? 1 : 0) + (p.umbrella ? 2 : 0) + (p.seed > 0.55 ? 4 : 0), p.seed);
            A.iCoat.setXYZ(i, ...choose(COATS, p.seed, 1.3));
            A.iLegs.setXYZ(i, ...choose(LEGS, p.seed, 2.9));
            A.iSkin.setXYZ(i, ...choose(SKIN, p.seed, 4.1));
            A.iHair.setXYZ(i, ...choose(HAIR, p.seed, 5.7));
            A.iExtra.setXYZ(i, ...choose(EXTRA, p.seed, 8.3));
            i++;
        }
        flush(this.mesh, i);
    }
}

// ---- Signaler ----
const LAMP = [[1, 0.06, 0.03], [1, 0.5, 0.04], [0.08, 1, 0.45]];
const LIT = { red: [1, 0, 0], ready: [1, 1, 0], green: [0, 0, 1], amber: [0, 1, 0] };

/** Levande lyktor framför de fasta signalstolparna i gatumiljön. */
export class SignalLights {
    constructor(net) {
        const g = new Geo();
        this.lamps = [];
        for (const s of cityFurniture().signals) {
            let node = null;
            for (const n of net.nodes.values()) if (n.signal && Math.hypot(n.x - s.x, n.z - s.z) < 25) node = n;
            if (!node) continue;
            const axis = Math.abs(s.nx) > 0.5 ? 'ew' : 'ns';
            const ux = s.nz, uz = -s.nx;
            const at = (u, y, w) => [s.x + ux * u + s.nx * w, s.y + y, s.z + uz * u + s.nz * w];
            for (let i = 0; i < 3; i++) {
                const cy = 3.32 - i * 0.32, start = g.count;
                const pts = Array.from({ length: 10 }, (_, k) => { const a = (k / 10) * Math.PI * 2; return at(Math.cos(a) * 0.14, cy + Math.sin(a) * 0.14, 0.33); });
                g.face(pts, at(0, cy, 0));
                this.lamps.push({ node, axis, i, start, end: g.count });
            }
        }
        this.mesh = new THREE.Mesh(g.build(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
        this.mesh.name = 'signals';
        this.key = '';
    }

    draw(traffic) {
        const key = this.lamps.filter((l, i) => i % 3 === 0).map((l) => traffic.signal(l.node, l.axis)).join();
        if (key === this.key) return;
        this.key = key;
        const col = this.mesh.geometry.attributes.color;
        for (const l of this.lamps) {
            const k = LIT[traffic.signal(l.node, l.axis)][l.i] ? 3.5 : 0.03;
            const c = LAMP[l.i];
            for (let v = l.start; v < l.end; v++) col.setXYZ(v, c[0] * k, c[1] * k, c[2] * k);
        }
        col.needsUpdate = true;
    }
}
