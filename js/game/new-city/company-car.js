/**
 * Structons tjänstebil: den mörkblå kombin med firmatext, stege på taket
 * och detaljer från en äldre bruksbil. Fronten pekar mot +z.
 */

import * as THREE from 'three';
import { patchMaterial } from '../city-render/materials.js';

const OCHRE = '#D9A21B';

function decal(text, w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    // Bilen står i den vända scenen, så texten ritas spegelvänd.
    g.translate(w, 0);
    g.scale(-1, 1);
    draw(g, text);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

function addDetails(P, { trim, chrome, paint, std }) {
    const ochre = std({ color: OCHRE, roughness: 0.5 });
    const alu = std({ color: '#a9adb0', roughness: 0.4, metalness: 0.7 });
    for (const s of [-1, 1]) {
        // Stänkskydd, dörrskarvar och firmans rand.
        for (const z of [0.93, -1.83]) P.box(0.24, 0.2, 0.02, trim, s * 0.79, 0.24, z);
        for (const z of [0.9, -0.02, -0.98]) P.box(0.012, 0.5, 0.015, trim, s * 0.903, 0.66, z);
        P.box(0.012, 0.045, 1.9, ochre, s * 0.905, 0.63, -0.02);
        // Stege på takräcket.
        P.box(0.04, 0.06, 2.9, alu, 0.12 + s * 0.2, 1.65, -0.75);
    }
    for (let z = -2.1; z < 0.7; z += 0.3) P.box(0.4, 0.03, 0.03, alu, 0.12, 1.65, z);
    P.box(0.46, 0.07, 0.05, ochre, 0.12, 1.65, -1.3);
    P.box(0.46, 0.07, 0.05, ochre, 0.12, 1.65, -0.3);
    // Antenn, dragkrok, grillribbor, bromsljus och spoiler.
    P.add(new THREE.CylinderGeometry(0.006, 0.01, 0.7, 4), trim, -0.5, 1.8, -1.75, -0.3);
    P.box(0.08, 0.08, 0.2, trim, 0, 0.36, -2.4);
    P.add(new THREE.SphereGeometry(0.035, 8, 6), chrome, 0, 0.43, -2.48);
    for (const y of [0.66, 0.7, 0.74]) P.box(0.66, 0.012, 0.02, chrome, 0, y, 2.31);
    P.box(1.3, 0.04, 0.16, paint, 0, 1.47, -1.93);
    P.box(1.0, 0.03, 0.02, ochre, 0, 0.6, -2.3);
}

export function makeCompanyCar(gfx) {
    const car = gfx.makeCar(undefined, { rack: true, dirt: 1, extra: addDetails });
    const u = car.userData;
    const side = decal('STRUCTON', 512, 96, (g, t) => {
        g.fillStyle = '#e8e2d4';
        g.font = 'bold 76px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(t, 256, 52);
    });
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ map: side, transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 'car');
    for (const s of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.15), mat);
        m.position.set(s * 0.908, 0.74, 0.45);
        m.rotation.y = (s * Math.PI) / 2;
        u.body.add(m);
    }
    const rear = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.116), mat);
    rear.position.set(0, 0.92, -2.3);
    rear.rotation.y = Math.PI;
    u.body.add(rear);
    const plate = decal('STR 104', 256, 60, (g, t) => {
        g.fillStyle = '#d8d6cc'; g.fillRect(0, 0, 256, 60);
        g.fillStyle = '#1d3f8a'; g.fillRect(0, 0, 26, 60);
        g.fillStyle = '#151515'; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(t, 140, 33);
    });
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.11), patchMaterial(new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 }), 'car'));
    pm.position.set(0, 0.74, -2.345);
    pm.rotation.y = Math.PI;
    u.body.add(pm);
    for (const w of u.wheels) w.rotation.order = 'YXZ';
    car.rotation.order = 'YXZ';
    return car;
}

/** Lägger fjädringens och körmodellens lägen på modellen. */
export function poseCar(car, state, pose) {
    const u = car.userData;
    car.position.set(state.x, pose.y, state.z);
    car.rotation.set(-pose.groundPitch, state.heading || 0, pose.groundRoll);
    // rotation.x < 0 lyfter nosen; rotation.z > 0 lutar taket mot -x, alltså vänster.
    u.body.rotation.set(-pose.pitch, 0, pose.roll);
    u.wheels.forEach((w, i) => {
        w.rotation.x = pose.spin;
        w.rotation.y = i < 2 ? pose.steer : 0;
        w.position.y = u.wheelRadius + pose.wheels[i] * 0.5;
    });
    const speed = state.speed || 0;
    u.tail.emissiveIntensity = state.braking ? 3 : 0.5;
    u.reverse.emissiveIntensity = state.reversing || speed < -0.2 ? 2.5 : 0;
}
