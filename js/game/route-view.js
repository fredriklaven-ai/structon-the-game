/**
 * Ritar vägvisningen i 3D-staden: pilar på gatan och en ljuspelare över målet.
 */

import * as THREE from 'three';
import { plotBuildingPoint, plotSite } from './city.js';
import { pointAlong, remainingPoints } from './navigation.js';

const COLOR = '#38bdf8';
const SPACING = 4;
const VISIBLE_AHEAD = 110;
const MAX_ARROWS = Math.ceil(VISIBLE_AHEAD / SPACING) + 1;
const ROAD_Y = 0.2;
const RIBBON_SEGMENTS = 48;

function arrowGeometry() {
    // Pil i XZ-planet som pekar mot +Z.
    const shape = new THREE.Shape();
    shape.moveTo(0, 1.4);
    shape.lineTo(1.6, -0.1);
    shape.lineTo(1.6, -1.4);
    shape.lineTo(0, 0.1);
    shape.lineTo(-1.6, -1.4);
    shape.lineTo(-1.6, -0.1);
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(Math.PI / 2);
    return geometry;
}

function beamTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 128);
    gradient.addColorStop(0, 'rgba(255,255,255,0)');
    gradient.addColorStop(0.6, 'rgba(255,255,255,0.35)');
    gradient.addColorStop(1, 'rgba(255,255,255,0.8)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 4, 128);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function glowMaterial(options = {}) {
    return new THREE.MeshBasicMaterial({
        color: COLOR,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        ...options
    });
}

export class RouteView {
    constructor(scene) {
        this.group = new THREE.Group();
        this.group.visible = false;
        scene.add(this.group);

        this.arrows = new THREE.InstancedMesh(arrowGeometry(), glowMaterial({ opacity: 0.95 }), MAX_ARROWS);
        this.arrows.frustumCulled = false;
        this.arrows.renderOrder = 2;
        this.arrows.count = 0;
        this.group.add(this.arrows);

        const ribbonGeometry = new THREE.BufferGeometry();
        this.ribbonPositions = new THREE.BufferAttribute(new Float32Array(RIBBON_SEGMENTS * 18), 3);
        this.ribbonPositions.setUsage(THREE.DynamicDrawUsage);
        ribbonGeometry.setAttribute('position', this.ribbonPositions);
        this.ribbon = new THREE.Mesh(ribbonGeometry, glowMaterial({ color: '#0ea5e9', opacity: 0.32 }));
        this.ribbon.frustumCulled = false;
        this.ribbon.renderOrder = 1;
        this.group.add(this.ribbon);

        this.beacon = new THREE.Group();
        const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(1.4, 1.8, 90, 24, 1, true),
            glowMaterial({ map: beamTexture(), opacity: 0.6, fog: false, side: THREE.FrontSide })
        );
        beam.position.y = 45;
        this.beam = beam;
        this.marker = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0), glowMaterial({ color: '#7dd3fc', opacity: 1, fog: false }));
        const outline = new THREE.LineSegments(
            new THREE.EdgesGeometry(this.marker.geometry),
            new THREE.LineBasicMaterial({ color: '#0369a1', fog: false })
        );
        this.marker.add(outline);
        this.marker.scale.set(1, 1.4, 1);
        this.beacon.add(beam, this.marker);
        this.group.add(this.beacon);

        this.version = -1;
        this.matrix = new THREE.Matrix4();
        this.color = new THREE.Color();
        this.dim = new THREE.Color('#0b6fa8');
        this.bright = new THREE.Color('#ffffff');
        this.arrows.material.color.set('#ffffff');
        this.arrows.setColorAt(0, this.color.set(COLOR));
    }

    /** Band från bilen och framåt, med gering i hörnen. */
    _updateRibbon(points) {
        const half = 2;
        const y = ROAD_Y - 0.02;
        const count = Math.min(points.length - 1, RIBBON_SEGMENTS);
        const normal = (i) => {
            const a = points[i];
            const b = points[i + 1];
            const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
            return { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
        };
        const edge = (i) => {
            const n0 = normal(Math.max(0, i - 1));
            const n1 = normal(Math.min(count - 1, i));
            let mx = n0.x + n1.x;
            let mz = n0.z + n1.z;
            const len = Math.hypot(mx, mz) || 1;
            mx /= len;
            mz /= len;
            const width = half / Math.max(0.5, mx * n1.x + mz * n1.z);
            const p = points[i];
            return [[p.x + mx * width, y, p.z + mz * width], [p.x - mx * width, y, p.z - mz * width]];
        };
        const out = this.ribbonPositions.array;
        for (let i = 0; i < count; i++) {
            const [a0, a1] = edge(i);
            const [b0, b1] = edge(i + 1);
            out.set([...a0, ...a1, ...b0, ...b0, ...a1, ...b1], i * 18);
        }
        this.ribbonPositions.needsUpdate = true;
        this.ribbon.geometry.setDrawRange(0, Math.max(0, count) * 6);
    }

    sync(nav, time = performance.now() / 1000) {
        this.group.visible = !!nav && !nav.arrived;
        if (!this.group.visible) return;
        const { route, along } = nav;
        if (nav.version !== this.version) {
            this.version = nav.version;
            const goal = nav.place || plotBuildingPoint(plotSite(nav.plotId));
            this.beacon.position.set(goal.x, 0, goal.z);
        }
        this._updateRibbon(remainingPoints(route, along));

        // Pilarna ligger fast på gatan, räknade från målet.
        let count = 0;
        const first = Math.floor((route.length - along - 4.5) / SPACING);
        for (let k = first; k >= 0 && count < MAX_ARROWS; k--) {
            const s = route.length - k * SPACING;
            if (s - along > VISIBLE_AHEAD) break;
            const p = pointAlong(route, s);
            this.matrix.makeRotationY(p.heading).setPosition(p.x, ROAD_Y, p.z);
            this.arrows.setMatrixAt(count, this.matrix);
            const wave = 0.5 + 0.5 * Math.sin(k * 0.9 + time * 6);
            this.color.set(COLOR).lerp(this.dim, 0.35 * (1 - wave)).lerp(this.bright, 0.45 * wave);
            this.arrows.setColorAt(count, this.color);
            count++;
        }
        this.arrows.count = count;
        this.arrows.instanceMatrix.needsUpdate = true;
        if (this.arrows.instanceColor) this.arrows.instanceColor.needsUpdate = true;

        // Markören växer med avståndet så att den syns över taken.
        const here = pointAlong(route, along);
        const far = Math.hypot(here.x - this.beacon.position.x, here.z - this.beacon.position.z);
        const size = Math.max(0.6, Math.min(1.8, far / 80));
        this.marker.scale.set(size, size * 1.4, size);
        this.marker.position.y = Math.max(8, Math.min(24, far * 0.2)) + Math.sin(time * 2) * 0.6;
        this.beam.material.opacity = 0.25 + 0.4 * Math.max(0, Math.min(1, (far - 20) / 60));
        this.marker.rotation.y = time * 1.2;
    }
}
