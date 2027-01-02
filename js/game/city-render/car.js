/**
 * Structons tjänstebil: en äldre mörkblå kombi med takräcke och stänkt smuts.
 * Fronten pekar mot +z. userData har wheels, tail, reverse och headlight.
 */

import * as THREE from 'three';
import { patchMaterial } from './materials.js';

export const CAR_COLOR = '#1e2c44';

// Profil i (z, y). Hjulhusen är urtag i underkanten.
function bodyShape() {
    const s = new THREE.Shape();
    s.moveTo(-2.15, 0.32);
    s.lineTo(-1.8, 0.3);
    s.absarc(-1.38, 0.34, 0.42, Math.PI + 0.1, -0.1, true);
    s.lineTo(0.96, 0.3);
    s.absarc(1.38, 0.34, 0.42, Math.PI + 0.1, -0.1, true);
    s.lineTo(2.15, 0.32);
    s.quadraticCurveTo(2.24, 0.45, 2.2, 0.68);
    s.quadraticCurveTo(2.16, 0.82, 1.95, 0.85);
    s.lineTo(1.0, 0.96);
    s.lineTo(-2.05, 1.0);
    s.quadraticCurveTo(-2.2, 0.98, -2.22, 0.85);
    s.quadraticCurveTo(-2.26, 0.55, -2.15, 0.32);
    return s;
}

function cabinShape() {
    const s = new THREE.Shape();
    s.moveTo(-2.12, 0.96);
    s.lineTo(1.02, 0.94);
    s.lineTo(0.35, 1.42);
    s.lineTo(-1.85, 1.44);
    s.quadraticCurveTo(-1.98, 1.4, -2.12, 0.96);
    return s;
}

function extrude(shape, width, bevel, taper = 0) {
    const g = new THREE.ExtrudeGeometry(shape, {
        depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8,
        bevelSegments: 4, curveSegments: 14
    });
    g.translate(0, 0, -(width - bevel * 2) / 2);
    g.rotateY(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), z = p.getZ(i);
        let k = 1 - taper * Math.max(0, (y - 0.95) / 0.5);
        // Avsmalning mot nos och bak.
        k *= 1 - 0.1 * Math.pow(Math.min(1, Math.abs(z) / 2.2), 4);
        p.setX(i, p.getX(i) * k);
    }
    return smooth(g);
}

/** Mjuka normaler över fasade kanter men behåll skarpa veck. */
function smooth(g) {
    const p = g.attributes.position, n = g.attributes.normal;
    const map = new Map();
    const key = (i) => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
    for (let i = 0; i < p.count; i++) {
        const k = key(i);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(i);
    }
    const out = new Float32Array(n.count * 3);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), acc = new THREE.Vector3();
    for (const list of map.values()) {
        for (const i of list) {
            a.fromBufferAttribute(n, i);
            acc.set(0, 0, 0);
            for (const j of list) {
                b.fromBufferAttribute(n, j);
                if (a.dot(b) > 0.6) acc.add(b);
            }
            acc.normalize().toArray(out, i * 3);
        }
    }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    return g;
}

function shadowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 8, 32, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,0.95)');
    grd.addColorStop(0.55, 'rgba(0,0,0,0.75)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

/** Slår ihop delar med samma material till en geometri. */
class Parts {
    constructor() { this.byMat = new Map(); }
    add(geo, mat, x = 0, y = 0, z = 0, rx = 0, rz = 0) {
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)).setPosition(x, y, z));
        if (!this.byMat.has(mat)) this.byMat.set(mat, []);
        this.byMat.get(mat).push(g);
        return this;
    }
    box(w, h, d, mat, ...rest) { return this.add(new THREE.BoxGeometry(w, h, d), mat, ...rest); }
    build(parent) {
        for (const [mat, list] of this.byMat) {
            const g = new THREE.BufferGeometry();
            for (const name of ['position', 'normal']) {
                const arr = new Float32Array(list.reduce((n, q) => n + q.attributes[name].array.length, 0));
                let o = 0;
                for (const q of list) { arr.set(q.attributes[name].array, o); o += q.attributes[name].array.length; }
                g.setAttribute(name, new THREE.BufferAttribute(arr, 3));
            }
            const m = new THREE.Mesh(g, mat);
            m.castShadow = true;
            m.receiveShadow = true;
            parent.add(m);
        }
        return parent;
    }
}

/** extra(parts, materials) kan lägga till delar på karossen. */
export function makeCar(color = CAR_COLOR, { rack = true, dirt = 1, extra = null } = {}) {
    const car = new THREE.Group();
    const paint = patchMaterial(new THREE.MeshPhysicalMaterial({
        color, roughness: 0.45, metalness: 0.25, clearcoat: 0.4, clearcoatRoughness: 0.15
    }), 'car-paint', {
        uniforms: { uDirt: { value: dirt } },
        vertexPars: 'varying vec3 vLocal;', vertex: 'vLocal = position;',
        pars: 'varying vec3 vLocal; uniform float uDirt;',
        color: `float dirtN = vnoise(vec2(vLocal.z * 5.0 + vLocal.x * 3.0, vLocal.y * 9.0)) * 0.6 + vnoise(vLocal.zy * 31.0 + vLocal.x * 17.0) * 0.4;
            float dirt = clamp((1.0 - smoothstep(0.25, 0.75, vLocal.y + (dirtN - 0.5) * 0.35)) * uDirt, 0.0, 0.85);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.1), dirt);`,
        rough: 'roughnessFactor = mix(roughnessFactor, 0.9, dirt);'
    });
    const compile = paint.onBeforeCompile;
    paint.onBeforeCompile = (sh) => {
        compile(sh);
        sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - dirt;\n#endif');
    };
    const std = (o) => patchMaterial(new THREE.MeshStandardMaterial(o), 'car');
    const glass = std({ color: '#0b0f13', roughness: 0.06, metalness: 0.4 });
    const trim = std({ color: '#1a1b1d', roughness: 0.7 });
    const chrome = std({ color: '#b8bbbe', roughness: 0.3, metalness: 0.9 });
    const plate = std({ color: '#b9b8b0', roughness: 0.5 });
    const head = std({ color: '#ffffff', emissive: '#fff1dc', emissiveIntensity: 2.5 });
    const tail = std({ color: '#550000', emissive: '#ff1206', emissiveIntensity: 1 });
    const reverse = std({ color: '#6a6664', emissive: '#ffffff', emissiveIntensity: 0 });

    const P = new Parts();
    P.add(extrude(bodyShape(), 1.8, 0.09), paint);
    P.add(extrude(cabinShape(), 1.6, 0.05, 0.16), glass);
    P.box(1.4, 0.07, 2.25, paint, 0, 1.47, -0.76);
    for (const side of [-1, 1]) {
        const lean = side * 0.22;
        P.box(0.05, 0.5, 0.1, trim, side * 0.765, 1.21, 0.0, 0, lean);
        P.box(0.06, 0.52, 0.14, paint, side * 0.765, 1.21, -1.0, 0, lean);
        P.box(0.08, 0.56, 0.2, paint, side * 0.765, 1.21, -1.93, 0.45, lean);
        P.box(0.06, 0.62, 0.07, paint, side * 0.765, 1.2, 0.7, -0.95, lean);
        P.box(0.18, 0.12, 0.12, trim, side * 0.97, 1.07, 0.78);
        P.box(0.03, 0.03, 0.16, trim, side * 0.905, 0.86, 0.2);
        P.box(0.03, 0.03, 0.16, trim, side * 0.905, 0.86, -0.8);
        P.box(0.03, 0.06, 1.85, trim, side * 0.905, 0.55, 0);
        // Lyktor.
        P.box(0.4, 0.14, 0.08, head, side * 0.58, 0.72, 2.25);
        P.box(0.2, 0.36, 0.08, trim, side * 0.7, 0.84, -2.265);
        P.box(0.17, 0.2, 0.08, tail, side * 0.7, 0.9, -2.275);
        P.box(0.17, 0.06, 0.08, reverse, side * 0.7, 0.76, -2.275);
        P.box(0.17, 0.04, 0.08, tail, side * 0.7, 0.7, -2.275);
        if (rack) {
            P.box(0.04, 0.04, 2.0, trim, side * 0.58, 1.56, -0.78);
            for (const z of [0.1, -1.65]) P.box(0.05, 0.08, 0.1, trim, side * 0.58, 1.52, z);
        }
    }
    if (rack) for (const z of [-0.3, -1.3]) P.box(1.4, 0.035, 0.07, chrome, 0, 1.6, z);
    P.box(1.5, 0.3, 3.8, trim, 0, 0.45, 0);
    P.box(0.7, 0.16, 0.05, trim, 0, 0.7, 2.28);
    P.box(1.7, 0.16, 0.14, trim, 0, 0.42, 2.24);
    P.box(1.7, 0.18, 0.14, trim, 0, 0.44, -2.27);
    P.box(0.62, 0.2, 0.03, trim, 0, 0.74, -2.315);
    P.box(0.48, 0.11, 0.03, plate, 0, 0.74, -2.325);
    P.box(0.5, 0.11, 0.03, plate, 0, 0.42, 2.32);
    P.box(0.4, 0.02, 0.03, trim, 0.1, 1.08, -2.15, 0, 0.15);
    P.add(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 8), chrome, 0.5, 0.3, -2.3, Math.PI / 2);
    extra?.(P, { paint, glass, trim, chrome, plate, head, tail, std });
    const body = P.build(new THREE.Group());
    car.add(body);

    const W = new Parts();
    const disc = (r, w, n) => new THREE.CylinderGeometry(r, r, w, n).rotateZ(Math.PI / 2);
    W.add(disc(0.34, 0.24, 20), trim).add(disc(0.22, 0.25, 16), chrome).add(disc(0.18, 0.26, 12), trim);
    for (let i = 0; i < 3; i++) W.box(0.27, 0.4, 0.05, chrome, 0, 0, 0, (i * Math.PI) / 3);
    const proto = W.build(new THREE.Group());
    const wheels = [];
    for (const [x, z] of [[-0.79, 1.38], [0.79, 1.38], [-0.79, -1.38], [0.79, -1.38]]) {
        const w = proto.clone();
        w.position.set(x, 0.34, z);
        car.add(w);
        wheels.push(w);
    }

    const blob = new THREE.Mesh(
        new THREE.PlaneGeometry(3.0, 6.4).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, color: '#000', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })
    );
    blob.position.y = 0.03;
    blob.renderOrder = 1;
    car.add(blob);

    const headlight = new THREE.SpotLight(0xfff0dc, 0, 45, 0.6, 0.6, 1.2);
    headlight.position.set(0, 0.8, 2.3);
    headlight.target.position.set(0, 0, 16);
    headlight.visible = false;
    car.add(headlight, headlight.target);

    Object.assign(car.userData, { wheels, tail, reverse, head, headlight, body, wheelRadius: 0.34 });
    return car;
}
