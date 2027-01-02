/**
 * Stadsscen för körning mellan fastigheter.
 * Three.js-stad med gator, fasader, bil och dagsljus. En mer detaljerad
 * webbläsarstad, inte en storfilmsproduktion.
 */

import * as THREE from 'three';
import { CITY_PLOTS, LANDMARKS, LANDMASSES, RAIL_BRIDGE, ROADS, ROAD_HALF_WIDTH, cityGroundHeight, isLand, isWater, plotBuildingPoint, plotSite } from './city.js';
import { MATERIALS } from '../engine/materials.js';
import { playerBuildingSpec, structureBounds } from './development.js';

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

function asphaltTexture() {
    return canvasTexture(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#2b2e33';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 420; i++) {
            const shade = 34 + Math.floor(hash(i + 11) * 36);
            ctx.fillStyle = `rgb(${shade},${shade + 1},${shade + 3})`;
            ctx.fillRect(hash(i) * w, hash(i + 4) * h, 1 + hash(i + 8) * 2, 1 + hash(i + 2) * 2);
        }
        ctx.strokeStyle = 'rgba(18,18,20,0.28)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 7; i++) {
            ctx.beginPath();
            ctx.moveTo(hash(i + 30) * w, hash(i + 40) * h);
            ctx.lineTo(hash(i + 50) * w, hash(i + 60) * h);
            ctx.stroke();
        }
    }, 10, 10);
}

function sidewalkTexture() {
    return canvasTexture(128, 128, (ctx, w, h) => {
        ctx.fillStyle = '#b9b3a8';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#9d978c';
        ctx.lineWidth = 2;
        for (let y = 0; y <= h; y += 32) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
        }
        for (let x = 0; x <= w; x += 32) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
        }
        for (let i = 0; i < 80; i++) {
            const shade = 160 + Math.floor(hash(i + 70) * 30);
            ctx.fillStyle = `rgba(${shade},${shade - 6},${shade - 14},0.35)`;
            ctx.fillRect(hash(i + 3) * w, hash(i + 9) * h, 3, 3);
        }
    }, 6, 6);
}

function facadeTexture(kind, seed) {
    return canvasTexture(256, 512, (ctx, w, h) => {
        if (kind === 'brick') {
            ctx.fillStyle = '#8d5340';
            ctx.fillRect(0, 0, w, h);
            for (let y = 0; y < h; y += 10) {
                const offset = (y / 10) % 2 === 0 ? 0 : 9;
                for (let x = -10; x < w; x += 18) {
                    const tone = 118 + Math.floor(hash(seed + x * 0.2 + y) * 28);
                    ctx.fillStyle = `rgb(${tone},${tone - 42},${tone - 58})`;
                    ctx.fillRect(x + offset, y + 1, 16, 8);
                }
            }
        } else if (kind === 'glass') {
            ctx.fillStyle = '#6d7c88';
            ctx.fillRect(0, 0, w, h);
        } else if (kind === 'concrete') {
            ctx.fillStyle = '#9aa0a4';
            ctx.fillRect(0, 0, w, h);
            for (let i = 0; i < 90; i++) {
                ctx.fillStyle = `rgba(70,74,78,${0.08 + hash(seed + i) * 0.1})`;
                ctx.fillRect(hash(i + seed) * w, hash(i + seed + 3) * h, 18, 10);
            }
        } else if (kind === 'wood') {
            ctx.fillStyle = '#8f3d32';
            ctx.fillRect(0, 0, w, h);
            for (let y = 0; y < h; y += 8) {
                const tone = 120 + Math.floor(hash(seed + y) * 30);
                ctx.fillStyle = `rgb(${tone},${tone - 62},${tone - 70})`;
                ctx.fillRect(0, y, w, 6);
            }
        } else {
            ctx.fillStyle = '#d2c3ad';
            ctx.fillRect(0, 0, w, h);
            for (let i = 0; i < 60; i++) {
                ctx.fillStyle = `rgba(150,132,110,${0.08 + hash(seed + i) * 0.12})`;
                ctx.fillRect(hash(i + 2) * w, hash(i + 6) * h, 22, 14);
            }
        }

        const cols = kind === 'glass' ? 6 : 5;
        const rows = 12;
        const marginX = kind === 'glass' ? 10 : 16;
        const marginY = 18;
        const gapX = kind === 'glass' ? 6 : 12;
        const gapY = kind === 'glass' ? 8 : 14;
        const cellW = (w - marginX * 2 - gapX * (cols - 1)) / cols;
        const cellH = (h - marginY * 2 - gapY * (rows - 1)) / rows;
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const x = marginX + col * (cellW + gapX);
                const y = marginY + row * (cellH + gapY);
                const lit = hash(seed + row * 17 + col * 9) > 0.42;
                ctx.fillStyle = kind === 'glass'
                    ? (lit ? '#d7e6ef' : '#314656')
                    : (lit ? '#f0d7a4' : '#243140');
                ctx.fillRect(x, y, cellW, cellH);
                ctx.strokeStyle = kind === 'glass' ? '#c5d0d6' : '#efe6d6';
                ctx.lineWidth = 2;
                ctx.strokeRect(x, y, cellW, cellH);
                if (kind !== 'glass') {
                    ctx.fillStyle = '#cfc3b0';
                    ctx.fillRect(x - 1, y + cellH, cellW + 2, 3);
                }
            }
        }

        ctx.fillStyle = kind === 'glass' ? '#3c4a54' : '#5c4638';
        ctx.fillRect(0, h - 46, w, 46);
        for (let i = 0; i < 4; i++) {
            ctx.fillStyle = hash(seed + i + 90) > 0.5 ? '#d9c7a0' : '#1c2830';
            ctx.fillRect(18 + i * 58, h - 38, 42, 30);
        }
    });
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

function skyTexture() {
    return canvasTexture(16, 256, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, 0, h);
        gradient.addColorStop(0, '#4f86b8');
        gradient.addColorStop(0.42, '#8fb6d4');
        gradient.addColorStop(0.72, '#d5e4ee');
        gradient.addColorStop(1, '#f0e2c8');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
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
        this.renderer = renderer;
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color('#c9d8e4');
        this.scene.fog = new THREE.Fog('#c9d8e4', 130, 420);
        this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 800);
        this.car = null;
        this.built = false;
        this.plotGroups = {};
        this.plotLooks = {};
        this._setupLights();
        this._setupSky();
    }

    _setupLights() {
        this.scene.add(new THREE.HemisphereLight('#eaf3ff', '#6a5a46', 0.78));
        const sun = new THREE.DirectionalLight('#fff3d8', 2.15);
        sun.position.set(70, 110, 36);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.near = 4;
        sun.shadow.camera.far = 320;
        sun.shadow.camera.left = -150;
        sun.shadow.camera.right = 150;
        sun.shadow.camera.top = 150;
        sun.shadow.camera.bottom = -150;
        sun.shadow.bias = -0.00025;
        this.scene.add(sun);
        this.sun = sun;

        const fill = new THREE.DirectionalLight('#c9ddf2', 0.38);
        fill.position.set(-50, 40, -30);
        this.scene.add(fill);

        this.sunDisc = new THREE.Mesh(
            new THREE.SphereGeometry(8, 16, 12),
            new THREE.MeshBasicMaterial({ color: '#fff4cc', fog: false })
        );
        this.scene.add(this.sunDisc);
    }

    _setupSky() {
        const sky = new THREE.Mesh(
            new THREE.SphereGeometry(460, 28, 18),
            new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false })
        );
        this.scene.add(sky);
    }

    resize(width, height) {
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
    }

    ensureBuilt() {
        if (this.built) return;
        this.built = true;
        this._addTerrain();
        this._addRoads();
        this._addBridgeRails();
        this._addBlocks();
        this._addLandmarks();
        this._addPlots();
        this._addStreetFurniture();
        this.car = this._makeCar('#1f4f78');
        this.scene.add(this.car);
    }

    _addTerrain() {
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(620, 620, 84, 84),
            new THREE.MeshStandardMaterial({
                color: '#ffffff',
                roughness: 0.97,
                vertexColors: true
            })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.05;
        ground.receiveShadow = true;
        const pos = ground.geometry.attributes.position;
        const colors = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            // PlaneGeometry ligger i XY. rotation.x = -PI/2 gör världens Z till minus lokal Y.
            const z = -pos.getY(i);
            const height = cityGroundHeight(x, z);
            pos.setZ(i, height);
            if (isWater(x, z) && height < -0.05) {
                colors[i * 3] = 0.16;
                colors[i * 3 + 1] = 0.34;
                colors[i * 3 + 2] = 0.42;
            } else {
                const meadow = 0.34 + hash(i + 3) * 0.08;
                const dry = hash(x * 0.07 + z * 0.05) * 0.08;
                colors[i * 3] = 0.33 + dry + Math.max(0, height) * 0.04;
                colors[i * 3 + 1] = meadow + 0.12;
                colors[i * 3 + 2] = 0.22 + hash(i + 8) * 0.04;
            }
        }
        ground.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        ground.geometry.computeVertexNormals();
        this.scene.add(ground);

        const water = new THREE.Mesh(
            new THREE.PlaneGeometry(620, 620, 12, 12),
            new THREE.MeshPhysicalMaterial({
                color: '#2a6780',
                roughness: 0.14,
                metalness: 0.2,
                transparent: true,
                opacity: 0.78
            })
        );
        water.rotation.x = -Math.PI / 2;
        water.position.set(0, -0.28, 0);
        this.scene.add(water);

        const quayMat = new THREE.MeshStandardMaterial({ color: '#8d8474', roughness: 0.92 });
        for (const land of LANDMASSES) {
            const quay = new THREE.Mesh(
                new THREE.CylinderGeometry(1, 1.03, 0.42, 36),
                quayMat
            );
            quay.scale.set(land.rx, 1, land.rz);
            quay.position.set(land.x, -0.24, land.z);
            quay.receiveShadow = true;
            this.scene.add(quay);
        }
    }

    _roadFrame(road) {
        const dx = road.x2 - road.x1;
        const dz = road.z2 - road.z1;
        const len = Math.hypot(dx, dz) || 1;
        return {
            dx,
            dz,
            len,
            yaw: Math.atan2(-dz, dx),
            px: -dz / len,
            pz: dx / len,
            cx: (road.x1 + road.x2) / 2,
            cz: (road.z1 + road.z2) / 2
        };
    }

    _orientedBox(length, height, width, material, x, y, z, yaw) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, height, width), material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = yaw;
        return mesh;
    }

    _roadIntersections() {
        const hits = [];
        for (let i = 0; i < ROADS.length; i++) {
            for (let j = i + 1; j < ROADS.length; j++) {
                const a = ROADS[i];
                const b = ROADS[j];
                const rx = a.x2 - a.x1;
                const rz = a.z2 - a.z1;
                const sx = b.x2 - b.x1;
                const sz = b.z2 - b.z1;
                const denom = rx * sz - rz * sx;
                if (Math.abs(denom) < 1e-8) continue;
                const t = ((b.x1 - a.x1) * sz - (b.z1 - a.z1) * sx) / denom;
                const u = ((b.x1 - a.x1) * rz - (b.z1 - a.z1) * rx) / denom;
                if (t < -0.001 || t > 1.001 || u < -0.001 || u > 1.001) continue;
                hits.push({ x: a.x1 + t * rx, z: a.z1 + t * rz });
            }
        }
        return hits;
    }

    _addRoads() {
        const asphalt = new THREE.MeshStandardMaterial({
            map: asphaltTexture(),
            color: '#3a3e44',
            roughness: 0.94
        });
        const sidewalk = new THREE.MeshStandardMaterial({
            map: sidewalkTexture(),
            color: '#cfc8bb',
            roughness: 0.9
        });
        const curbMat = new THREE.MeshStandardMaterial({ color: '#c2bbb0', roughness: 0.82 });
        const dashMat = new THREE.MeshStandardMaterial({ color: '#efe6c4', roughness: 0.55 });
        const edgeMat = new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.6 });
        const zebraMat = new THREE.MeshStandardMaterial({ color: '#ece7d8', roughness: 0.58 });

        for (const road of ROADS) {
            const frame = this._roadFrame(road);
            const roadW = ROAD_HALF_WIDTH * 2;
            const mesh = this._orientedBox(frame.len + 4, 0.08, roadW, asphalt, frame.cx, 0.03, frame.cz, frame.yaw);
            mesh.receiveShadow = true;
            this.scene.add(mesh);

            for (const side of [-1, 1]) {
                const curb = this._orientedBox(
                    frame.len + 4,
                    0.14,
                    CURB,
                    curbMat,
                    frame.cx + side * (ROAD_HALF_WIDTH + CURB / 2) * frame.px,
                    0.08,
                    frame.cz + side * (ROAD_HALF_WIDTH + CURB / 2) * frame.pz,
                    frame.yaw
                );
                curb.receiveShadow = true;
                this.scene.add(curb);

                const walk = this._orientedBox(
                    frame.len + 4,
                    0.1,
                    SIDEWALK,
                    sidewalk,
                    frame.cx + side * (ROAD_HALF_WIDTH + CURB + SIDEWALK / 2) * frame.px,
                    0.06,
                    frame.cz + side * (ROAD_HALF_WIDTH + CURB + SIDEWALK / 2) * frame.pz,
                    frame.yaw
                );
                walk.receiveShadow = true;
                this.scene.add(walk);

                const edge = this._orientedBox(
                    frame.len,
                    0.015,
                    0.12,
                    edgeMat,
                    frame.cx + side * (ROAD_HALF_WIDTH - 0.45) * frame.px,
                    0.075,
                    frame.cz + side * (ROAD_HALF_WIDTH - 0.45) * frame.pz,
                    frame.yaw
                );
                this.scene.add(edge);
            }

            const dashes = Math.max(2, Math.floor(frame.len / 6));
            for (let i = 0; i < dashes; i++) {
                const t = (i + 0.5) / dashes;
                const dash = this._orientedBox(
                    2.4,
                    0.016,
                    0.16,
                    dashMat,
                    road.x1 + frame.dx * t,
                    0.076,
                    road.z1 + frame.dz * t,
                    frame.yaw
                );
                this.scene.add(dash);
            }
        }

        for (const hit of this._roadIntersections()) {
            for (let i = -3; i <= 3; i++) {
                const stripeA = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.016, 3.4), zebraMat);
                stripeA.position.set(hit.x + i * 0.7, 0.078, hit.z + ROAD_HALF_WIDTH + 0.2);
                this.scene.add(stripeA);
                const stripeB = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.016, 0.42), zebraMat);
                stripeB.position.set(hit.x + ROAD_HALF_WIDTH + 0.2, 0.078, hit.z + i * 0.7);
                this.scene.add(stripeB);
            }
        }
    }

    _plotOccupies(x, z) {
        return Object.values(CITY_PLOTS).some((site) => Math.hypot(site.x - x, site.z - z) < 26);
    }

    _landmarkOccupies(x, z) {
        return LANDMARKS.some((landmark) => Math.hypot(landmark.x - x, landmark.z - z) < 14);
    }

    _labelSprite(text, color = '#f4efe4') {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 128;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'rgba(28, 32, 36, 0.78)';
        ctx.fillRect(16, 28, 480, 72);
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

    _addBridgeRails() {
        const railMat = new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.45, metalness: 0.25 });
        for (const road of ROADS) {
            const frame = this._roadFrame(road);
            const steps = Math.max(2, Math.ceil(frame.len / 2.4));
            let runStart = null;
            const flush = (endT) => {
                if (runStart === null) return;
                const t0 = runStart;
                const t1 = endT;
                const len = Math.max(0.4, (t1 - t0) * frame.len);
                const cx = road.x1 + frame.dx * ((t0 + t1) / 2);
                const cz = road.z1 + frame.dz * ((t0 + t1) / 2);
                for (const side of [-1, 1]) {
                    const rail = this._orientedBox(
                        len,
                        0.7,
                        0.12,
                        railMat,
                        cx + side * (ROAD_HALF_WIDTH + 0.35) * frame.px,
                        0.55,
                        cz + side * (ROAD_HALF_WIDTH + 0.35) * frame.pz,
                        frame.yaw
                    );
                    rail.castShadow = true;
                    this.scene.add(rail);
                }
                runStart = null;
            };
            for (let i = 0; i <= steps; i++) {
                const t = i / steps;
                const x = road.x1 + frame.dx * t;
                const z = road.z1 + frame.dz * t;
                if (isWater(x, z)) {
                    if (runStart === null) runStart = t;
                } else {
                    flush(t);
                }
            }
            flush(1);
        }
    }

    _addLandmarks() {
        this.scene.add(this._makeStation());
        this.scene.add(this._makeTracks());
        this.scene.add(this._makeCentralplan());
        this.scene.add(this._makePalace());
        this.scene.add(this._makeOldTown());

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
            if (!isLand(x, z) || this._distToRoad(x, z) <= ROAD_HALF_WIDTH + 0.4) continue;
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

    _makeOldTown() {
        const group = new THREE.Group();
        const colors = ['#c9845a', '#d8c3a0', '#b56a4a', '#e0d2b4', '#a85b45'];
        const houses = [
            [-10.0, 14.0, 1.6, 1.6, 4],
            [-8.0, 15.0, 1.6, 1.6, 5],
            [-6.0, 16.0, 1.6, 1.6, 4],
            [-4.0, 15.5, 1.5, 1.5, 5],
            [0.0, 17.0, 1.4, 1.4, 4],
            [40.4, 10.2, 1.4, 1.4, 4],
            [40.6, 12.6, 1.4, 1.4, 5],
            [40.5, 15.4, 1.4, 1.4, 4]
        ];
        houses.forEach(([x, z, w, d, floors], i) => {
            if (!this._footprintClearOfStreet(x, z, w, d) || !isLand(x, z)) return;
            const h = floors * 2.7;
            const body = new THREE.Mesh(
                new THREE.BoxGeometry(w, h, d),
                new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.78 })
            );
            body.position.set(x, h / 2, z);
            body.castShadow = true;
            group.add(body);
            const roof = new THREE.Mesh(
                new THREE.ConeGeometry(Math.max(w, d) * 0.7, 1.6, 4),
                new THREE.MeshStandardMaterial({ color: '#6a3a2c', roughness: 0.8 })
            );
            roof.position.set(x, h + 0.7, z);
            roof.rotation.y = Math.PI / 4;
            group.add(roof);
        });
        return group;
    }

    _makeBuilding(x, z, w, d, floors, kind, seed) {
        const group = new THREE.Group();
        const h = floors * 3.15;
        const map = facadeTexture(kind, seed);
        map.repeat.set(Math.max(1, w / 8), Math.max(1, floors / 4));
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            new THREE.MeshStandardMaterial({
                map,
                color: '#ffffff',
                roughness: kind === 'glass' ? 0.28 : 0.74,
                metalness: kind === 'glass' ? 0.22 : 0.04
            })
        );
        body.position.y = h / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        const plinth = new THREE.Mesh(
            new THREE.BoxGeometry(w + 0.25, 0.45, d + 0.25),
            new THREE.MeshStandardMaterial({ color: '#6d675f', roughness: 0.88 })
        );
        plinth.position.y = 0.22;
        plinth.castShadow = true;
        group.add(plinth);

        if (floors <= 4 && hash(seed + 4) > 0.45) {
            const roof = new THREE.Mesh(
                new THREE.ConeGeometry(Math.max(w, d) * 0.72, 2.4, 4),
                new THREE.MeshStandardMaterial({ color: '#6a3f32', roughness: 0.78 })
            );
            roof.position.y = h + 1.15;
            roof.rotation.y = Math.PI / 4;
            roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
            roof.castShadow = true;
            group.add(roof);
        } else {
            const slab = new THREE.Mesh(
                new THREE.BoxGeometry(w + 0.5, 0.28, d + 0.5),
                new THREE.MeshStandardMaterial({ color: '#4d4740', roughness: 0.84 })
            );
            slab.position.y = h + 0.12;
            slab.castShadow = true;
            group.add(slab);
            const parapet = new THREE.Mesh(
                new THREE.BoxGeometry(w + 0.55, 0.55, d + 0.55),
                new THREE.MeshStandardMaterial({ color: '#5b554d', roughness: 0.8 })
            );
            parapet.position.y = h + 0.4;
            group.add(parapet);
            if (hash(seed + 7) > 0.4) {
                const hvac = new THREE.Mesh(
                    new THREE.BoxGeometry(1.6, 0.8, 1.2),
                    new THREE.MeshStandardMaterial({ color: '#8b9094', metalness: 0.35, roughness: 0.45 })
                );
                hvac.position.set(w * 0.18, h + 0.85, d * 0.12);
                hvac.castShadow = true;
                group.add(hvac);
            }
        }

        group.position.set(x, 0, z);
        return group;
    }

    _sidewalkClearance() {
        return ROAD_HALF_WIDTH + CURB + SIDEWALK + 0.35;
    }

    _footprintClearOfStreet(x, z, w, d) {
        const half = Math.max(w, d) / 2 + 0.28;
        return this._distToRoad(x, z) >= this._sidewalkClearance() + half;
    }

    _addBlocks() {
        const districts = [
            { x: 10, z: 20, rx: 13, rz: 11, step: 8, floors: [3, 5], kinds: ['plaster', 'brick'], w: 3.8, d: 3.8 },
            { x: 28, z: 74, rx: 46, rz: 26, step: 11, floors: [5, 9], kinds: ['glass', 'concrete', 'plaster'], w: 4.8, d: 4.6 },
            { x: 84, z: 74, rx: 26, rz: 26, step: 11, floors: [4, 7], kinds: ['plaster', 'concrete', 'brick'], w: 4.8, d: 4.6 },
            { x: -82, z: 58, rx: 28, rz: 26, step: 11, floors: [3, 6], kinds: ['brick', 'plaster'], w: 4.6, d: 4.4 },
            { x: 8, z: -54, rx: 42, rz: 28, step: 11, floors: [3, 6], kinds: ['brick', 'plaster', 'concrete'], w: 4.8, d: 4.6 }
        ];
        const blockCenters = [
            [17, 61], [39, 61], [61, 61], [83, 61],
            [-5, 83], [17, 83], [61, 83], [83, 83],
            [-93, 47], [-71, 47], [-93, 69],
            [2, 16], [8, 12],
            [-17, -65], [5, -43], [5, -65], [27, -43], [27, -65]
        ];
        let n = 1;
        for (const [cx, cz] of blockCenters) {
            const district = districts.find((item) => {
                const nx = (cx - item.x) / item.rx;
                const nz = (cz - item.z) / item.rz;
                return nx * nx + nz * nz <= 1.15;
            }) || districts[1];
            const w = district.w + hash(n + 2) * 0.4;
            const d = district.d + hash(n + 4) * 0.4;
            if (!isLand(cx, cz) || this._plotOccupies(cx, cz) || this._landmarkOccupies(cx, cz) || !this._footprintClearOfStreet(cx, cz, w, d)) {
                n += 1;
                continue;
            }
            const floors = district.floors[0] + Math.floor(hash(n + 5) * (district.floors[1] - district.floors[0] + 1));
            this.scene.add(this._makeBuilding(
                cx,
                cz,
                w,
                d,
                floors,
                district.kinds[n % district.kinds.length],
                n
            ));
            n += 1;
        }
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
            this._addFrameHouse(group, site, built);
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

    _addFrameHouse(group, site, built) {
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

        const levels = new Set([0]);
        for (const bar of built.bars || []) {
            if (String(bar.materialKey || '').startsWith('pile')) continue;
            if (Math.abs(bar.by - bar.ay) > 0.25) continue;
            const y = (bar.ay + bar.by) / 2;
            if (y > 0.35) levels.add(Math.round(y * 10) / 10);
        }
        const slabMat = new THREE.MeshStandardMaterial({ color: '#cfc6b8', roughness: 0.86 });
        for (const y of levels) {
            const slab = new THREE.Mesh(
                new THREE.BoxGeometry(built.width, 0.12, built.depth),
                slabMat
            );
            slab.position.set(ox, y + 0.02, oz);
            slab.castShadow = true;
            slab.receiveShadow = true;
            group.add(slab);
        }
        this._addPlayerFrame(group, built.bars, ox, oz);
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

    _addStreetFurniture() {
        const poleMat = new THREE.MeshStandardMaterial({ color: '#3a4046', metalness: 0.45, roughness: 0.42 });
        const lampMat = new THREE.MeshStandardMaterial({
            color: '#f4e2b8',
            emissive: '#f0d59a',
            emissiveIntensity: 0.28
        });
        const trunkMat = new THREE.MeshStandardMaterial({ color: '#6a4a32', roughness: 0.92 });
        const crownMat = new THREE.MeshStandardMaterial({ color: '#3b6a38', roughness: 0.86 });
        const benchMat = new THREE.MeshStandardMaterial({ color: '#6b4a32', roughness: 0.8 });
        const hydrantMat = new THREE.MeshStandardMaterial({ color: '#b4332a', roughness: 0.45, metalness: 0.2 });

        const lampSpots = [];
        const treeSpots = [];
        for (const road of ROADS) {
            const frame = this._roadFrame(road);
            const steps = Math.max(2, Math.floor(frame.len / 18));
            for (let i = 0; i <= steps; i++) {
                const t = i / steps;
                const x = road.x1 + frame.dx * t;
                const z = road.z1 + frame.dz * t;
                const side = i % 2 === 0 ? 1 : -1;
                const lx = x + side * (ROAD_HALF_WIDTH + 1.7) * frame.px;
                const lz = z + side * (ROAD_HALF_WIDTH + 1.7) * frame.pz;
                if (!this._plotOccupies(lx, lz) && !this._landmarkOccupies(lx, lz) && isLand(lx, lz)) lampSpots.push([lx, lz, frame, side]);
                if (i % 2 === 0) {
                    const tx = x - side * (ROAD_HALF_WIDTH + 1.85) * frame.px;
                    const tz = z - side * (ROAD_HALF_WIDTH + 1.85) * frame.pz;
                    if (!this._plotOccupies(tx, tz) && !this._landmarkOccupies(tx, tz) && isLand(tx, tz)) treeSpots.push([tx, tz]);
                }
            }
        }

        lampSpots.forEach(([x, z, frame, side], index) => {
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 4.6, 8), poleMat);
            pole.position.set(x, 2.3, z);
            pole.castShadow = true;
            this.scene.add(pole);
            const arm = this._orientedBox(0.08, 0.08, 1.1, poleMat, x - side * 0.5 * frame.px, 4.5, z - side * 0.5 * frame.pz, frame.yaw);
            this.scene.add(arm);
            const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), lampMat);
            lamp.position.set(
                x - side * 1.0 * frame.px,
                4.38,
                z - side * 1.0 * frame.pz
            );
            this.scene.add(lamp);

            if (index % 5 === 0) {
                const bench = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.42), benchMat);
                bench.position.set(x + 1.4, 0.42, z + 0.8);
                bench.castShadow = true;
                this.scene.add(bench);
            }
            if (index % 7 === 0) {
                const hydrant = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.7, 8), hydrantMat);
                hydrant.position.set(x - 1.1, 0.4, z - 0.6);
                hydrant.castShadow = true;
                this.scene.add(hydrant);
            }
        });

        treeSpots.forEach(([x, z], i) => {
            const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.1, 7), trunkMat);
            trunk.position.set(x, 1.05, z);
            trunk.castShadow = true;
            const crown = new THREE.Mesh(
                new THREE.IcosahedronGeometry(1.25 + hash(i) * 0.45, 0),
                crownMat
            );
            crown.position.set(x, 2.7, z);
            crown.castShadow = true;
            this.scene.add(trunk, crown);
        });

        for (let i = 0; i < 36; i++) {
            const x = -40 + hash(i + 20) * 90;
            const z = 120 + hash(i + 40) * 50;
            if (!isLand(x, z) || this._nearRoad(x, z) || this._plotOccupies(x, z)) continue;
            const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 2.3, 6), trunkMat);
            trunk.position.set(x, 1.15, z);
            const crown = new THREE.Mesh(
                new THREE.IcosahedronGeometry(1.45 + hash(i) * 0.55, 0),
                new THREE.MeshStandardMaterial({ color: hash(i) > 0.5 ? '#3f6b3a' : '#4d7840', roughness: 0.85 })
            );
            crown.position.set(x, 2.85, z);
            crown.castShadow = true;
            this.scene.add(trunk, crown);
        }

        const parked = [
            [17, 79.3, Math.PI / 2],
            [61, 64.7, Math.PI / 2],
            [-93, 50.6, Math.PI / 2],
            [5, -46.6, Math.PI / 2]
        ];
        parked.forEach(([x, z, heading], i) => {
            if (this._plotOccupies(x, z) || this._parkedCarHitsRoad(x, z, heading, 0.92)) return;
            const car = this._makeCar(i % 2 ? '#6d2f2c' : '#d8d3c8', true);
            car.position.set(x, 0.02, z);
            car.rotation.y = heading;
            car.scale.setScalar(0.92);
            this.scene.add(car);
        });
    }

    _parkedCarHitsRoad(x, z, heading, scale) {
        const halfW = 0.95 * scale;
        const halfL = 2.15 * scale;
        const corners = [[-halfW, -halfL], [halfW, -halfL], [-halfW, halfL], [halfW, halfL], [0, 0]];
        return corners.some(([lx, lz]) => {
            const wx = x + lx * Math.cos(heading) + lz * Math.sin(heading);
            const wz = z - lx * Math.sin(heading) + lz * Math.cos(heading);
            return this._distToRoad(wx, wz) <= ROAD_HALF_WIDTH;
        });
    }

    _distToRoad(x, z) {
        let nearest = Infinity;
        for (const road of ROADS) {
            const dx = road.x2 - road.x1;
            const dz = road.z2 - road.z1;
            const len2 = dx * dx + dz * dz || 1;
            let t = ((x - road.x1) * dx + (z - road.z1) * dz) / len2;
            t = Math.max(0, Math.min(1, t));
            nearest = Math.min(nearest, Math.hypot(x - (road.x1 + dx * t), z - (road.z1 + dz * t)));
        }
        return nearest;
    }

    _nearRoad(x, z) {
        return this._distToRoad(x, z) < 8;
    }

    _makeCar(color = '#1f4f78', parked = false) {
        const car = new THREE.Group();
        const paint = new THREE.MeshPhysicalMaterial({
            color,
            roughness: 0.28,
            metalness: 0.55,
            clearcoat: 0.7,
            clearcoatRoughness: 0.18
        });
        const glass = new THREE.MeshPhysicalMaterial({
            color: '#9ec0d4',
            roughness: 0.08,
            metalness: 0.12,
            transparent: true,
            opacity: 0.72
        });
        const dark = new THREE.MeshStandardMaterial({ color: '#1a1c1f', roughness: 0.55 });
        const chrome = new THREE.MeshStandardMaterial({ color: '#c5c8cc', metalness: 0.8, roughness: 0.25 });

        const body = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.48, 4.15), paint);
        body.position.y = 0.52;
        body.castShadow = true;
        const hood = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.18, 1.25), paint);
        hood.position.set(0, 0.78, 1.28);
        hood.castShadow = true;
        const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.2, 0.85), paint);
        trunk.position.set(0, 0.78, -1.48);
        trunk.castShadow = true;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.52, 1.85), glass);
        cabin.position.set(0, 1.08, -0.12);
        cabin.castShadow = true;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 1.7), paint);
        roof.position.set(0, 1.36, -0.12);
        const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.22, 0.22), dark);
        bumperF.position.set(0, 0.38, 2.12);
        const bumperR = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.22, 0.22), dark);
        bumperR.position.set(0, 0.38, -2.12);
        car.add(body, hood, trunk, cabin, roof, bumperF, bumperR);

        const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.42, 0.06), glass);
        windshield.position.set(0, 1.08, 0.78);
        windshield.rotation.x = -0.28;
        car.add(windshield);

        for (const side of [-1, 1]) {
            const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.12), paint);
            mirror.position.set(side * 0.98, 0.92, 0.62);
            car.add(mirror);
        }

        const wheelMat = new THREE.MeshStandardMaterial({ color: '#161616', roughness: 0.72 });
        const hubMat = new THREE.MeshStandardMaterial({ color: '#b8bcc0', metalness: 0.7, roughness: 0.3 });
        for (const [x, z] of [[-0.86, 1.28], [0.86, 1.28], [-0.86, -1.28], [0.86, -1.28]]) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.26, 16), wheelMat);
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(x, 0.33, z);
            wheel.castShadow = true;
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.28, 10), hubMat);
            hub.rotation.z = Math.PI / 2;
            hub.position.set(x, 0.33, z);
            car.add(wheel, hub);
        }

        if (!parked) {
            const headMat = new THREE.MeshStandardMaterial({
                color: '#f4f1d8',
                emissive: '#f3e7b0',
                emissiveIntensity: 0.85
            });
            const tailMat = new THREE.MeshStandardMaterial({
                color: '#8d1d1d',
                emissive: '#c42828',
                emissiveIntensity: 0.55
            });
            for (const x of [-0.58, 0.58]) {
                const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.08), headMat);
                head.position.set(x, 0.58, 2.1);
                const tail = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.08), tailMat);
                tail.position.set(x, 0.58, -2.1);
                car.add(head, tail);
            }
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.04), chrome);
            plate.position.set(0, 0.42, 2.2);
            car.add(plate);
        }
        return car;
    }

    syncCar(carState) {
        this.ensureBuilt();
        if (!this.car || !carState) return;
        this.car.position.set(carState.x, 0.12, carState.z);
        this.car.scale.setScalar(1.12);
        this.car.rotation.y = carState.heading || 0;
        const back = 11.4;
        const height = 5.0;
        this.camera.position.set(
            carState.x - Math.sin(carState.heading) * back,
            height,
            carState.z - Math.cos(carState.heading) * back
        );
        this.camera.lookAt(carState.x, 1.15, carState.z);
        if (this.sun) {
            this.sun.position.set(carState.x + 48, 92, carState.z + 24);
            this.sun.target.position.set(carState.x, 0, carState.z);
            this.scene.add(this.sun.target);
            if (this.sunDisc) {
                this.sunDisc.position.set(carState.x + 180, 150, carState.z + 90);
            }
        }
    }

    render(carState, width, height, completed = []) {
        this.resize(width, height);
        this.syncPlots(completed);
        this.syncCar(carState);
        this.renderer.render(this.scene, this.camera);
    }
}

export function siteContextLabel(plotId) {
    const site = plotSite(plotId);
    if (!site) return '';
    return site.zone === 'city' ? 'Rivningstomt i staden' : 'Exploateringsområde';
}
