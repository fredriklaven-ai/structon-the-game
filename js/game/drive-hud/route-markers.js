/**
 * Vägvisning ute i staden: diskreta pilar före svängar och en tunn markör vid målet.
 * Spelet anropar sync(nav) varje bildruta.
 */

import * as THREE from 'three';
import { NEW_CITY } from '../new-city/adapter.js';
import { arrowPoints, goalPoint } from './model.js';

const GOAL = '#E0A526', OWN = '#6C9BC4';
const MAX = 32;
const Y = NEW_CITY ? 0.1 : 0.2;
const SPACING = NEW_CITY ? 6 : 4.5;
const SIZE = NEW_CITY ? 1.15 : 1;
const LANE = NEW_CITY ? 1.6 : 0;

const flat = (o = {}) => new THREE.MeshBasicMaterial({ color: GOAL, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, ...o });

function chevron() {
    const s = new THREE.Shape();
    // Utsträckt i längdled så att formen syns från den låga kameran.
    [[0, 1.6], [1.1, -0.2], [1.1, -1.6], [0, 0.2], [-1.1, -1.6], [-1.1, -0.2]].forEach(([x, y], i) => (i ? s.lineTo(x * SIZE, y * SIZE) : s.moveTo(x * SIZE, y * SIZE)));
    s.closePath();
    return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2);
}

function fade() {
    const c = document.createElement('canvas');
    c.width = 2; c.height = 64;
    const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = grad; g.fillRect(0, 0, 2, 64);
    return new THREE.CanvasTexture(c);
}

export class RouteMarkers {
    constructor(scene) {
        this.group = new THREE.Group();
        this.group.visible = false;
        this.all = false;
        scene.add(this.group);

        this.arrows = new THREE.InstancedMesh(chevron(), flat({ opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), MAX);
        this.arrows.frustumCulled = false;
        this.arrows.renderOrder = 2;
        this.arrows.count = 0;

        this.beacon = new THREE.Group();
        this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true).translate(0, 0.5, 0), flat({ map: fade(), opacity: 0.8, fog: false }));
        this.marker = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), flat({ fog: false, depthTest: false, opacity: 0.95 }));
        this.marker.renderOrder = 10;
        this.marker.add(new THREE.LineSegments(new THREE.EdgesGeometry(this.marker.geometry), new THREE.LineBasicMaterial({ color: '#3a2a08', fog: false, depthTest: false, transparent: true })));
        this.marker.children[0].renderOrder = 11;
        this.ring = new THREE.Mesh(new THREE.RingGeometry(NEW_CITY ? 1.9 : 2.6, NEW_CITY ? 2.2 : 3, 40).rotateX(-Math.PI / 2), flat({ opacity: 0.8 }));
        this.ring.position.y = Y;
        this.beacon.add(this.beam, this.marker, this.ring);
        this.group.add(this.arrows, this.beacon);
        this.matrix = new THREE.Matrix4();
    }

    sync(nav, time = performance.now() / 1000) {
        this.group.visible = !!nav && !nav.arrived;
        if (!this.group.visible) return;
        const color = nav.story ? GOAL : OWN;
        for (const m of [this.arrows, this.beam, this.marker, this.ring]) m.material.color.set(color);

        const points = arrowPoints(nav.route, nav.along, { all: this.all }, SPACING, LANE).slice(0, MAX);
        points.forEach((p, i) => this.arrows.setMatrixAt(i, this.matrix.makeRotationY(p.heading).setPosition(p.x, Y, p.z)));
        this.arrows.count = points.length;
        this.arrows.instanceMatrix.needsUpdate = true;

        const goal = goalPoint(nav.place || nav.plotId);
        if (!goal) return;
        this.beacon.position.set(goal.x, 0, goal.z);
        const far = nav.remaining;
        const k = Math.max(0.8, Math.min(7, far / 40));
        const height = Math.max(8, Math.min(50, 4 + far * 0.1));
        this.marker.scale.set(k * 0.8, k * 1.2, k * 0.8);
        this.marker.position.y = height + Math.sin(time * 2) * 0.2 * k;
        this.marker.rotation.y = time;
        this.beam.scale.set(0.25 + k * 0.2, height * 1.8, 0.25 + k * 0.2);
        this.beam.material.opacity = 0.25 + 0.5 * Math.max(0, Math.min(1, (far - 20) / 80));
    }
}
