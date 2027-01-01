/**
 * Stadsscen för körning mellan fastigheter.
 * Three.js-material, gator, befintliga hus och terräng. Inte en GTA-produktion,
 * men en läsbar stad där byggherren kör sin egen bil.
 */

import * as THREE from 'three';
import { CITY_PLOTS, ROADS, ROAD_HALF_WIDTH, plotSite } from './city.js';

function hash(n) {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
}

function windowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#8d8680';
    ctx.fillRect(0, 0, 128, 256);
    for (let y = 10; y < 246; y += 18) {
        for (let x = 8; x < 120; x += 16) {
            const lit = hash(x * 13 + y * 7) > 0.45;
            ctx.fillStyle = lit ? '#f2d7a2' : '#243140';
            ctx.fillRect(x, y, 9, 11);
        }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function asphaltTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#3a3d42';
    ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 80; i++) {
        const shade = 48 + Math.floor(hash(i + 3) * 28);
        ctx.fillStyle = `rgb(${shade},${shade},${shade + 2})`;
        ctx.fillRect(hash(i) * 64, hash(i + 9) * 64, 2, 2);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(8, 8);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

export class CityView {
    constructor(renderer) {
        this.renderer = renderer;
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color('#9eb7cc');
        this.scene.fog = new THREE.Fog('#9eb7cc', 90, 280);
        this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
        this.car = null;
        this.built = false;
        this._setupLights();
        this._setupSky();
    }

    _setupLights() {
        this.scene.add(new THREE.HemisphereLight('#e7f1ff', '#5c5348', 0.72));
        const sun = new THREE.DirectionalLight('#fff1d6', 1.55);
        sun.position.set(60, 90, 30);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.near = 4;
        sun.shadow.camera.far = 280;
        sun.shadow.camera.left = -140;
        sun.shadow.camera.right = 140;
        sun.shadow.camera.top = 140;
        sun.shadow.camera.bottom = -140;
        this.scene.add(sun);
        this.sun = sun;
    }

    _setupSky() {
        const sky = new THREE.Mesh(
            new THREE.SphereGeometry(420, 24, 16),
            new THREE.MeshBasicMaterial({ color: '#8eafc8', side: THREE.BackSide, fog: false })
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
        this._addBlocks();
        this._addPlots();
        this._addStreetFurniture();
        this.car = this._makeCar();
        this.scene.add(this.car);
    }

    _addTerrain() {
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(520, 520, 40, 40),
            new THREE.MeshStandardMaterial({ color: '#6d7f58', roughness: 0.96 })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.04;
        ground.receiveShadow = true;
        const pos = ground.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getY(i);
            const hill = Math.sin(x * 0.02) * 1.4 + Math.cos(z * 0.017) * 1.1;
            const outside = Math.max(0, Math.hypot(x, z) - 140) * 0.012;
            pos.setZ(i, hill * 0.04 + outside);
        }
        ground.geometry.computeVertexNormals();
        this.scene.add(ground);

        const water = new THREE.Mesh(
            new THREE.PlaneGeometry(180, 70),
            new THREE.MeshStandardMaterial({ color: '#3d6f86', roughness: 0.18, metalness: 0.25 })
        );
        water.rotation.x = -Math.PI / 2;
        water.position.set(150, -0.2, -190);
        this.scene.add(water);
    }

    _addRoads() {
        const asphalt = new THREE.MeshStandardMaterial({
            map: asphaltTexture(),
            color: '#2c3036',
            roughness: 0.92
        });
        const sidewalk = new THREE.MeshStandardMaterial({ color: '#b7b1a6', roughness: 0.9 });
        for (const road of ROADS) {
            const dx = road.x2 - road.x1;
            const dz = road.z2 - road.z1;
            const len = Math.hypot(dx, dz);
            const horizontal = Math.abs(dx) >= Math.abs(dz);
            const mesh = new THREE.Mesh(
                new THREE.BoxGeometry(horizontal ? len + 8 : ROAD_HALF_WIDTH * 2, 0.08, horizontal ? ROAD_HALF_WIDTH * 2 : len + 8),
                asphalt
            );
            mesh.position.set((road.x1 + road.x2) / 2, 0.02, (road.z1 + road.z2) / 2);
            mesh.receiveShadow = true;
            this.scene.add(mesh);

            const walk = new THREE.Mesh(
                new THREE.BoxGeometry(horizontal ? len + 8 : ROAD_HALF_WIDTH * 2 + 2.2, 0.06, horizontal ? ROAD_HALF_WIDTH * 2 + 2.2 : len + 8),
                sidewalk
            );
            walk.position.set(mesh.position.x, 0.01, mesh.position.z);
            walk.receiveShadow = true;
            this.scene.add(walk);

            const line = new THREE.Mesh(
                new THREE.BoxGeometry(horizontal ? len : 0.18, 0.02, horizontal ? 0.18 : len),
                new THREE.MeshStandardMaterial({ color: '#e8e2c8', roughness: 0.6 })
            );
            line.position.set(mesh.position.x, 0.07, mesh.position.z);
            this.scene.add(line);
        }
    }

    _plotOccupies(x, z) {
        return Object.values(CITY_PLOTS).some((site) => Math.hypot(site.x - x, site.z - z) < 18);
    }

    _addBlocks() {
        const windows = windowTexture();
        const palettes = ['#9a6a52', '#c4b49a', '#8d939c', '#b08968', '#6f7d86', '#d7c7b0'];
        let n = 1;
        for (const cx of [-60, -20, 20, 60]) {
            for (const cz of [-60, -20, 20, 60]) {
                if (this._plotOccupies(cx, cz)) continue;
                const floors = 3 + Math.floor(hash(n) * 5);
                const w = 16 + hash(n + 2) * 8;
                const d = 14 + hash(n + 4) * 8;
                const h = floors * 3.1;
                const mat = new THREE.MeshStandardMaterial({
                    map: windows,
                    color: palettes[n % palettes.length],
                    roughness: 0.72,
                    metalness: 0.04
                });
                const building = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
                building.position.set(cx, h / 2, cz);
                building.castShadow = true;
                building.receiveShadow = true;
                this.scene.add(building);

                const roof = new THREE.Mesh(
                    new THREE.BoxGeometry(w + 0.4, 0.35, d + 0.4),
                    new THREE.MeshStandardMaterial({ color: '#4a4038', roughness: 0.8 })
                );
                roof.position.set(cx, h + 0.15, cz);
                roof.castShadow = true;
                this.scene.add(roof);
                n += 1;
            }
        }
    }

    _addPlots() {
        for (const [id, site] of Object.entries(CITY_PLOTS)) {
            const group = new THREE.Group();
            group.position.set(site.x, 0, site.z);
            if (site.site === 'demolished') {
                const slab = new THREE.Mesh(
                    new THREE.BoxGeometry(22, 0.18, 18),
                    new THREE.MeshStandardMaterial({ color: '#8a8178', roughness: 0.95 })
                );
                slab.position.y = 0.08;
                slab.receiveShadow = true;
                group.add(slab);
                for (let i = 0; i < 7; i++) {
                    const rubble = new THREE.Mesh(
                        new THREE.DodecahedronGeometry(0.45 + hash(i + id.length) * 0.5),
                        new THREE.MeshStandardMaterial({ color: '#7a7068', roughness: 1 })
                    );
                    rubble.position.set(-6 + i * 1.8, 0.4, -3 + (i % 3) * 2.2);
                    rubble.castShadow = true;
                    group.add(rubble);
                }
                const fence = new THREE.Mesh(
                    new THREE.BoxGeometry(23, 1.4, 0.08),
                    new THREE.MeshStandardMaterial({ color: '#d6a23a', roughness: 0.5, metalness: 0.2 })
                );
                fence.position.set(0, 0.8, 9.2);
                group.add(fence);
            } else {
                const field = new THREE.Mesh(
                    new THREE.BoxGeometry(26, 0.12, 20),
                    new THREE.MeshStandardMaterial({ color: '#7f9458', roughness: 1 })
                );
                field.position.y = 0.05;
                field.receiveShadow = true;
                group.add(field);
                for (let i = 0; i < 4; i++) {
                    const stake = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6),
                        new THREE.MeshStandardMaterial({ color: '#d9c7a2' })
                    );
                    stake.position.set(-8 + i * 5.2, 0.8, 7);
                    group.add(stake);
                }
            }
            const sign = new THREE.Mesh(
                new THREE.BoxGeometry(4.2, 1.3, 0.12),
                new THREE.MeshStandardMaterial({ color: site.zone === 'city' ? '#c9842a' : '#2f6f8f' })
            );
            sign.position.set(0, 2.1, 10);
            group.add(sign);
            group.userData.plotId = id;
            this.scene.add(group);
        }
    }

    _addStreetFurniture() {
        for (let x = -80; x <= 80; x += 40) {
            for (let z = -80; z <= 80; z += 20) {
                if (!this._nearRoad(x + 6.4, z)) continue;
                const pole = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.08, 0.1, 4.4, 8),
                    new THREE.MeshStandardMaterial({ color: '#3c4148', metalness: 0.4, roughness: 0.45 })
                );
                pole.position.set(x + 7.6, 2.2, z + 8);
                pole.castShadow = true;
                this.scene.add(pole);
                const lamp = new THREE.Mesh(
                    new THREE.SphereGeometry(0.22, 10, 8),
                    new THREE.MeshStandardMaterial({ color: '#f4e2b8', emissive: '#f0d59a', emissiveIntensity: 0.35 })
                );
                lamp.position.set(x + 7.6, 4.4, z + 8);
                this.scene.add(lamp);
            }
        }
        for (let i = 0; i < 28; i++) {
            const x = -90 + hash(i + 20) * 180;
            const z = 110 + hash(i + 40) * 70;
            const trunk = new THREE.Mesh(
                new THREE.CylinderGeometry(0.18, 0.24, 2.2, 6),
                new THREE.MeshStandardMaterial({ color: '#6a4a32', roughness: 0.9 })
            );
            trunk.position.set(x, 1.1, z);
            const crown = new THREE.Mesh(
                new THREE.SphereGeometry(1.5 + hash(i) * 0.6, 8, 6),
                new THREE.MeshStandardMaterial({ color: '#3f6b3a', roughness: 0.85 })
            );
            crown.position.set(x, 2.8, z);
            crown.castShadow = true;
            this.scene.add(trunk, crown);
        }
    }

    _nearRoad(x, z) {
        return ROADS.some((road) => {
            const dx = road.x2 - road.x1;
            const dz = road.z2 - road.z1;
            const len2 = dx * dx + dz * dz || 1;
            let t = ((x - road.x1) * dx + (z - road.z1) * dz) / len2;
            t = Math.max(0, Math.min(1, t));
            return Math.hypot(x - (road.x1 + dx * t), z - (road.z1 + dz * t)) < 8;
        });
    }

    _makeCar() {
        const car = new THREE.Group();
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(1.8, 0.55, 4.2),
            new THREE.MeshStandardMaterial({ color: '#1f4f78', roughness: 0.35, metalness: 0.45 })
        );
        body.position.y = 0.55;
        body.castShadow = true;
        const cabin = new THREE.Mesh(
            new THREE.BoxGeometry(1.6, 0.5, 2.1),
            new THREE.MeshStandardMaterial({ color: '#9eb6c8', roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.85 })
        );
        cabin.position.set(0, 1.02, -0.15);
        cabin.castShadow = true;
        car.add(body, cabin);
        const wheelMat = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.7 });
        for (const [x, z] of [[-0.85, 1.25], [0.85, 1.25], [-0.85, -1.25], [0.85, -1.25]]) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.28, 12), wheelMat);
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(x, 0.32, z);
            car.add(wheel);
        }
        return car;
    }

    syncCar(carState) {
        this.ensureBuilt();
        if (!this.car || !carState) return;
        this.car.position.set(carState.x, 0.12, carState.z);
        this.car.scale.setScalar(1.15);
        this.car.rotation.y = carState.heading || 0;
        const back = 11;
        const height = 5.2;
        this.camera.position.set(
            carState.x - Math.sin(carState.heading) * back,
            height,
            carState.z - Math.cos(carState.heading) * back
        );
        this.camera.lookAt(carState.x, 1.2, carState.z);
        if (this.sun) {
            this.sun.position.set(carState.x + 40, 80, carState.z + 20);
            this.sun.target.position.set(carState.x, 0, carState.z);
            this.scene.add(this.sun.target);
        }
    }

    render(carState, width, height) {
        this.resize(width, height);
        this.syncCar(carState);
        this.renderer.render(this.scene, this.camera);
    }
}

export function siteContextLabel(plotId) {
    const site = plotSite(plotId);
    if (!site) return '';
    return site.zone === 'city' ? 'Rivningstomt i staden' : 'Exploateringsområde';
}
