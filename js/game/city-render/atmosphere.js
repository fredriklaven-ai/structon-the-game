/**
 * Himmel, solljus, skuggor, miljökarta och luftperspektiv.
 * Allt styrs av ett ljusläge från moods.js.
 */

import * as THREE from 'three';
import { DEFAULT_MOOD, MoodMixer, sunVector } from './moods.js';

const v3 = () => ({ value: new THREE.Vector3() });
const f1 = (v = 0) => ({ value: v });

/** Uniformer som delas av alla stadens material. */
export const sharedUniforms = {
    uSunDir: v3(), uZenith: v3(), uHorizon: v3(), uSunHaze: v3(),
    uHazeAmount: f1(), uFogDensity: f1(), uFogHeight: f1(50), uTime: f1(),
    uWet: f1(), uWindows: f1(), uLamps: f1(), uWind: f1(), uDaylight: f1(1), uRain: f1(),
    uShadowMask: { value: null },
    // x0, z0, 1/storlek, styrka för den förbakade markskuggan.
    uShadowRect: { value: new THREE.Vector4(0, 0, 1, 0) },
    // Avstånd där dimman blir heltäckande.
    uFogEnd: f1(1100)
};

export const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunHaze;
uniform float uHazeAmount;
vec3 hazeColor(vec3 dir) {
    float s = max(dot(normalize(dir.xz + 1e-5), normalize(uSunDir.xz + 1e-5)), 0.0);
    return mix(uHorizon, uSunHaze, pow(s, 4.0) * uHazeAmount);
}
vec3 skyGradient(vec3 dir) {
    float h = max(dir.y, 0.0);
    vec3 col = mix(hazeColor(dir), uZenith, pow(smoothstep(0.0, 0.75, h), 0.55));
    float mu = max(dot(dir, uSunDir), 0.0);
    col += uSunHaze * uHazeAmount * (pow(mu, 8.0) * 0.18 + pow(mu, 64.0) * 0.5);
    return col;
}
`;

export const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
`;

/** Höjdberoende dis som färgas av solen. Ersätter Three.js vanliga dimma. */
export const CITY_PARS = /* glsl */ `
varying vec3 vCityWorld;
uniform float uFogDensity;
uniform float uTime;
uniform float uFogHeight;
uniform float uWet;
uniform float uWindows;
uniform float uLamps;
uniform float uWind;
uniform float uDaylight;
uniform float uFogEnd;
${SKY_GLSL}
${NOISE_GLSL}
`;

export const FOG_FRAGMENT = /* glsl */ `
{
    vec3 fogRay = vCityWorld - cameraPosition;
    float fogDist = length(fogRay);
    vec3 fogDir = fogRay / max(fogDist, 1e-3);
    float heightFall = exp(-max(vCityWorld.y, 0.0) / uFogHeight);
    float fogAmt = 1.0 - exp(-fogDist * uFogDensity * (0.5 + 0.5 * heightFall));
    fogAmt = max(fogAmt, smoothstep(uFogEnd * 0.45, uFogEnd, fogDist));
    vec3 fogCol = skyGradient(normalize(vec3(fogDir.x + 1e-5, max(fogDir.y, 0.0) * 0.5, fogDir.z)));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogCol, fogAmt);
}
`;

export const WORLD_VERTEX = /* glsl */ `
{
    vec4 cityWorld = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
        cityWorld = instanceMatrix * cityWorld;
    #endif
    vCityWorld = (modelMatrix * cityWorld).xyz;
}
`;

function skyMaterial(octaves, forEnvironment, extra) {
    return new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        defines: { OCTAVES: octaves, ...(forEnvironment ? { ENV: 1 } : {}) },
        uniforms: { ...sharedUniforms, ...extra },
        vertexShader: /* glsl */ `
            varying vec3 vDir;
            void main() {
                vDir = position;
                vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                gl_Position = p.xyww;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vDir;
            uniform vec3 uGround;
            uniform vec3 uCloudDark;
            uniform vec3 uCloudLit;
            uniform vec3 uSunColor;
            uniform float uCover;
            uniform float uDisc;
            uniform float uTime;
            uniform float uWindows;
            uniform float uDaylight;
            ${SKY_GLSL}
            ${NOISE_GLSL}
            float fbm(vec2 p) {
                float a = 0.5, s = 0.0, n = 0.0;
                for (int i = 0; i < OCTAVES; i++) {
                    s += a * vnoise(p);
                    n += a;
                    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
                    a *= 0.5;
                }
                return s / n;
            }
            void main() {
                vec3 dir = normalize(vDir);
                vec3 col = skyGradient(dir);
                float mu = max(dot(dir, uSunDir), 0.0);
                float cover = 0.0;
                if (dir.y > 0.0) {
                    vec2 p = dir.xz / (dir.y + 0.12) * 1.3 + vec2(uTime * 0.004, 3.7);
                    float lo = mix(0.62, 0.2, uCover);
                    float n = fbm(p);
                    cover = smoothstep(lo, lo + 0.28, n) * smoothstep(0.0, 0.16, dir.y);
                    float ahead = fbm(p + uSunDir.xz * 0.15);
                    float light = clamp(0.55 + (n - ahead) * 5.0, 0.0, 1.0);
                    vec3 cloudCol = mix(uCloudDark, uCloudLit, light);
                    cloudCol += uSunHaze * uHazeAmount * pow(mu, 6.0) * 0.6;
                    col = mix(col, cloudCol, cover * 0.92);
                }
                #ifdef ENV
                    // Enkla fasadband ger bilar, glas och våta gator något att spegla.
                    float ang = atan(dir.z, dir.x);
                    float blockH = 0.1 + 0.28 * hash12(vec2(floor(ang * 5.0), 1.0));
                    if (dir.y < blockH && dir.y > -0.05) {
                        float h = hash12(floor(vec2(ang * 40.0, dir.y * 40.0)));
                        vec3 wall = mix(vec3(0.3, 0.26, 0.22), vec3(0.08, 0.09, 0.1), step(0.55, h)) * uDaylight;
                        wall *= 0.6 + 0.8 * max(dot(-dir.xz, uSunDir.xz), 0.0);
                        wall += vec3(1.0, 0.7, 0.4) * step(1.0 - uWindows * 0.4, h) * 0.8;
                        col = mix(col, wall, 0.7);
                    }
                    col = mix(col, uGround, smoothstep(0.0, -0.1, dir.y));
                #else
                    col += uSunColor * 25.0 * uDisc * smoothstep(0.9993, 0.9997, mu) * (1.0 - cover);
                    col = mix(col, hazeColor(dir), smoothstep(0.0, -0.05, dir.y));
                #endif
                gl_FragColor = vec4(col, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`
    });
}

const set3 = (u, a) => u.value.set(a[0], a[1], a[2]);
const ORIGIN = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Atmosphere {
    constructor(scene, renderer, moodId = DEFAULT_MOOD, { flipZ = false } = {}) {
        this.flipZ = flipZ;
        this.scene = scene;
        this.renderer = renderer;
        this.mixer = new MoodMixer(moodId);
        scene.background = null;
        // Reservdimma för material som saknar stadens egen dimma.
        scene.fog = new THREE.FogExp2(0x999999, 0.002);

        this.skyUniforms = { uGround: v3(), uCloudDark: v3(), uCloudLit: v3(), uSunColor: v3(), uCover: f1(), uDisc: f1() };
        this.sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial(4, false, this.skyUniforms));
        this.sky.frustumCulled = false;
        this.sky.renderOrder = 10;
        scene.add(this.sky);

        const sun = new THREE.DirectionalLight(0xffffff, 3);
        sun.castShadow = true;
        sun.shadow.camera.near = 10;
        sun.shadow.camera.far = 420;
        sun.shadow.bias = -0.0004;
        sun.shadow.normalBias = 0.06;
        sun.shadow.radius = 2.5;
        scene.add(sun, sun.target);
        this.sun = sun;
        this.bounce = new THREE.HemisphereLight(0xffffff, 0x444444, 0.5);
        scene.add(this.bounce);

        this.envScene = new THREE.Scene();
        this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial(3, true, this.skyUniforms)));
        this.pmrem = new THREE.PMREMGenerator(renderer);
        this.envTarget = null;
        this.envAge = 0;

        this.range = 60;
        this.lightDir = new THREE.Vector3(0, 1, 0);
        this.basis = new THREE.Matrix4();
        this.invBasis = new THREE.Matrix4();
        this.focus = new THREE.Vector3();
        this.listeners = [];
        this.apply(this.mood);
        this.bakeEnvironment();
    }

    get mood() {
        return this.mixer.current;
    }

    get moodId() {
        return this.mixer.id;
    }

    /** fn(mood, settled) anropas direkt och vid varje ändring. */
    onChange(fn) {
        this.listeners.push(fn);
        fn(this.mood, true);
    }

    /** Byter ljusläge. duration i sekunder ger en mjuk övergång. */
    setMood(id, duration = 0) {
        const resolved = this.mixer.set(id, duration);
        if (!this.mixer.blending) this.settle();
        return resolved;
    }

    settle() {
        this.apply(this.mood);
        this.bakeEnvironment();
        for (const fn of this.listeners) fn(this.mood, true);
    }

    apply(m) {
        const u = sharedUniforms;
        const azimuth = this.flipZ ? 180 - m.azimuth : m.azimuth;
        set3(u.uSunDir, sunVector(azimuth, m.elevation));
        set3(u.uZenith, m.zenith);
        set3(u.uHorizon, m.horizon);
        set3(u.uSunHaze, m.haze);
        u.uHazeAmount.value = m.hazeAmount;
        u.uFogDensity.value = m.fogDensity;
        u.uFogHeight.value = m.fogHeight;
        u.uWet.value = m.wetness;
        u.uWindows.value = m.windows;
        u.uLamps.value = m.lamps;
        u.uWind.value = m.wind;
        u.uRain.value = m.rain;
        u.uDaylight.value = Math.min(1.2, (m.horizon[0] + m.horizon[1] + m.horizon[2]) / 1.9);
        const s = this.skyUniforms;
        set3(s.uGround, m.ground);
        set3(s.uCloudDark, m.cloudDark);
        set3(s.uCloudLit, m.cloudLit);
        set3(s.uSunColor, m.sunColor);
        s.uCover.value = m.cloudCover;
        s.uDisc.value = m.sunDisc;

        this.lightDir.set(...sunVector(azimuth, m.lightElevation));
        this.sun.color.setRGB(...m.sunColor);
        this.sun.intensity = m.sunIntensity;
        this.sun.shadow.intensity = 1 - m.rain * 0.5;
        this.bounce.color.setRGB(...m.ambientSky);
        this.bounce.groundColor.setRGB(...m.ambientGround);
        this.bounce.intensity = m.ambient;
        this.scene.environmentIntensity = m.envIntensity;
        this.scene.fog.color.setRGB(...m.horizon);
        this.scene.fog.density = m.fogDensity * 0.8;
        this.basis.lookAt(this.lightDir, ORIGIN, UP);
        this.invBasis.copy(this.basis).invert();
    }

    bakeEnvironment() {
        const old = this.envTarget;
        this.envTarget = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100);
        this.scene.environment = this.envTarget.texture;
        old?.dispose();
        this.envAge = 0;
    }

    setQuality(q) {
        const sun = this.sun;
        sun.castShadow = q.shadowMapSize > 0;
        if (sun.castShadow) {
            const size = Math.min(q.shadowMapSize, this.renderer.capabilities.maxTextureSize);
            if (sun.shadow.mapSize.x !== size) {
                sun.shadow.mapSize.set(size, size);
                sun.shadow.map?.dispose();
                sun.shadow.map = null;
            }
            this.range = q.shadowRange;
            const cam = sun.shadow.camera;
            cam.left = cam.bottom = -this.range;
            cam.right = cam.top = this.range;
            cam.updateProjectionMatrix();
            sun.shadow.normalBias = ((this.range * 2) / size) * 1.5;
        }
        if (this.sky.material.defines.OCTAVES !== q.cloudOctaves) {
            this.sky.material.defines.OCTAVES = q.cloudOctaves;
            this.sky.material.needsUpdate = true;
        }
    }

    update(camera, x, z, heading, time, dt = 0) {
        if (this.mixer.update(dt)) {
            if (!this.mixer.blending) this.settle();
            else {
                this.apply(this.mood);
                this.envAge += dt;
                if (this.envAge > 0.5) this.bakeEnvironment();
                for (const fn of this.listeners) fn(this.mood, false);
            }
        }
        sharedUniforms.uTime.value = time;
        this.sky.position.copy(camera.position);
        // Skuggområdet ligger framför bilen och flyttas i hela texelsteg.
        const ahead = this.range * 0.45;
        this.focus.set(x + Math.sin(heading) * ahead, 0, z + Math.cos(heading) * ahead);
        const texel = (this.range * 2) / this.sun.shadow.mapSize.x;
        this.focus.applyMatrix4(this.invBasis);
        this.focus.x = Math.round(this.focus.x / texel) * texel;
        this.focus.y = Math.round(this.focus.y / texel) * texel;
        this.focus.applyMatrix4(this.basis);
        this.sun.target.position.copy(this.focus);
        this.sun.position.copy(this.focus).addScaledVector(this.lightDir, 200);
    }
}
