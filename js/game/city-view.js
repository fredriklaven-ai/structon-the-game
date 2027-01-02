/**
 * Stadsscen för körning mellan fastigheter.
 * Three.js-stad med gator, fasader, bil och dagsljus. En mer detaljerad
 * webbläsarstad, inte en storfilmsproduktion.
 */

import { LegacyCityRenderer } from './city-render/legacy.js';
import { NEW_CITY } from './new-city/adapter.js';
import { NewCityView } from './new-city/view.js';
import * as THREE from 'three';
import { CITY_PLOTS, LANDMARKS, LANDMASSES, RAIL_BRIDGE, ROADS, ROAD_HALF_WIDTH, cityGroundHeight, isLand, isWater, plotBuildingPoint, plotSite } from './city.js';
import { MATERIALS } from '../engine/materials.js';
import { frameCladdingSpec, frameFloorLevels, playerBuildingSpec, structureBounds } from './development.js';

const SIDEWALK = 2.35;
const CURB = 0.16;

function hash(n) {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
}

function canvasTexture(width, height, paint, repeatX = 1, repeatY = 1) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

function finishedFacadeTexture(kind, floors, seed) {
    const rows = Math.max(2, floors);
    return canvasTexture(256, 128 * rows, (ctx, w, h) => {
        if (kind === 'wood') {
            ctx.fillStyle = '#9a4034';
            ctx.fillRect(0, 0, w, h);
            for (let y = 0; y < h; y += 10) {
                const tone = 132 + Math.floor(hash(seed + y) * 24);
                ctx.fillStyle = `rgb(${tone},${tone - 70},${tone - 78})`;
                ctx.fillRect(0, y, w, 7);
            }
        } else if (kind === 'brick') {
            ctx.fillStyle = '#8d5340';
            ctx.fillRect(0, 0, w, h);
        } else if (kind === 'glass') {
            ctx.fillStyle = '#6d7c88';
            ctx.fillRect(0, 0, w, h);
        } else {
            ctx.fillStyle = '#9aa0a4';
            ctx.fillRect(0, 0, w, h);
        }
        const cols = kind === 'glass' ? 4 : 3;
        const marginX = 28;
        const gapX = 22;
        const cellW = (w - marginX * 2 - gapX * (cols - 1)) / cols;
        const rowH = h / rows;
        const cellH = Math.min(36, rowH * 0.38);
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const x = marginX + col * (cellW + gapX);
                const y = row * rowH + rowH * 0.22;
                ctx.fillStyle = kind === 'glass' ? '#d5e4ee' : '#f3e2b8';
                ctx.fillRect(x, y, cellW, cellH);
                ctx.strokeStyle = '#f7f1e6';
                ctx.lineWidth = 3;
                ctx.strokeRect(x, y, cellW, cellH);
            }
        }
        ctx.fillStyle = '#3d2a22';
        ctx.fillRect(w / 2 - 16, h - 34, 32, 34);
    });
}

function gravelTexture() {
    return canvasTexture(64, 64, (ctx, w, h) => {
        ctx.fillStyle = '#8b8176';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 140; i++) {
            const shade = 110 + Math.floor(hash(i + 15) * 50);
            ctx.fillStyle = `rgb(${shade},${shade - 8},${shade - 16})`;
            ctx.fillRect(hash(i) * w, hash(i + 5) * h, 2, 2);
        }
    }, 4, 4);
}

export class CityView {
    constructor(renderer) {
        if (NEW_CITY) return new NewCityView(renderer);
        this.renderer = renderer;
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(60, 1, 0.3, 1600);
        this.car = null;
        this.built = false;
        this.plotGroups = {};
        this.plotLooks = {};
        // Ljus, himmel, material och efterbehandling sköts av city-render.
        this.gfx = new LegacyCityRenderer(this.scene, this.camera, renderer);
        this.sun = this.gfx.sun;
    }

    resize(width, height) {
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
    }

    ensureBuilt() {
        if (this.built) return;
        this.built = true;
        this.gfx.build();
        this._addLandmarks();
        this._addPlots();
        this.car = this.gfx.makeCar();
        this.scene.add(this.car);
    }

    _labelSprite(text, color = '#f4efe4') {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 128;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'rgba(28, 32, 36, 0.78)';
        ctx.fillRect(16, 28, 480, 72);
        // Körvyn speglas i sidled, så texten ritas spegelvänd här.
        ctx.translate(512, 0);
        ctx.scale(-1, 1);
        ctx.fillStyle = color;
        ctx.font = 'bold 42px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 256, 64);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
        sprite.scale.set(9, 2.2, 1);
        return sprite;
    }

    _addLandmarks() {
        for (const model of [this._makeStation(), this._makeTracks(), this._makeCentralplan(), this._makePalace()]) {
            this.gfx.dress(model);
            this.scene.add(model);
        }

        const labels = [
            ['Centralstationen', -3.4, 18.8, 61.2],
            ['Kungliga slottet', 28.4, 14.2, 17.4]
        ];
        for (const [text, x, y, z] of labels) {
            const sprite = this._labelSprite(text);
            sprite.position.set(x, y, z);
            this.scene.add(sprite);
        }
    }

    _box(w, h, d, material, x, y, z) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }

    _clockFace(group, x, y, z, yaw, face, ink) {
        const dial = new THREE.Mesh(new THREE.CircleGeometry(0.72, 24), face);
        dial.position.set(x, y, z);
        dial.rotation.y = yaw;
        group.add(dial);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.06, 8, 24), ink);
        ring.position.set(x, y, z);
        ring.rotation.y = yaw;
        group.add(ring);
        const hour = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.04), ink);
        const minute = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 0.04), ink);
        hour.position.set(x, y, z);
        minute.position.set(x, y, z);
        hour.rotation.y = yaw;
        minute.rotation.y = yaw;
        hour.rotation.z = 0.7;
        minute.rotation.z = -0.35;
        hour.translateY(0.16);
        minute.translateY(0.22);
        group.add(hour);
        group.add(minute);
    }

    _archOnWest(group, material, x, y, z) {
        const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.12, 12, 1, false, 0, Math.PI), material);
        arch.rotation.z = Math.PI / 2;
        arch.position.set(x, y, z);
        group.add(arch);
    }

    _makeStation() {
        const group = new THREE.Group();
        const plaster = new THREE.MeshStandardMaterial({ color: '#d9c7a6', roughness: 0.7 });
        const stone = new THREE.MeshStandardMaterial({ color: '#8f877c', roughness: 0.84 });
        const rust = new THREE.MeshStandardMaterial({ color: '#cbb892', roughness: 0.78 });
        const roofMat = new THREE.MeshStandardMaterial({ color: '#5a534c', roughness: 0.8 });
        const glass = new THREE.MeshStandardMaterial({ color: '#2c4252', roughness: 0.22, metalness: 0.18 });
        const clockFace = new THREE.MeshStandardMaterial({ color: '#f4edd8', roughness: 0.38 });
        const ink = new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.45 });
        const copper = new THREE.MeshStandardMaterial({ color: '#5f7264', roughness: 0.55, metalness: 0.18 });

        // Lång stationshall längs Vasagatan: mittparti, längor och sidoflyglar.
        group.add(this._box(6.6, 1.15, 8.4, stone, 0.4, 0.58, 0));
        group.add(this._box(6.2, 2.3, 8.1, rust, 0.4, 2.2, 0));
        group.add(this._box(6.0, 5.6, 7.9, plaster, 0.4, 5.9, 0));
        group.add(this._box(6.3, 0.22, 8.2, stone, 0.4, 3.4, 0));
        group.add(this._box(6.3, 0.22, 8.2, stone, 0.4, 6.3, 0));
        group.add(this._box(6.5, 0.32, 8.4, stone, 0.4, 8.85, 0));
        group.add(this._box(6.1, 0.28, 8.0, roofMat, 0.4, 9.1, 0));

        group.add(this._box(7.0, 9.4, 2.8, plaster, 0.1, 4.7, 0));
        group.add(this._box(6.6, 9.2, 2.0, plaster, 0.2, 4.6, -3.05));
        group.add(this._box(6.6, 9.2, 2.0, plaster, 0.2, 4.6, 3.05));

        for (let i = 0; i < 7; i++) {
            const z = -3.3 + i * 1.1;
            if (Math.abs(z) < 1.15) continue;
            group.add(this._box(0.12, 1.8, 0.72, glass, -3.42, 2.15, z));
            this._archOnWest(group, stone, -3.48, 3.1, z);
            group.add(this._box(0.12, 1.35, 0.62, glass, -3.38, 4.9, z));
            group.add(this._box(0.12, 1.2, 0.62, glass, -3.38, 7.15, z));
        }

        const towerX = -3.7;
        const towerWest = towerX - 1.075;
        // Entrén sitter på tornets västfasad, utanför den massiva tornkroppen.
        for (let i = 0; i < 3; i++) {
            const z = -0.7 + i * 0.7;
            group.add(this._box(0.14, 2.5, 0.42, glass, towerWest - 0.1, 1.65, z));
            this._archOnWest(group, stone, towerWest - 0.16, 2.95, z);
        }
        group.add(this._box(0.7, 0.16, 2.6, stone, towerWest - 0.42, 0.12, 0));

        group.add(this._box(2.15, 13.8, 2.15, plaster, towerX, 6.9, 0));
        group.add(this._box(2.4, 0.26, 2.4, stone, towerX, 13.9, 0));
        group.add(this._box(1.7, 0.9, 1.7, plaster, towerX, 14.45, 0));
        const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(1.35, 1.8, 4), copper);
        towerRoof.position.set(towerX, 15.7, 0);
        towerRoof.rotation.y = Math.PI / 4;
        towerRoof.castShadow = true;
        group.add(towerRoof);
        this._clockFace(group, towerX - 1.14, 11.6, 0, -Math.PI / 2, clockFace, ink);
        this._clockFace(group, towerX, 11.6, -1.14, Math.PI, clockFace, ink);

        group.position.set(-3.6, 0, 61.2);
        return group;
    }

    _makeTracks() {
        const group = new THREE.Group();
        const ballast = new THREE.MeshStandardMaterial({ color: '#6d675c', roughness: 0.95 });
        const rail = new THREE.MeshStandardMaterial({ color: '#8d9094', metalness: 0.55, roughness: 0.35 });
        const sleeper = new THREE.MeshStandardMaterial({ color: '#4a3b30', roughness: 0.9 });
        const deck = new THREE.MeshStandardMaterial({ color: '#5c5852', roughness: 0.86 });

        const yard = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.18, 6.8), ballast);
        yard.position.set(8.4, 0.1, 61.2);
        yard.receiveShadow = true;
        group.add(yard);

        const platformMat = new THREE.MeshStandardMaterial({ color: '#c8c0b2', roughness: 0.86 });
        const canopyMat = new THREE.MeshStandardMaterial({ color: '#5c564c', roughness: 0.7 });
        for (let lane = 0; lane < 3; lane++) {
            const x = 6.2 + lane * 2.35;
            const platform = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.42, 6.4), platformMat);
            platform.position.set(x, 0.28, 61.2);
            platform.receiveShadow = true;
            group.add(platform);
            const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.12, 6.0), canopyMat);
            canopy.position.set(x, 3.15, 61.2);
            canopy.castShadow = true;
            group.add(canopy);
            for (const z of [58.6, 61.2, 63.8]) {
                const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.9, 6), canopyMat);
                post.position.set(x, 1.65, z);
                group.add(post);
            }
            const trackX = x + 1.05;
            for (const side of [-0.34, 0.34]) {
                const track = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 6.6), rail);
                track.position.set(trackX + side, 0.2, 61.2);
                group.add(track);
            }
            for (let i = 0; i < 8; i++) {
                const tie = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.07, 0.22), sleeper);
                tie.position.set(trackX, 0.14, 58.2 + i * 0.84);
                group.add(tie);
            }
        }

        const carriage = new THREE.MeshStandardMaterial({ color: '#3f5348', roughness: 0.55 });
        const cream = new THREE.MeshStandardMaterial({ color: '#e4d7b8', roughness: 0.5 });
        for (let i = 0; i < 2; i++) {
            const car = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.25, 2.4), carriage);
            car.position.set(7.25, 1.1, 59.8 + i * 2.5);
            car.castShadow = true;
            group.add(car);
            const band = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.24, 2.42), cream);
            band.position.set(7.25, 1.28, 59.8 + i * 2.5);
            group.add(band);
        }

        // Järnvägsbron går från Södermalms strand till Centralplans strand, väster om Vasagatan.
        const bridgeLen = RAIL_BRIDGE.z1 - RAIL_BRIDGE.z0;
        const bridgeZ = (RAIL_BRIDGE.z0 + RAIL_BRIDGE.z1) / 2;
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(RAIL_BRIDGE.halfWidth * 2, 0.45, bridgeLen), deck);
        bridge.position.set(RAIL_BRIDGE.x, 0.55, bridgeZ);
        bridge.castShadow = true;
        group.add(bridge);
        for (const side of [-0.7, 0.7]) {
            const track = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, bridgeLen - 0.9), rail);
            track.position.set(RAIL_BRIDGE.x + side, 0.84, bridgeZ);
            group.add(track);
        }
        return group;
    }

    _makeCentralplan() {
        const group = new THREE.Group();
        const stone = new THREE.MeshStandardMaterial({ color: '#cfc6b4', roughness: 0.88 });
        const posts = [[3.2, 37.6], [-12.5, 38.0], [-10.0, 37.6]];
        for (const [x, z] of posts) {
            if (!isLand(x, z)) continue;
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.1, 8), stone);
            post.position.set(x, 0.55, z);
            post.castShadow = true;
            group.add(post);
        }
        return group;
    }

    _palaceWindows(group, glass, trim, x, z, yaw, count, span, y) {
        for (let i = 0; i < count; i++) {
            const t = count === 1 ? 0 : -span / 2 + (span * i) / (count - 1);
            const windowMesh = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 0.08), glass);
            const frame = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 0.05), trim);
            if (yaw === 0) {
                windowMesh.position.set(x + t, y, z);
                frame.position.set(x + t, y, z - 0.02);
            } else {
                windowMesh.position.set(x, y, z + t);
                windowMesh.rotation.y = Math.PI / 2;
                frame.position.set(x + (x > 0 ? 0.02 : -0.02), y, z + t);
                frame.rotation.y = Math.PI / 2;
            }
            group.add(frame);
            group.add(windowMesh);
        }
    }

    _pediment(material, x, y, z) {
        const shape = new THREE.Shape();
        shape.moveTo(-1.7, 0);
        shape.lineTo(1.7, 0);
        shape.lineTo(0, 1.15);
        shape.closePath();
        const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false }), material);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        return mesh;
    }

    _balustrade(group, material, x, z, w, d, y) {
        group.add(this._box(w, 0.16, 0.12, material, x, y, z + d / 2));
        group.add(this._box(w, 0.16, 0.12, material, x, y, z - d / 2));
        group.add(this._box(0.12, 0.16, d, material, x + w / 2, y, z));
        group.add(this._box(0.12, 0.16, d, material, x - w / 2, y, z));
    }

    _makePalace() {
        const group = new THREE.Group();
        const ochre = new THREE.MeshStandardMaterial({ color: '#d2b27a', roughness: 0.66 });
        const trim = new THREE.MeshStandardMaterial({ color: '#efe2c4', roughness: 0.58 });
        const base = new THREE.MeshStandardMaterial({ color: '#b08958', roughness: 0.8 });
        const copper = new THREE.MeshStandardMaterial({ color: '#4e6758', roughness: 0.58, metalness: 0.16 });
        const court = new THREE.MeshStandardMaterial({ color: '#cbbfa6', roughness: 0.9 });
        const glass = new THREE.MeshStandardMaterial({ color: '#314552', roughness: 0.25, metalness: 0.12 });
        const garden = new THREE.MeshStandardMaterial({ color: '#6f8a58', roughness: 0.92 });
        const hedge = new THREE.MeshStandardMaterial({ color: '#3f5c38', roughness: 0.88 });

        // Fyra längor kring Inre borggården, med låga flyglar mot öster och väster.
        const wings = [
            { w: 14.8, h: 7.6, d: 1.9, x: 0.4, z: 2.55 },
            { w: 14.8, h: 7.6, d: 1.9, x: 0.4, z: -2.55 },
            { w: 1.9, h: 7.6, d: 7.0, x: 6.85, z: 0 },
            { w: 1.9, h: 7.6, d: 7.0, x: -6.05, z: 0 }
        ];
        for (const wing of wings) {
            group.add(this._box(wing.w, 1.45, wing.d, base, wing.x, 0.72, wing.z));
            group.add(this._box(wing.w, wing.h, wing.d, ochre, wing.x, wing.h / 2, wing.z));
            group.add(this._box(wing.w + 0.16, 0.22, wing.d + 0.16, trim, wing.x, wing.h - 0.15, wing.z));
            group.add(this._box(wing.w - 0.1, 0.18, wing.d - 0.1, copper, wing.x, wing.h + 0.08, wing.z));
        }
        this._balustrade(group, trim, 0.4, 0, 15.0, 7.2, 7.85);

        const courtFloor = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.08, 3.2), court);
        courtFloor.position.set(0.4, 0.05, 0);
        courtFloor.receiveShadow = true;
        group.add(courtFloor);

        for (const [x, z] of [[-7.3, 2.55], [8.15, 2.55], [-7.3, -2.55], [8.15, -2.15]]) {
            group.add(this._box(3.2, 6.4, 1.7, ochre, x, 3.2, z));
            group.add(this._box(3.3, 0.18, 1.8, copper, x, 6.5, z));
            group.add(this._box(0.7, 1.3, 0.08, glass, x, 3.4, z + (z > 0 ? 0.9 : -0.9)));
        }

        for (let i = 0; i < 5; i++) {
            const a = -0.9 + i * 0.45;
            const x = -9.3 - Math.cos(a) * 1.5;
            const zN = 1.7 + Math.sin(a) * 2.2;
            const zS = -1.7 - Math.sin(a) * 2.2;
            group.add(this._box(1.5, 4.4, 1.3, ochre, x, 2.2, zN));
            group.add(this._box(1.5, 4.4, 1.3, ochre, x, 2.2, zS));
        }

        this._palaceWindows(group, glass, trim, 0.4, 3.55, 0, 11, 12.4, 3.15);
        this._palaceWindows(group, glass, trim, 0.4, 3.55, 0, 11, 12.4, 5.15);
        this._palaceWindows(group, glass, trim, 0.4, 3.55, 0, 11, 12.4, 6.85);
        this._palaceWindows(group, glass, trim, 0.4, -3.55, 0, 11, 12.4, 4.2);
        this._palaceWindows(group, glass, trim, 0.4, -3.55, 0, 11, 12.4, 6.2);
        this._palaceWindows(group, glass, trim, 7.85, 0, Math.PI / 2, 5, 4.8, 4.4);
        this._palaceWindows(group, glass, trim, -7.05, 0, Math.PI / 2, 5, 4.8, 4.4);
        for (const x of [-4.6, -2.3, 0.4, 3.1, 5.4]) {
            group.add(this._box(0.18, 5.4, 0.12, trim, x, 4.6, 3.58));
        }

        group.add(this._box(2.4, 3.2, 0.18, glass, 0.4, 1.8, 3.58));
        group.add(this._pediment(trim, 0.4, 3.7, 3.5));
        group.add(this._box(2.2, 2.8, 0.16, glass, 0.4, 1.6, -3.58));

        group.add(this._box(1.3, 0.55, 0.7, base, 0.4, 0.28, 3.95));
        group.add(this._box(1.0, 0.35, 0.55, base, -0.6, 0.42, 4.05));
        group.add(this._box(1.0, 0.35, 0.55, base, 1.4, 0.42, 4.05));

        const logarden = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 4.6), garden);
        logarden.position.set(10.3, 0.08, 0.2);
        logarden.receiveShadow = true;
        group.add(logarden);
        group.add(this._box(0.18, 0.45, 4.2, hedge, 9.3, 0.28, 0.2));
        group.add(this._box(0.18, 0.45, 4.2, hedge, 11.3, 0.28, 0.2));
        group.add(this._box(1.6, 0.08, 0.45, trim, 10.3, 0.12, 0.2));

        group.position.set(27.6, 0, 17.45);
        return group;
    }

    _addPlots() {
        this.plotGroups = {};
        this.plotLooks = {};
        for (const [id, site] of Object.entries(CITY_PLOTS)) {
            const group = new THREE.Group();
            group.position.set(site.x, 0, site.z);
            group.userData.plotId = id;
            this.plotGroups[id] = group;
            this.scene.add(group);
            this._fillPlot(id, null);
        }
    }

    syncPlots(completed = []) {
        this.ensureBuilt();
        const done = new Map((completed || []).map((item) => [item.plotId, item]));
        for (const id of Object.keys(CITY_PLOTS)) {
            this._fillPlot(id, done.get(id) || null);
        }
    }

    _clearGroup(group) {
        while (group.children.length) {
            const child = group.children[0];
            group.remove(child);
            child.traverse?.((node) => {
                node.geometry?.dispose?.();
                const material = node.material;
                if (Array.isArray(material)) material.forEach((item) => item.dispose?.());
                else material?.dispose?.();
            });
        }
    }

    _fillPlot(id, completed) {
        const site = CITY_PLOTS[id];
        const group = this.plotGroups[id];
        if (!site || !group) return;
        const frame = structureBounds(completed?.structure);
        const look = completed
            ? `done:${completed.useId || 'villa'}:${(completed.structure || []).length}:${frame.width.toFixed(1)}:${frame.depth.toFixed(1)}:${frame.height.toFixed(1)}`
            : 'open';
        if (this.plotLooks[id] === look) return;
        this.plotLooks[id] = look;
        this._clearGroup(group);
        if (completed) this._addFinishedHouse(group, site, completed, id);
        else if (site.site === 'demolished') this._addDemolishedSite(group, id);
        else this._addOpenField(group);
        this._addPlotSign(group, site, !!completed);
    }

    _addDemolishedSite(group, id) {
        const gravel = gravelTexture();
        const slab = new THREE.Mesh(
            new THREE.BoxGeometry(6.2, 0.16, 5.6),
            new THREE.MeshStandardMaterial({ map: gravel, color: '#9a9086', roughness: 0.96 })
        );
        slab.position.y = 0.08;
        slab.receiveShadow = true;
        group.add(slab);
        for (let i = 0; i < 9; i++) {
            const rubble = new THREE.Mesh(
                new THREE.DodecahedronGeometry(0.38 + hash(i + id.length) * 0.55),
                new THREE.MeshStandardMaterial({ color: i % 2 ? '#7a7068' : '#8d5a45', roughness: 1 })
            );
            rubble.position.set(-2.1 + i * 0.5, 0.38, -1.4 + (i % 3) * 1.1);
            rubble.rotation.set(hash(i) * 2, hash(i + 2) * 2, hash(i + 4));
            rubble.castShadow = true;
            group.add(rubble);
        }
        for (const [fx, fz, fw, fd] of [[0, 2.9, 6.4, 0.1], [0, -2.9, 6.4, 0.1], [3.15, 0, 0.1, 5.8], [-3.15, 0, 0.1, 5.8]]) {
            const fence = new THREE.Mesh(
                new THREE.BoxGeometry(fw, 1.35, fd),
                new THREE.MeshStandardMaterial({ color: '#d6a23a', roughness: 0.48, metalness: 0.22 })
            );
            fence.position.set(fx, 0.78, fz);
            fence.castShadow = true;
            group.add(fence);
        }
    }

    _addOpenField(group) {
        const field = new THREE.Mesh(
            new THREE.BoxGeometry(26, 0.1, 20),
            new THREE.MeshStandardMaterial({ color: '#6f8a4c', roughness: 1 })
        );
        field.position.y = 0.05;
        field.receiveShadow = true;
        group.add(field);
        for (let i = 0; i < 5; i++) {
            const stake = new THREE.Mesh(
                new THREE.CylinderGeometry(0.05, 0.05, 1.7, 6),
                new THREE.MeshStandardMaterial({ color: '#d9c7a2' })
            );
            stake.position.set(-9 + i * 4.5, 0.85, 7.4);
            group.add(stake);
            const flag = new THREE.Mesh(
                new THREE.BoxGeometry(0.55, 0.28, 0.04),
                new THREE.MeshStandardMaterial({ color: '#c9842a' })
            );
            flag.position.set(-8.7 + i * 4.5, 1.5, 7.4);
            group.add(flag);
        }
    }

    _finishedHouseSpec(useId, site) {
        const city = site.site === 'demolished';
        if (useId === 'office') {
            return { floors: 4, kind: 'glass', w: city ? 5.2 : 8.2, d: city ? 4.6 : 7.2, pitched: false };
        }
        if (useId === 'apartments') {
            return { floors: 3, kind: 'brick', w: city ? 5.4 : 8.6, d: city ? 4.8 : 7.4, pitched: false };
        }
        if (useId === 'shopping') {
            return { floors: 2, kind: 'concrete', w: city ? 5.8 : 11.5, d: city ? 5.1 : 9.2, pitched: false };
        }
        return { floors: 2, kind: 'wood', w: city ? 4.8 : 6.4, d: city ? 4.4 : 5.6, pitched: true };
    }

    _addFinishedHouse(group, site, completion, id) {
        const built = playerBuildingSpec(completion, site);
        if (built.fromFrame) {
            this._addFrameHouse(group, site, built, completion);
            return;
        }
        const fallback = this._finishedHouseSpec(completion?.useId || 'villa', site);
        const w = built.width || fallback.w;
        const d = built.depth || fallback.d;
        const floors = built.floors || fallback.floors;
        const kind = built.kind === 'plaster' ? 'wood' : (built.kind || fallback.kind);
        const pitched = kind === 'wood' || completion?.useId === 'villa';
        const point = plotBuildingPoint(site);
        const ox = point ? point.x - site.x : 0;
        const oz = point ? point.z - site.z : 0;

        const yard = new THREE.Mesh(
            new THREE.BoxGeometry(site.site === 'demolished' ? 7.2 : 16, 0.08, site.site === 'demolished' ? 6.6 : 12),
            new THREE.MeshStandardMaterial({ color: '#6d8a52', roughness: 1 })
        );
        yard.position.set(ox, 0.04, oz);
        yard.receiveShadow = true;
        group.add(yard);

        const seed = id.length * 13 + floors;
        const h = floors * 3.15;
        const map = finishedFacadeTexture(kind, floors, seed);
        map.repeat.set(1, 1);
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            new THREE.MeshStandardMaterial({
                map,
                color: '#ffffff',
                roughness: kind === 'glass' ? 0.28 : 0.74,
                metalness: kind === 'glass' ? 0.22 : 0.04
            })
        );
        body.position.set(ox, h / 2, oz);
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        const plinth = new THREE.Mesh(
            new THREE.BoxGeometry(w + 0.25, 0.45, d + 0.25),
            new THREE.MeshStandardMaterial({ color: '#6d675f', roughness: 0.88 })
        );
        plinth.position.set(ox, 0.22, oz);
        plinth.castShadow = true;
        group.add(plinth);

        if (pitched) {
            const roof = new THREE.Mesh(
                new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.6, 4),
                new THREE.MeshStandardMaterial({ color: '#6a3f32', roughness: 0.78 })
            );
            roof.position.set(ox, h + 1.2, oz);
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
            roof.castShadow = true;
            group.add(roof);
        } else {
            const slab = new THREE.Mesh(
                new THREE.BoxGeometry(w + 0.5, 0.28, d + 0.5),
                new THREE.MeshStandardMaterial({ color: '#4d4740', roughness: 0.84 })
            );
            slab.position.set(ox, h + 0.12, oz);
            slab.castShadow = true;
            group.add(slab);
        }

        const door = new THREE.Mesh(
            new THREE.BoxGeometry(0.9, 1.9, 0.08),
            new THREE.MeshStandardMaterial({ color: '#3d2a22', roughness: 0.7 })
        );
        door.position.set(ox, 0.95, oz + d / 2 + 0.05);
        group.add(door);
        this._addPlayerFrame(group, built.bars, ox, oz);
    }

    _addFrameHouse(group, site, built, completion) {
        const point = plotBuildingPoint(site);
        const ox = point ? point.x - site.x : 0;
        const oz = point ? point.z - site.z : 0;
        const yard = new THREE.Mesh(
            new THREE.BoxGeometry(site.site === 'demolished' ? 7.2 : 16, 0.08, site.site === 'demolished' ? 6.6 : 12),
            new THREE.MeshStandardMaterial({ color: '#6d8a52', roughness: 1 })
        );
        yard.position.set(ox, 0.04, oz);
        yard.receiveShadow = true;
        group.add(yard);

        const slabMat = new THREE.MeshStandardMaterial({ color: '#cfc6b8', roughness: 0.86 });
        for (const y of frameFloorLevels(built.bars)) {
            const slab = new THREE.Mesh(
                new THREE.BoxGeometry(built.width, 0.12, built.depth),
                slabMat
            );
            slab.position.set(ox, y + 0.02, oz);
            slab.castShadow = true;
            slab.receiveShadow = true;
            slab.userData.frameSlab = y;
            group.add(slab);
        }
        this._addPlayerFrame(group, built.bars, ox, oz);
        this._addFrameCladding(group, built, completion, ox, oz);
    }

    _addFrameCladding(group, built, completion, ox, oz) {
        const clad = frameCladdingSpec(built, completion?.useId || 'villa');
        if (!clad) return;
        // Stommens mittlinjer ger måtten. Skalet måste täcka pelarnas tjocklek,
        // annars syns den gula stommen utanpå fasaden.
        const shell = 0.42;
        const wallW = clad.width + shell;
        const wallD = clad.depth + shell;
        const wallH = clad.height + 0.16;
        const map = finishedFacadeTexture(clad.kind, clad.floors, Math.round(clad.width * 10 + clad.floors));
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(wallW, wallH, wallD),
            new THREE.MeshStandardMaterial({
                map,
                color: '#ffffff',
                roughness: clad.kind === 'glass' ? 0.28 : 0.74,
                metalness: clad.kind === 'glass' ? 0.22 : 0.04
            })
        );
        body.position.set(ox, wallH / 2, oz);
        body.castShadow = true;
        body.receiveShadow = true;
        body.userData.frameFacade = true;
        group.add(body);

        const plinth = new THREE.Mesh(
            new THREE.BoxGeometry(wallW + 0.16, 0.36, wallD + 0.16),
            new THREE.MeshStandardMaterial({ color: '#6d675f', roughness: 0.88 })
        );
        plinth.position.set(ox, 0.18, oz);
        plinth.castShadow = true;
        plinth.userData.frameFacade = true;
        group.add(plinth);

        if (clad.pitched) {
            const roof = new THREE.Mesh(
                new THREE.ConeGeometry(Math.max(wallW, wallD) * 0.82, 2.4, 4),
                new THREE.MeshStandardMaterial({ color: '#6a3f32', roughness: 0.78 })
            );
            roof.position.set(ox, wallH + 1.1, oz);
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(wallW / Math.max(wallW, wallD), 1, wallD / Math.max(wallW, wallD));
            roof.castShadow = true;
            roof.userData.frameRoof = true;
            group.add(roof);
        } else {
            const roof = new THREE.Mesh(
                new THREE.BoxGeometry(wallW + 0.28, 0.24, wallD + 0.28),
                new THREE.MeshStandardMaterial({ color: '#4d4740', roughness: 0.84 })
            );
            roof.position.set(ox, wallH + 0.1, oz);
            roof.castShadow = true;
            roof.userData.frameRoof = true;
            group.add(roof);
        }

        const door = new THREE.Mesh(
            new THREE.BoxGeometry(0.85, 1.85, 0.08),
            new THREE.MeshStandardMaterial({ color: '#3d2a22', roughness: 0.7 })
        );
        door.position.set(ox, 0.95, oz + wallD / 2 + 0.03);
        door.userData.frameFacade = true;
        group.add(door);
    }

    _addPlayerFrame(group, bars, ox = 0, oz = 0) {
        if (!bars?.length) return;
        const up = new THREE.Vector3(0, 0, 1);
        for (const bar of bars) {
            const dx = bar.bx - bar.ax;
            const dy = bar.by - bar.ay;
            const dz = bar.bz - bar.az;
            const len = Math.hypot(dx, dy, dz);
            if (len < 0.18) continue;
            const key = bar.materialKey || 'wood';
            const thick = key.startsWith('pile') ? 0.2 : key.includes('column') ? 0.26 : key.includes('strut') ? 0.12 : 0.16;
            const mat = new THREE.MeshStandardMaterial({
                color: MATERIALS[key]?.color || '#8a6232',
                roughness: 0.55,
                metalness: key.includes('steel') ? 0.35 : 0.04
            });
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, len), mat);
            mesh.position.set((bar.ax + bar.bx) / 2 + ox, (bar.ay + bar.by) / 2, (bar.az + bar.bz) / 2 + oz);
            mesh.quaternion.setFromUnitVectors(up, new THREE.Vector3(dx, dy, dz).normalize());
            mesh.castShadow = true;
            mesh.userData.frameMember = key;
            group.add(mesh);
        }
    }

    _addPlotSign(group, site, finished) {
        const post = new THREE.Mesh(
            new THREE.CylinderGeometry(0.07, 0.07, 2.4, 8),
            new THREE.MeshStandardMaterial({ color: '#4a4f55', metalness: 0.3, roughness: 0.5 })
        );
        post.position.set(-1.4, 1.2, site.site === 'demolished' ? 3.4 : 8.4);
        group.add(post);
        const sign = new THREE.Mesh(
            new THREE.BoxGeometry(3.2, 1.15, 0.1),
            new THREE.MeshStandardMaterial({
                color: finished ? '#2f7a4a' : (site.zone === 'city' ? '#c9842a' : '#2f6f8f')
            })
        );
        sign.position.set(0, 2.15, site.site === 'demolished' ? 3.4 : 8.4);
        sign.castShadow = true;
        group.add(sign);
    }

    syncCar(carState, dt = 1 / 60) {
        this.ensureBuilt();
        if (!this.car || !carState) return;
        this.gfx.follow(this.car, carState, dt);
    }

    render(carState, width, height, completed = []) {
        this.resize(width, height);
        this.syncPlots(completed);
        this.gfx.dressPlots(this.plotGroups, this.plotLooks);
        const dt = this.gfx.tick();
        this.syncCar(carState, dt);
        this.gfx.render(carState);
    }
}

export function siteContextLabel(plotId) {
    const site = plotSite(plotId);
    if (!site) return '';
    return site.zone === 'city' ? 'Rivningstomt i staden' : 'Exploateringsområde';
}
