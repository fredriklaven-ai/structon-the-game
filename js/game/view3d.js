/**
 * STRUCTON THE GAME - Three.js 3D-vy
 * Visar tomt, geologi, stomme, fasader och laster i en modern 3D-scen.
 * Stommen ritas på nodernas verkliga z. Byggplanet kan flyttas i djupled.
 */

import * as THREE from 'three';
import { MATERIALS, getSoil } from '../engine/materials.js';
import { stressHeatColor } from './ui.js';
import {
    SITE_HALF_DEPTH,
    CONSTRUCTION_PLANE_Z,
    clampBuildZ,
    memberThicknessMeters,
    defaultCameraRig,
    clampPitch,
    clampDistance,
    overviewDistance,
    pairCutawayLayers,
    nodeMeshIds,
    visibleStructureHit,
    memberShowsThroughTerrain,
    chooseBuildPoint
} from './coords3d.js';

const Y_AXIS = new THREE.Vector3(0, 1, 0);

function hexColor(css) {
    return new THREE.Color(css || '#94A3B8');
}

function parseRgb(css) {
    const m = String(css).match(/\d+/g);
    if (!m) return new THREE.Color('#22C55E');
    return new THREE.Color(`rgb(${m[0]}, ${m[1]}, ${m[2]})`);
}

export class View3D {
    constructor(game, canvas) {
        this.game = game;
        this.canvas = canvas;
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: false,
            powerPreference: 'high-performance'
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.05;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color('#8FB4D6');
        this.scene.fog = new THREE.Fog('#8FB4D6', 140, 380);

        this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 500);
        const rig = defaultCameraRig(6.5);
        this.yaw = rig.yaw;
        this.pitch = rig.pitch;
        this.distance = rig.distance;
        this.target = new THREE.Vector3(rig.target.x, rig.target.y, rig.target.z);

        this.raycaster = new THREE.Raycaster();
        this.pointer = new THREE.Vector2();
        this.buildZ = CONSTRUCTION_PLANE_Z;
        this.constructionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.buildZ);
        this.hitPoint = new THREE.Vector3();

        this.terrainGroup = new THREE.Group();
        this.structureGroup = new THREE.Group();
        this.facadeGroup = new THREE.Group();
        this.fxGroup = new THREE.Group();
        this.previewGroup = new THREE.Group();
        this.scene.add(this.terrainGroup, this.structureGroup, this.facadeGroup, this.fxGroup, this.previewGroup);

        this.memberMeshes = new Map();
        this.nodeMeshes = new Map();
        this.terrainKey = '';
        this.facadeKey = '';
        this.gridHelper = null;
        this.rain = null;
        this.previewLine = null;

        this._setupLights();
        this._setupSky();
        this.resize();
        this._applyCamera();
    }

    static create(game, canvas) {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) throw new Error('WebGL saknas');
        return new View3D(game, canvas);
    }

    _setupLights() {
        const hemi = new THREE.HemisphereLight('#DCEBFF', '#3F4A3A', 0.85);
        this.scene.add(hemi);
        const sun = new THREE.DirectionalLight('#FFF4DC', 1.35);
        sun.position.set(28, 46, 22);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.near = 2;
        sun.shadow.camera.far = 160;
        sun.shadow.camera.left = -50;
        sun.shadow.camera.right = 50;
        sun.shadow.camera.top = 50;
        sun.shadow.camera.bottom = -50;
        this.scene.add(sun);
        this.sun = sun;
        const fill = new THREE.DirectionalLight('#9BB7D4', 0.55);
        fill.position.set(-12, 16, 28);
        this.scene.add(fill);
    }

    _setupSky() {
        const geo = new THREE.SphereGeometry(260, 24, 16);
        const mat = new THREE.MeshBasicMaterial({
            color: '#7EACD4',
            side: THREE.BackSide,
            fog: false
        });
        this.sky = new THREE.Mesh(geo, mat);
        this.scene.add(this.sky);
    }

    resize() {
        const rect = this.canvas.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.displayWidth = w;
        this.displayHeight = h;
    }

    _applyCamera() {
        const cp = Math.cos(this.pitch);
        this.camera.position.set(
            this.target.x + this.distance * cp * Math.sin(this.yaw),
            this.target.y + this.distance * Math.sin(this.pitch),
            this.target.z + this.distance * cp * Math.cos(this.yaw)
        );
        this.camera.lookAt(this.target);
    }

    orbit(dx, dy) {
        this.yaw -= dx * 0.0075;
        this.pitch = clampPitch(this.pitch + dy * 0.006);
        this._applyCamera();
    }

    pan(dx, dy) {
        const panScale = this.distance * 0.0018;
        const right = new THREE.Vector3();
        const up = new THREE.Vector3();
        this.camera.matrix.extractBasis(right, up, new THREE.Vector3());
        this.target.addScaledVector(right, -dx * panScale);
        this.target.addScaledVector(up, dy * panScale);
        this._applyCamera();
    }

    zoomBy(factor) {
        this.distance = clampDistance(this.distance / factor);
        this._applyCamera();
    }

    fitOverview() {
        const lvl = this.game.currentLevel;
        const terrain = this.game.physics.terrain;
        let minX = -24;
        let maxX = 24;
        if (terrain) {
            const b = terrain.overviewBounds(6, lvl?.targetHeight || 0);
            minX = b.minX;
            maxX = b.maxX;
        }
        const spanX = Math.max(maxX - minX, 28);
        const rig = defaultCameraRig(lvl?.targetHeight || 6.5);
        const surf = terrain ? terrain.surfaceY(0) : 0;
        const targetHeight = lvl?.targetHeight || 6.5;
        // Rama in tomt och målhöjd. Djup berggrund ska inte dra ut kameran.
        const spanY = Math.max(targetHeight + 14, 16);
        this.yaw = rig.yaw;
        this.pitch = 0.50;
        this.distance = Math.max(rig.distance, overviewDistance(spanX, spanY, this.camera.fov));
        this.target.set((minX + maxX) / 2, surf + Math.max(1.8, targetHeight * 0.48), 0);
        this._applyCamera();
        this.rebuildTerrain();
    }

    setBuildZ(z) {
        this.buildZ = clampBuildZ(z);
        this.constructionPlane.constant = -this.buildZ;
        if (this.gridHelper) this.gridHelper.position.z = this.buildZ;
        return this.buildZ;
    }

    screenToWorld(screenX, screenY) {
        const w = this.displayWidth || 1;
        const h = this.displayHeight || 1;
        this.pointer.x = (screenX / w) * 2 - 1;
        this.pointer.y = -(screenY / h) * 2 + 1;
        this.raycaster.setFromCamera(this.pointer, this.camera);

        const planeHit = this.raycaster.ray.intersectPlane(this.constructionPlane, this.hitPoint);
        const planePoint = planeHit
            ? {
                x: this.hitPoint.x,
                y: this.hitPoint.y,
                z: this.buildZ,
                distance: this.raycaster.ray.origin.distanceTo(this.hitPoint)
            }
            : null;
        const pickables = [];
        for (const mesh of this.nodeMeshes.values()) {
            if (mesh.visible) pickables.push(mesh);
        }
        for (const mesh of this.memberMeshes.values()) {
            if (mesh.visible) pickables.push(mesh);
        }
        const picked = this.raycaster.intersectObjects(pickables, false);

        const occluders = [];
        const collectMeshes = (group) => {
            group.traverse((obj) => {
                if (!obj.isMesh || !obj.visible) return;
                const opacity = obj.material?.opacity;
                if (obj.material?.transparent && opacity != null && opacity < 0.9) return;
                occluders.push(obj);
            });
        };
        collectMeshes(this.terrainGroup);
        collectMeshes(this.facadeGroup);
        const blocked = occluders.length ? this.raycaster.intersectObjects(occluders, false) : [];
        const occluderDistance = blocked.length ? blocked[0].distance : Infinity;

        for (const hit of picked) {
            const drawnOnTop = hit.object.material?.depthTest === false;
            if (visibleStructureHit({
                meshDistance: hit.distance,
                occluderDistance,
                drawnOnTop
            })) {
                return { x: hit.point.x, y: hit.point.y, z: hit.point.z };
            }
        }

        const nearestOccluder = blocked[0];
        let terrainHit = nearestOccluder && this._isInGroup(nearestOccluder.object, this.terrainGroup)
            ? {
                x: nearestOccluder.point.x,
                y: nearestOccluder.point.y,
                distance: nearestOccluder.distance
            }
            : null;
        if (!terrainHit) {
            const softGround = [];
            this.terrainGroup.traverse((obj) => {
                if (obj.isMesh && obj.visible) softGround.push(obj);
            });
            const softHits = softGround.length ? this.raycaster.intersectObjects(softGround, false) : [];
            if (softHits[0]) {
                terrainHit = {
                    x: softHits[0].point.x,
                    y: softHits[0].point.y,
                    distance: softHits[0].distance
                };
            }
        }
        const terrain = this.game.physics.terrain;
        const ui = this.game.ui;
        const pileDrag = ui?.activeTool === 'pile' && ui?.isInteracting;
        const start = ui?.dragStartNode;
        const raise = !!(ui?.isInteracting && start && planePoint && (
            ui.activeTool === 'column' ||
            (Math.abs(planePoint.x - start.x) < 0.85 && planePoint.y > start.y + 0.8)
        ));
        return chooseBuildPoint({
            plane: planePoint,
            terrain: terrainHit,
            surfaceAtPlane: planePoint && terrain ? terrain.surfaceY(planePoint.x) : null,
            surfaceAtTerrain: terrainHit && terrain ? terrain.surfaceY(terrainHit.x) : null,
            buildZ: this.buildZ,
            allowBelow: pileDrag,
            // En planträff i luften behåller höjden även när mark syns bakom planet.
            preferSurface: false,
            raise
        });
    }

    _isInGroup(obj, group) {
        let cur = obj;
        while (cur) {
            if (cur === group) return true;
            cur = cur.parent;
        }
        return false;
    }

    rebuildTerrain() {
        const terrain = this.game.physics.terrain;
        const key = terrain
            ? `${terrain.seed}:${this.game.currentLevel?.id}:${terrain.collapsedTunnels.size}`
            : 'none';
        if (key === this.terrainKey && this.terrainGroup.children.length) return;
        this.terrainKey = key;
        this._clearGroup(this.terrainGroup);

        const lvl = this.game.currentLevel;
        const bounds = terrain
            ? terrain.overviewBounds(10, lvl?.targetHeight || 0)
            : { minX: -30, maxX: 30, minY: -14, maxY: 12 };
        const left = bounds.minX - 8;
        const right = bounds.maxX + 8;
        const zFront = -SITE_HALF_DEPTH;
        const zBack = SITE_HALF_DEPTH;

        if (!terrain) {
            const ground = new THREE.Mesh(
                new THREE.BoxGeometry(right - left, 4, zBack - zFront),
                new THREE.MeshStandardMaterial({ color: '#3E2723', roughness: 0.95 })
            );
            ground.position.set((left + right) / 2, -2, 0);
            ground.receiveShadow = true;
            this.terrainGroup.add(ground);
            return;
        }

        const profile = terrain.sampleProfile(left, right, 0.7);
        this._addSoilVolume(profile, zFront, zBack);
        this._addBedrock(profile, zFront, zBack, bounds.minY - 8);
        this._addCutaway(profile, zFront, -0.02);
        this._addCutaway(profile, zBack, 0.02);
        this._addGroundSurface(profile, zFront, zBack);
        this._addWater(terrain, profile, zFront, zBack);
        this._addTunnels(terrain, zFront, zBack);
        this._addTunnelMouths(terrain, zFront, zBack);
        this._addCracks(terrain, zFront);
        this._addCracks(terrain, zBack);
        this._addHazardMarkers(terrain, zFront, zBack);
        this._addDistantHills(profile, zBack);
        this._addSiteSurroundings();
        this._addGrid(left, right, terrain);
    }

    _addSiteSurroundings() {
        const plotId = this.game.currentLevel?.development?.plotId;
        const plot = plotId ? this.game.company?.ownedPlotIds && plotId : null;
        const city = plotId === 'karrtomten' || plotId === 'tegelkanten' || plotId === 'citylaget';
        const street = new THREE.Mesh(
            new THREE.BoxGeometry(46, 0.08, 8),
            new THREE.MeshStandardMaterial({ color: '#3f434a', roughness: 0.9 })
        );
        street.position.set(0, 0.02, -16);
        street.receiveShadow = true;
        this.terrainGroup.add(street);

        if (city) {
            const pad = new THREE.Mesh(
                new THREE.BoxGeometry(24, 0.1, 18),
                new THREE.MeshStandardMaterial({ color: '#8d847a', roughness: 0.96 })
            );
            pad.position.set(0, 0.06, 1);
            pad.receiveShadow = true;
            this.terrainGroup.add(pad);
            for (const x of [-16, 16]) {
                const neighbor = new THREE.Mesh(
                    new THREE.BoxGeometry(10, 12, 8),
                    new THREE.MeshStandardMaterial({ color: '#9a8474', roughness: 0.78 })
                );
                neighbor.position.set(x, 6, -24);
                neighbor.castShadow = true;
                neighbor.receiveShadow = true;
                this.terrainGroup.add(neighbor);
            }
            for (let i = 0; i < 5; i++) {
                const rubble = new THREE.Mesh(
                    new THREE.DodecahedronGeometry(0.4 + i * 0.05),
                    new THREE.MeshStandardMaterial({ color: '#7d746c', roughness: 1 })
                );
                rubble.position.set(-8 + i * 3.2, 0.35, 12);
                rubble.castShadow = true;
                this.terrainGroup.add(rubble);
            }
        } else if (plot) {
            const field = new THREE.Mesh(
                new THREE.BoxGeometry(40, 0.06, 10),
                new THREE.MeshStandardMaterial({ color: '#6f8a4e', roughness: 1 })
            );
            field.position.set(0, 0.03, 14);
            this.terrainGroup.add(field);
        }
    }

    _addGroundSurface(profile, zFront, zBack) {
        const geo = this._stripGeometry(profile, (p) => p.surfaceY + 0.03, zFront, zBack);
        const soil = getSoil(profile[Math.floor(profile.length / 2)]?.surfaceSoil || 'moraine');
        const mat = new THREE.MeshStandardMaterial({
            color: soil.grassTint || '#3F7D3A',
            roughness: 0.92,
            metalness: 0.02
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        this.terrainGroup.add(mesh);
    }

    _addSoilVolume(profile, zFront, zBack) {
        const layerTypes = ['gravel', 'sand', 'moraine', 'stiff_clay', 'soft_clay', 'wet_soft_clay'];
        for (const type of layerTypes) {
            const soil = getSoil(type);
            const positions = [];
            const indices = [];
            let vi = 0;
            for (let i = 0; i < profile.length - 1; i++) {
                const a = profile[i];
                const b = profile[i + 1];
                const la = (a.layers || []).find(l => l.type === type && l.thickness >= 0.05);
                const lb = (b.layers || []).find(l => l.type === type && l.thickness >= 0.05);
                if (!la || !lb) continue;
                const quad = [
                    a.x, la.topY, zFront, b.x, lb.topY, zFront, b.x, lb.bottomY, zFront, a.x, la.bottomY, zFront,
                    a.x, la.topY, zBack, b.x, lb.topY, zBack, b.x, lb.bottomY, zBack, a.x, la.bottomY, zBack
                ];
                positions.push(...quad);
                // front, back, top, bottom
                indices.push(
                    vi, vi + 1, vi + 2, vi, vi + 2, vi + 3,
                    vi + 4, vi + 6, vi + 5, vi + 4, vi + 7, vi + 6,
                    vi, vi + 4, vi + 5, vi, vi + 5, vi + 1,
                    vi + 3, vi + 2, vi + 6, vi + 3, vi + 6, vi + 7
                );
                vi += 8;
            }
            if (!positions.length) continue;
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geo.setIndex(indices);
            geo.computeVertexNormals();
            const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
                color: soil.fillColor || soil.color,
                roughness: 0.96,
                metalness: 0.0,
                side: THREE.DoubleSide
            }));
            mesh.receiveShadow = true;
            this.terrainGroup.add(mesh);
        }
    }

    _addBedrock(profile, zFront, zBack, deepY) {
        const positions = [];
        const indices = [];
        for (let i = 0; i < profile.length; i++) {
            const p = profile[i];
            positions.push(p.x, p.bedrockY, zFront, p.x, p.bedrockY, zBack, p.x, deepY, zFront, p.x, deepY, zBack);
        }
        for (let i = 0; i < profile.length - 1; i++) {
            const a = i * 4;
            const b = (i + 1) * 4;
            indices.push(
                a, b, b + 1, a, b + 1, a + 1,
                a + 2, a + 3, b + 3, a + 2, b + 3, b + 2,
                a, a + 2, b + 2, a, b + 2, b,
                a + 1, b + 1, b + 3, a + 1, b + 3, a + 3
            );
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
            color: '#2A3344',
            roughness: 0.88,
            metalness: 0.08,
            side: THREE.DoubleSide
        }));
        mesh.receiveShadow = true;
        this.terrainGroup.add(mesh);
    }

    _addCutaway(profile, zFace, zOffset) {
        // Geologisk sektion på båda tomtsidorna så lager syns när kameran orbitar.
        const positions = [];
        const colors = [];
        const indices = [];
        let vi = 0;
        for (let i = 0; i < profile.length - 1; i++) {
            const a = profile[i];
            const b = profile[i + 1];
            for (const [layerA, layerB] of pairCutawayLayers(a.layers || [], b.layers || [])) {
                const soil = getSoil(layerA.type);
                const c = hexColor(soil.fillColor || soil.color);
                positions.push(
                    a.x, layerA.topY, zFace + zOffset,
                    b.x, layerB.topY, zFace + zOffset,
                    b.x, layerB.bottomY, zFace + zOffset,
                    a.x, layerA.bottomY, zFace + zOffset
                );
                for (let t = 0; t < 4; t++) colors.push(c.r, c.g, c.b);
                indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
                vi += 4;
            }
        }
        if (!positions.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.9,
            side: THREE.DoubleSide
        }));
        this.terrainGroup.add(mesh);
    }

    _addWater(terrain, profile, zFront, zBack) {
        const waterMat = new THREE.MeshStandardMaterial({
            color: '#3BA4D8',
            transparent: true,
            opacity: 0.62,
            roughness: 0.18,
            metalness: 0.25
        });
        let run = [];
        const flush = () => {
            if (run.length < 2) {
                run = [];
                return;
            }
            const shape = new THREE.Shape();
            shape.moveTo(run[0].x, run[0].surfaceY);
            for (const p of run) shape.lineTo(p.x, p.surfaceY);
            for (let i = run.length - 1; i >= 0; i--) shape.lineTo(run[i].x, run[i].waterY);
            const geo = new THREE.ExtrudeGeometry(shape, { depth: zBack - zFront, bevelEnabled: false });
            const mesh = new THREE.Mesh(geo, waterMat);
            mesh.position.z = zFront;
            this.terrainGroup.add(mesh);
            run = [];
        };
        for (const p of profile) {
            if (p.waterY != null && p.waterY > p.surfaceY + 0.05) run.push(p);
            else flush();
        }
        flush();
    }

    _addTunnels(terrain, zFront, zBack) {
        for (const t of terrain.tunnels) {
            const collapsed = terrain.collapsedTunnels.has(t.id);
            const geo = new THREE.CylinderGeometry(t.height / 2, t.height / 2, zBack - zFront, 20, 1, false);
            geo.rotateX(Math.PI / 2);
            geo.scale(t.width / t.height, 1, 1);
            const mat = new THREE.MeshStandardMaterial({
                color: collapsed ? '#64748B' : '#0B1220',
                roughness: 0.7,
                side: THREE.DoubleSide
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.set(t.x, t.y, (zFront + zBack) / 2);
            this.terrainGroup.add(mesh);
        }
    }

    _addTunnelMouths(terrain, zFront, zBack) {
        for (const t of terrain.tunnels) {
            const collapsed = terrain.collapsedTunnels.has(t.id);
            const geo = new THREE.CircleGeometry(1, 24);
            geo.scale(t.width / 2, t.height / 2, 1);
            const mat = new THREE.MeshStandardMaterial({
                color: collapsed ? '#64748B' : '#0B1220',
                roughness: 0.75,
                side: THREE.DoubleSide
            });
            const rimGeo = new THREE.RingGeometry(0.92, 1.12, 28);
            rimGeo.scale(t.width / 2, t.height / 2, 1);
            const rimMat = new THREE.MeshStandardMaterial({
                color: collapsed ? '#94A3B8' : '#E2E8F0',
                roughness: 0.55,
                side: THREE.DoubleSide
            });
            for (const [zFace, sign] of [[zFront, -1], [zBack, 1]]) {
                const mesh = new THREE.Mesh(geo.clone(), mat);
                mesh.position.set(t.x, t.y, zFace + sign * 0.06);
                this.terrainGroup.add(mesh);
                const rim = new THREE.Mesh(rimGeo.clone(), rimMat);
                rim.position.set(t.x, t.y, zFace + sign * 0.08);
                this.terrainGroup.add(rim);
            }
            geo.dispose();
            rimGeo.dispose();
        }
    }

    _addCracks(terrain, zFace) {
        for (const crack of terrain.cracks) {
            const poly = terrain.crackPolygon(crack);
            const shape = new THREE.Shape();
            shape.moveTo(crack.x - poly.topHalf, poly.topY);
            shape.lineTo(crack.x + poly.topHalf, poly.topY);
            shape.lineTo(crack.x + poly.botHalf, poly.botY);
            shape.lineTo(crack.x - poly.botHalf, poly.botY);
            const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.4, bevelEnabled: false });
            const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#1F0A0A', roughness: 1 }));
            mesh.position.z = zFace >= 0 ? zFace + 0.05 : zFace - 1.45;
            this.terrainGroup.add(mesh);
            const outline = new THREE.LineLoop(
                new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(crack.x - poly.topHalf, poly.topY, 0),
                    new THREE.Vector3(crack.x + poly.topHalf, poly.topY, 0),
                    new THREE.Vector3(crack.x + poly.botHalf, poly.botY, 0),
                    new THREE.Vector3(crack.x - poly.botHalf, poly.botY, 0)
                ]),
                new THREE.LineBasicMaterial({ color: '#F97316' })
            );
            outline.position.z = zFace >= 0 ? zFace + 0.12 : zFace - 0.12;
            this.terrainGroup.add(outline);
        }
    }

    _addHazardMarkers(terrain, zFront, zBack) {
        const depth = zBack - zFront;
        for (const crack of terrain.cracks) {
            const y = terrain.surfaceY(crack.x) + 0.08;
            const geo = new THREE.BoxGeometry(Math.max(0.35, crack.width || 0.9), 0.12, depth * 0.92);
            const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
                color: '#7C2D12',
                roughness: 0.9,
                emissive: '#9A3412',
                emissiveIntensity: 0.25
            }));
            mesh.position.set(crack.x, y, 0);
            this.terrainGroup.add(mesh);
        }
        for (const t of terrain.tunnels) {
            const y = terrain.surfaceY(t.x) + 0.1;
            const ring = new THREE.Mesh(
                new THREE.RingGeometry(t.width * 0.42, t.width * 0.5, 28),
                new THREE.MeshStandardMaterial({
                    color: '#E2E8F0',
                    roughness: 0.45,
                    side: THREE.DoubleSide,
                    emissive: '#CBD5E1',
                    emissiveIntensity: 0.2
                })
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(t.x, y, 0);
            this.terrainGroup.add(ring);
        }
    }

    _addDistantHills(profile, zBack) {
        const geo = this._stripGeometry(
            profile.map(p => ({
                ...p,
                hillY: 8 + p.surfaceY * 0.4 + Math.sin(p.x * 0.04) * 2.2
            })),
            (p) => p.hillY,
            zBack,
            zBack + 28
        );
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
            color: '#4E6B52',
            roughness: 1
        }));
        this.terrainGroup.add(mesh);
    }

    _addGrid(left, right, terrain) {
        if (this.gridHelper) {
            this.scene.remove(this.gridHelper);
            this.gridHelper.geometry.dispose();
            this.gridHelper.material.dispose();
        }
        const size = 28;
        this.gridHelper = new THREE.GridHelper(size, size, '#7DD3FC', '#1E3A4C');
        this.gridHelper.position.set(0, terrain.surfaceY(0) + 0.04, this.buildZ);
        this.gridHelper.material.transparent = true;
        this.gridHelper.material.opacity = 0.22;
        this.scene.add(this.gridHelper);
    }

    _stripGeometry(profile, yFn, z0, z1) {
        const positions = [];
        const indices = [];
        for (let i = 0; i < profile.length; i++) {
            const p = profile[i];
            const y = yFn(p);
            positions.push(p.x, y, z0, p.x, y, z1);
        }
        for (let i = 0; i < profile.length - 1; i++) {
            const a = i * 2;
            indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
    }

    _clearGroup(group) {
        while (group.children.length) {
            const obj = group.children.pop();
            obj.traverse?.((child) => {
                child.geometry?.dispose?.();
                if (child.material) {
                    if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
                    else child.material.dispose();
                }
            });
        }
    }

    _syncStructure() {
        const physics = this.game.physics;
        const heatmap = this.game.ui?.isHeatmapActive;
        const state = this.game.gameState;
        const showStress = heatmap && (state === 'test' || state === 'simulate' || state === 'report' || physics.stats.maxStressRatio > 0.3);

        const liveMembers = new Set();
        for (const m of physics.members) {
            if (m.isBroken) continue;
            liveMembers.add(m.id);
            this._upsertMember(m, showStress);
        }
        for (const [id, mesh] of this.memberMeshes) {
            if (!liveMembers.has(id)) {
                this.structureGroup.remove(mesh);
                mesh.geometry.dispose();
                mesh.material.dispose();
                this.memberMeshes.delete(id);
            }
        }

        const liveNodes = new Set();
        for (const n of physics.nodes) {
            liveNodes.add(n.id);
            this._upsertNode(n);
        }
        const liveMeshIds = new Set();
        for (const nid of liveNodes) {
            for (const meshId of nodeMeshIds(nid)) liveMeshIds.add(meshId);
        }
        for (const [id, mesh] of this.nodeMeshes) {
            if (!liveMeshIds.has(id)) {
                this.structureGroup.remove(mesh);
                mesh.geometry.dispose();
                mesh.material.dispose();
                this.nodeMeshes.delete(id);
            }
        }

        this._syncFacades();
        this._syncPreview();
        this._syncWeather();
        if (this.gridHelper) {
            this.gridHelper.visible = state === 'build';
        }
    }

    _upsertMember(member, showStress) {
        const id = member.id;
        let mesh = this.memberMeshes.get(id);
        const thickness = memberThicknessMeters(member.material);
        if (!mesh) {
            mesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
                new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: member.material.id?.includes('steel') ? 0.45 : 0.08 })
            );
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.structureGroup.add(mesh);
            this.memberMeshes.set(id, mesh);
        }
        const a = member.nodeA;
        const b = member.nodeB;
        const start = new THREE.Vector3(a.x, a.y, a.z || 0);
        const end = new THREE.Vector3(b.x, b.y, b.z || 0);
        const dir = end.clone().sub(start);
        const rawLen = dir.length();
        if (rawLen < 1e-4) {
            mesh.visible = false;
            return;
        }
        const len = Math.max(0.05, rawLen);
        mesh.position.copy(start).add(end).multiplyScalar(0.5);
        mesh.scale.set(thickness, len, thickness);
        mesh.quaternion.setFromUnitVectors(Y_AXIS, dir.multiplyScalar(1 / rawLen));

        let color = hexColor(member.material.color);
        if (showStress) color = parseRgb(stressHeatColor(member.stressRatio || 0));
        mesh.material.color.copy(color);
        mesh.material.emissive = showStress && member.stressRatio > 0.9
            ? new THREE.Color('#7F1D1D')
            : new THREE.Color('#000000');
        mesh.material.transparent = false;
        mesh.material.opacity = 1;
        const terrain = this.game.physics.terrain;
        const buried = terrain
            ? memberShowsThroughTerrain(
                a.y,
                b.y,
                terrain.surfaceY(a.x),
                terrain.surfaceY(b.x),
                !!member.material?.isPile
            )
            : false;
        mesh.material.depthTest = !buried;
        mesh.renderOrder = buried ? 3 : 0;
        mesh.visible = true;
    }

    _upsertNode(node) {
        const id = node.id;
        let mesh = this.nodeMeshes.get(id);
        if (!mesh) {
            mesh = new THREE.Mesh(
                new THREE.SphereGeometry(0.16, 12, 10),
                new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.15 })
            );
            mesh.castShadow = true;
            this.structureGroup.add(mesh);
            this.nodeMeshes.set(id, mesh);
        }
        mesh.position.set(node.x, node.y, node.z || 0);
        if (node.fixed) mesh.material.color.set('#E11D48');
        else if (node.soilType === 'soft_clay' || node.soilType === 'wet_soft_clay') mesh.material.color.set('#D97706');
        else mesh.material.color.set('#F8FAFC');
        const hover = this.game.ui?.hoverNode === node;
        mesh.scale.setScalar(hover ? 1.35 : 1);
        const terrain = this.game.physics.terrain;
        const buried = terrain ? node.y < terrain.surfaceY(node.x) - 0.05 : false;
        mesh.material.depthTest = !buried;
        mesh.renderOrder = buried ? 3 : 0;
    }

    _syncFacades() {
        const state = this.game.gameState;
        if (state === 'build') {
            if (this.facadeGroup.children.length) this._clearGroup(this.facadeGroup);
            this.facadeKey = '';
            return;
        }
        const rooms = this.game.claddingRooms?.length
            ? this.game.claddingRooms
            : this.game.physics.getFacadeBays(this.game.resolveFacadeStyle?.() || 'glass');
        const progress = state === 'cladding' ? this.game.facadeProgress : 1;
        const seeThrough = state === 'test' || state === 'report';
        const key = `${state}:${Number(progress).toFixed(3)}:${seeThrough}:${rooms.map(room =>
            `${room.leftX}:${room.rightX}:${room.minZ}:${room.maxZ}:${room.topY}:${room.bottomY}:${room.style || ''}`
        ).join('|')}`;
        if (key === this.facadeKey) return;
        this.facadeKey = key;
        this._clearGroup(this.facadeGroup);
        if (!rooms.length) return;
        rooms.forEach((room, i) => {
            const local = this._bayProgress(i, rooms.length, progress);
            if (local <= 0.02) return;
            this._addFacadeBay(room, local, room.style || 'glass', seeThrough);
        });
    }

    _bayProgress(index, total, globalProgress) {
        if (globalProgress >= 1) return 1;
        if (total <= 0) return globalProgress;
        const start = index / (total + 0.35);
        const end = (index + 1) / (total + 0.35);
        return Math.max(0, Math.min(1, (globalProgress - start) / Math.max(0.08, end - start)));
    }

    _addFacadeBay(room, progress, style, seeThrough) {
        const w = Math.max(0.4, room.rightX - room.leftX);
        const h = Math.max(0.4, (room.topY - room.bottomY) * progress);
        const z0 = Number.isFinite(room.minZ) ? room.minZ : 0;
        const z1 = Number.isFinite(room.maxZ) ? room.maxZ : z0;
        const d = Math.max(0.18, z1 - z0);
        const palette = this._facadePalette(style);
        const opacity = seeThrough ? 0.38 : 0.94;
        const mat = new THREE.MeshStandardMaterial({
            color: palette.wall,
            roughness: style === 'curtain' || style === 'glass' ? 0.22 : 0.78,
            metalness: style === 'curtain' ? 0.35 : 0.05,
            transparent: true,
            opacity
        });
        const glass = new THREE.MeshStandardMaterial({
            color: palette.glass,
            roughness: 0.12,
            metalness: 0.45,
            transparent: true,
            opacity: seeThrough ? 0.28 : 0.55
        });

        const cx = (room.leftX + room.rightX) / 2;
        const cy = room.bottomY + h / 2;
        const cz = (z0 + z1) / 2;

        const front = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), mat);
        front.position.set(cx, cy, z0 - 0.08);
        front.castShadow = !seeThrough;
        this.facadeGroup.add(front);

        const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), mat.clone());
        back.position.set(cx, cy, z1 + 0.08);
        this.facadeGroup.add(back);

        const left = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, d), mat.clone());
        left.position.set(room.leftX, cy, cz);
        this.facadeGroup.add(left);

        const right = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, d), mat.clone());
        right.position.set(room.rightX, cy, cz);
        this.facadeGroup.add(right);

        const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, h * 0.48, 0.06), glass);
        win.position.set(cx, cy + h * 0.04, z0 - 0.16);
        this.facadeGroup.add(win);

        if (progress > 0.98) {
            const roof = new THREE.Mesh(
                new THREE.BoxGeometry(w + 0.2, 0.12, d + 0.2),
                new THREE.MeshStandardMaterial({ color: palette.roof, roughness: 0.7, transparent: seeThrough, opacity: seeThrough ? 0.45 : 1 })
            );
            roof.position.set(cx, room.bottomY + (room.topY - room.bottomY) + 0.04, cz);
            roof.castShadow = true;
            this.facadeGroup.add(roof);
        }
    }

    _facadePalette(style) {
        if (style === 'wood') return { wall: '#9E2E26', glass: '#BFDBFE', roof: '#4E120F' };
        if (style === 'brick') return { wall: '#92400E', glass: '#7DD3FC', roof: '#78350F' };
        if (style === 'curtain') return { wall: '#1E293B', glass: '#38BDF8', roof: '#334155' };
        return { wall: '#475569', glass: '#7DD3FC', roof: '#334155' };
    }

    _syncPreview() {
        this._clearGroup(this.previewGroup);
        const ui = this.game.ui;
        if (!ui?.isInteracting || !ui.dragStartNode || this.game.gameState !== 'build') return;
        const start = ui.dragStartNode;
        const world = ui.currentPointerWorld;
        if (!world) return;
        const nearest = this.game.physics.findNearestNode(world.x, world.y, ui.snapRadius, world.z ?? ui.buildZ);
        const target = nearest || ui.snapToGrid(world);
        const geo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(start.x, start.y, start.z || 0),
            new THREE.Vector3(target.x, target.y, target.z || 0)
        ]);
        const matDef = MATERIALS[ui.selectedMaterial] || MATERIALS.wood;
        const span = Math.hypot(target.x - start.x, target.y - start.y, (target.z || 0) - (start.z || 0));
        const line = new THREE.Line(geo, new THREE.LineDashedMaterial({
            color: span > matDef.maxSpan ? '#EF4444' : '#38BDF8',
            dashSize: 0.35,
            gapSize: 0.2
        }));
        line.computeLineDistances();
        this.previewGroup.add(line);
    }

    _syncWeather() {
        const env = this.game.environment;
        const storm = Math.min(1, (env.windSpeed / 40) * 0.6 + env.rainIntensity * 0.4);
        const sky = storm < 0.2 ? '#8FB4D6' : storm < 0.6 ? '#6B7C93' : '#2A3348';
        this.scene.background.set(sky);
        this.scene.fog.color.set(sky);
        this.sky.material.color.set(sky);
        this.sun.intensity = 1.35 - storm * 0.7;

        if (!this.rain) {
            const count = 700;
            const positions = new Float32Array(count * 3);
            for (let i = 0; i < count; i++) {
                positions[i * 3] = (Math.random() - 0.5) * 80;
                positions[i * 3 + 1] = Math.random() * 50;
                positions[i * 3 + 2] = (Math.random() - 0.5) * 40;
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            this.rain = new THREE.Points(geo, new THREE.PointsMaterial({
                color: '#DBEAFE',
                size: 0.12,
                transparent: true,
                opacity: 0.7
            }));
            this.fxGroup.add(this.rain);
        }
        this.rain.visible = env.rainIntensity > 0.05;
        if (this.rain.visible) {
            const arr = this.rain.geometry.attributes.position.array;
            for (let i = 0; i < arr.length; i += 3) {
                arr[i] += env.windSpeed * 0.02;
                arr[i + 1] -= 0.55 + env.rainIntensity * 0.4;
                if (arr[i + 1] < -4) arr[i + 1] = 42;
                if (arr[i] > 40) arr[i] = -40;
            }
            this.rain.geometry.attributes.position.needsUpdate = true;
            this.rain.material.opacity = 0.35 + env.rainIntensity * 0.45;
        }

        if (env.lightningFlash > 0) {
            this.renderer.toneMappingExposure = 1.05 + env.lightningFlash * 1.4;
        } else {
            this.renderer.toneMappingExposure = 1.05;
        }
    }

    render() {
        this.rebuildTerrain();
        this._syncStructure();
        this.renderer.render(this.scene, this.camera);
    }
}
