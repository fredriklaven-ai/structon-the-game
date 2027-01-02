/**
 * Effekter som följer ljusläget: fejkade ljusfläckar under lyktorna, ett fåtal
 * riktiga punktljus, regn och förbakad markskugga för låg kvalitet.
 */

import * as THREE from 'three';
import { sharedUniforms } from './atmosphere.js';
import { SCALE, makeRng } from './core.js';

const MAX_POINT_LIGHTS = 4;

function poolGeometry(points, radius) {
    const pos = [], uv = [], idx = [];
    points.forEach(([x, , z], i) => {
        const y = SCALE.walkY + 0.03;
        pos.push(x - radius, y, z + radius, x + radius, y, z + radius, x + radius, y, z - radius, x - radius, y, z - radius);
        uv.push(-1, -1, 1, -1, 1, 1, -1, 1);
        idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
}

export function lightPoolMaterial(color = [1, 0.62, 0.3], strength = 0.16) {
    return new THREE.ShaderMaterial({
        uniforms: { uLamps: sharedUniforms.uLamps, uDaylight: sharedUniforms.uDaylight, uColor: { value: new THREE.Vector3(...color).multiplyScalar(strength) } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
        vertexShader: 'varying vec2 vQ; varying float vD; void main(){ vQ = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
        fragmentShader: `uniform vec3 uColor; uniform float uLamps; uniform float uDaylight; varying vec2 vQ; varying float vD;
            void main(){
                float k = clamp(1.0 - length(vQ), 0.0, 1.0);
                k = k * k * uLamps * (1.3 - 0.8 * min(uDaylight, 1.0)) * (1.0 - smoothstep(120.0, 220.0, vD));
                gl_FragColor = vec4(uColor * k, 1.0);
            }`
    });
}

/** Gatljus: en samlad ljusfläcksmesh plus högst fyra punktljus närmast kameran. */
export class StreetLights {
    constructor(points, { radius = 9, pointLights = MAX_POINT_LIGHTS } = {}) {
        this.points = points;
        this.group = new THREE.Group();
        this.group.name = 'street-lights';
        this.pools = new THREE.Mesh(poolGeometry(points, radius), lightPoolMaterial());
        this.pools.renderOrder = 2;
        this.group.add(this.pools);
        this.real = [];
        for (let i = 0; i < Math.min(MAX_POINT_LIGHTS, pointLights, points.length); i++) {
            const l = new THREE.PointLight(0xffb870, 0, 18, 1.6);
            this.group.add(l);
            this.real.push(l);
        }
        this.timer = 0;
    }

    setRealLights(on) {
        for (const l of this.real) l.visible = on;
    }

    update(x, z, dt) {
        const on = sharedUniforms.uLamps.value;
        this.pools.visible = on > 0.01;
        if (!this.real.length || !this.real[0].visible) return;
        this.timer -= dt;
        if (this.timer <= 0) {
            this.timer = 0.25;
            const near = this.points.map((p) => [(p[0] - x) ** 2 + (p[2] - z) ** 2, p]).sort((a, b) => a[0] - b[0]);
            this.real.forEach((l, i) => l.position.set(...near[i][1]));
        }
        const k = on * (1.2 - Math.min(1, sharedUniforms.uDaylight.value));
        for (const l of this.real) l.intensity = 25 * k;
    }
}

/** Regnstreck i en låda som följer kameran. */
export class Rain {
    constructor(max = 3000) {
        const rng = makeRng(17);
        const pos = new Float32Array(max * 6), end = new Float32Array(max * 2);
        for (let i = 0; i < max; i++) {
            const p = [rng(), rng(), rng()];
            pos.set(p, i * 6); pos.set(p, i * 6 + 3);
            end[i * 2 + 1] = 1;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
        this.max = max;
        this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({
            uniforms: { uTime: sharedUniforms.uTime, uRain: sharedUniforms.uRain, uDaylight: sharedUniforms.uDaylight, uWind: sharedUniforms.uWind },
            transparent: true, depthWrite: false,
            vertexShader: `attribute float aEnd; uniform float uTime; uniform float uWind; varying float vA;
                void main(){
                    vec3 box = vec3(36.0, 20.0, 36.0);
                    vec3 vel = vec3(uWind * 3.0, -14.0, uWind);
                    vec3 p = mod(position * box + vel * uTime - cameraPosition, box) - box * 0.5;
                    vA = (1.0 - aEnd * 0.7) * (1.0 - smoothstep(10.0, 18.0, length(p.xz)));
                    p += cameraPosition - vel * 0.035 * aEnd;
                    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
                }`,
            fragmentShader: `uniform float uRain; uniform float uDaylight; varying float vA;
                void main(){ gl_FragColor = vec4(vec3(0.75, 0.8, 0.85) * (0.3 + uDaylight), 0.4 * vA * uRain); }`
        }));
        this.mesh.frustumCulled = false;
        this.mesh.name = 'rain';
        this.count = max;
    }

    setCount(n) { this.count = Math.min(n, this.max); }

    update() {
        const r = sharedUniforms.uRain.value;
        this.mesh.visible = r > 0.02;
        this.mesh.geometry.setDrawRange(0, Math.floor(this.count * r) * 2);
    }
}

/** Konvext hölje för en handfull punkter. */
function hull(pts) {
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => {
        const out = [];
        for (const p of list) {
            while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
            out.push(p);
        }
        out.pop();
        return out;
    };
    return [...half(pts), ...half([...pts].reverse())];
}

/** Förbakad skugga på marken från husens volymer. */
export class BakedShadows {
    constructor(blockers, bounds, size = 1024) {
        this.blockers = blockers;
        this.size = size;
        this.extent = Math.max(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0);
        this.x0 = bounds.x0;
        this.z0 = bounds.z0;
        this.canvas = document.createElement('canvas');
        this.canvas.width = this.canvas.height = size;
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.flipY = false;
    }

    bake(lightDir) {
        const g = this.canvas.getContext('2d');
        const s = this.size / this.extent;
        g.fillStyle = '#000';
        g.fillRect(0, 0, this.size, this.size);
        g.fillStyle = '#fff';
        g.filter = 'blur(1.5px)';
        const kx = -lightDir.x / Math.max(lightDir.y, 0.2), kz = -lightDir.z / Math.max(lightDir.y, 0.2);
        for (const b of this.blockers) {
            const c = [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]];
            const pts = hull([...c, ...c.map(([x, z]) => [x + kx * b.height, z + kz * b.height])]);
            g.beginPath();
            pts.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo']((x - this.x0) * s, (z - this.z0) * s));
            g.fill();
        }
        g.filter = 'none';
        this.texture.needsUpdate = true;
        sharedUniforms.uShadowMask.value = this.texture;
        sharedUniforms.uShadowRect.value.set(this.x0, this.z0, 1 / this.extent, 0.85);
    }

    disable() {
        sharedUniforms.uShadowRect.value.w = 0;
    }
}
