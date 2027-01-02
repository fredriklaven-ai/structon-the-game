/**
 * Efterbehandling: HDR-rendering, skärmrymds-AO, bloom, filmisk tonmappning och färggradering.
 */

import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

function pass(fragmentShader, uniforms, defines = {}) {
    return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
}

const DEPTH = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uNearFar;
uniform vec2 uProj;
float viewZ(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    float n = uNearFar.x, f = uNearFar.y;
    return (n * f) / (f - d * (f - n));
}
vec3 viewPos(vec2 uv) {
    float z = viewZ(uv);
    return vec3((uv * 2.0 - 1.0) * uProj * z, -z);
}
`;

const AO_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec2 uTexel;
${DEPTH}
void main() {
    float d = texture2D(tDepth, vUv).x;
    if (d >= 0.9999) { gl_FragColor = vec4(1.0); return; }
    vec3 p = viewPos(vUv);
    vec3 r = viewPos(vUv + vec2(uTexel.x, 0.0)) - p;
    vec3 l = p - viewPos(vUv - vec2(uTexel.x, 0.0));
    vec3 t = viewPos(vUv + vec2(0.0, uTexel.y)) - p;
    vec3 b = p - viewPos(vUv - vec2(0.0, uTexel.y));
    vec3 dx = abs(r.z) < abs(l.z) ? r : l;
    vec3 dy = abs(t.z) < abs(b.z) ? t : b;
    vec3 n = cross(dx, dy);
    n = dot(n, n) > 1e-12 ? normalize(n) : vec3(0.0, 0.0, 1.0);
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float radius = 1.4;
    vec2 scale = radius / (-p.z) / uProj * 0.5;
    float occ = 0.0;
    for (int i = 0; i < 12; i++) {
        float fi = float(i) + 0.5;
        float a = fi * 2.39996 + noise * 6.2832;
        float rr = sqrt(fi / 12.0);
        vec2 o = vec2(cos(a), sin(a)) * rr * scale;
        vec3 v = viewPos(vUv + o) - p;
        float dist = length(v);
        occ += max(dot(n, v / max(dist, 1e-4)) - 0.15, 0.0) * (1.0 - smoothstep(radius * 0.5, radius * 1.6, dist));
    }
    float ao = clamp(1.0 - occ / 12.0 * 2.2, 0.0, 1.0);
    ao = mix(ao, 1.0, smoothstep(50.0, 120.0, -p.z));
    gl_FragColor = vec4(ao, ao, ao, 1.0);
}
`;

const BRIGHT_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 uTexel;
void main() {
    vec3 c = vec3(0.0);
    c += texture2D(tColor, vUv + uTexel * vec2(-1, -1)).rgb;
    c += texture2D(tColor, vUv + uTexel * vec2(1, -1)).rgb;
    c += texture2D(tColor, vUv + uTexel * vec2(-1, 1)).rgb;
    c += texture2D(tColor, vUv + uTexel * vec2(1, 1)).rgb;
    c = clamp(c * 0.25, vec3(0.0), vec3(12.0));
    float l = max(c.r, max(c.g, c.b));
    float k = clamp((l - 1.0) / 1.5, 0.0, 1.0);
    gl_FragColor = vec4(c * k * k, 1.0);
}
`;

const BLUR_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 uDir;
void main() {
    vec3 c = texture2D(tColor, vUv).rgb * 0.227;
    c += (texture2D(tColor, vUv + uDir * 1.385).rgb + texture2D(tColor, vUv - uDir * 1.385).rgb) * 0.316;
    c += (texture2D(tColor, vUv + uDir * 3.231).rgb + texture2D(tColor, vUv - uDir * 3.231).rgb) * 0.0703;
    gl_FragColor = vec4(c, 1.0);
}
`;

const FINAL_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tBloom;
uniform sampler2D tBloom2;
uniform sampler2D tAO;
uniform vec2 uTexel;
uniform vec2 uAoTexel;
uniform float uExposure;
uniform float uTime;
uniform float uSaturation;
uniform float uBloom;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
${DEPTH}

// ACES-anpassning (Narkowicz) med mjukare fot.
vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
    vec3 c = max(texture2D(tColor, vUv).rgb, vec3(0.0));
    #ifdef FXAA
        vec3 nw = texture2D(tColor, vUv + uTexel * vec2(-1, -1)).rgb;
        vec3 ne = texture2D(tColor, vUv + uTexel * vec2(1, -1)).rgb;
        vec3 sw = texture2D(tColor, vUv + uTexel * vec2(-1, 1)).rgb;
        vec3 se = texture2D(tColor, vUv + uTexel * vec2(1, 1)).rgb;
        vec4 L = vec4(luma(nw), luma(ne), luma(sw), luma(se));
        L = L / (1.0 + L);
        float lm = luma(c); lm = lm / (1.0 + lm);
        float lmin = min(lm, min(min(L.x, L.y), min(L.z, L.w)));
        float lmax = max(lm, max(max(L.x, L.y), max(L.z, L.w)));
        if (lmax - lmin > 0.06) {
            vec2 dir = vec2(-((L.x + L.y) - (L.z + L.w)), (L.x + L.z) - (L.y + L.w));
            float red = max((L.x + L.y + L.z + L.w) * 0.03125, 1.0 / 128.0);
            dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -6.0, 6.0) * uTexel;
            vec3 a = 0.5 * (texture2D(tColor, vUv - dir / 6.0).rgb + texture2D(tColor, vUv + dir / 6.0).rgb);
            vec3 b = a * 0.5 + 0.25 * (texture2D(tColor, vUv - dir * 0.5).rgb + texture2D(tColor, vUv + dir * 0.5).rgb);
            float lb = luma(b); lb = lb / (1.0 + lb);
            c = (lb < lmin || lb > lmax) ? a : b;
        }
    #endif
    #ifdef AO
        float z = viewZ(vUv);
        float ao = 0.0, wsum = 0.0;
        for (int i = -1; i <= 2; i++) for (int j = -1; j <= 2; j++) {
            vec2 uv = vUv + (vec2(i, j) - 0.5) * uAoTexel * 1.2;
            float w = 1.0 / (0.02 + abs(viewZ(uv) - z) / z * 10.0);
            ao += texture2D(tAO, uv).r * w;
            wsum += w;
        }
        ao /= wsum;
        // AO påverkar främst de mörkare, indirekt belysta partierna.
        c *= mix(ao, 1.0, smoothstep(0.6, 2.5, luma(c)) * 0.6);
    #endif
    #ifdef BLOOM
        c += (texture2D(tBloom, vUv).rgb * 0.14 + texture2D(tBloom2, vUv).rgb * 0.16) * uBloom;
    #endif
    c = aces(c * uExposure);
    // Gradering från ljusläget: dämpad mättnad och tonade skuggor och högdagrar.
    float l = luma(c);
    c = mix(vec3(l), c, uSaturation);
    c *= mix(uShadowTint, uHighlightTint, smoothstep(0.05, 0.6, l));
    vec2 q = vUv - 0.5;
    c *= 1.0 - dot(q, q) * 0.45;
    c = toSRGB(clamp(c, 0.0, 1.0));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
    float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 100.0, vec2(12.9898, 78.233))) * 43758.5453);
    c += (g - 0.5) * 0.018;
    gl_FragColor = vec4(c, 1.0);
}
`;

export class PostPipeline {
    constructor(renderer) {
        this.renderer = renderer;
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
        this.quad = new THREE.Mesh(g);
        this.quad.frustumCulled = false;
        this.scene = new THREE.Scene();
        this.scene.add(this.quad);
        this.supported = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
        this.shared = { tDepth: { value: null }, uNearFar: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() } };
        this.aoPass = pass(AO_FRAG, { ...this.shared, uTexel: { value: new THREE.Vector2() } });
        this.brightPass = pass(BRIGHT_FRAG, { tColor: { value: null }, uTexel: { value: new THREE.Vector2() } });
        this.blurPass = pass(BLUR_FRAG, { tColor: { value: null }, uDir: { value: new THREE.Vector2() } });
        this.targets = [];
        this.size = new THREE.Vector2();
        this.grade = {
            uExposure: { value: 0.85 }, uSaturation: { value: 0.85 }, uBloom: { value: 1 },
            uShadowTint: { value: new THREE.Vector3(1, 1, 1) }, uHighlightTint: { value: new THREE.Vector3(1, 1, 1) }
        };
    }

    setMood(m) {
        this.grade.uExposure.value = m.exposure;
        this.grade.uSaturation.value = m.saturation;
        this.grade.uBloom.value = m.bloom;
        this.grade.uShadowTint.value.set(...m.shadowTint);
        this.grade.uHighlightTint.value.set(...m.highlightTint);
    }

    configure(q) {
        this.dispose();
        this.q = q;
        if (!q.post || !this.supported) return;
        const defines = {};
        if (q.ao) defines.AO = 1;
        if (q.bloom) defines.BLOOM = 1;
        if (!q.msaa) defines.FXAA = 1;
        this.finalPass = pass(FINAL_FRAG, {
            ...this.shared,
            ...this.grade,
            tColor: { value: null }, tBloom: { value: null }, tBloom2: { value: null }, tAO: { value: null },
            uTexel: { value: new THREE.Vector2() }, uAoTexel: { value: new THREE.Vector2() },
            uTime: { value: 0 }
        }, defines);
    }

    get active() {
        return !!this.finalPass;
    }

    target(w, h, opts = {}) {
        const t = new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), {
            type: THREE.HalfFloatType, depthBuffer: false, ...opts
        });
        this.targets.push(t);
        return t;
    }

    resize(w, h) {
        for (const t of this.targets) t.dispose();
        this.targets = [];
        this.w = w;
        this.h = h;
        const depthTexture = new THREE.DepthTexture(w, h);
        depthTexture.type = THREE.UnsignedIntType;
        this.main = this.target(w, h, { depthBuffer: true, depthTexture, samples: this.q.msaa });
        this.shared.tDepth.value = depthTexture;
        if (this.q.ao) this.ao = this.target(w / 2, h / 2, { type: THREE.UnsignedByteType });
        if (this.q.bloom) {
            this.b1 = [this.target(w / 4, h / 4), this.target(w / 4, h / 4)];
            this.b2 = [this.target(w / 12, h / 12), this.target(w / 12, h / 12)];
        }
    }

    draw(material, target) {
        this.quad.material = material;
        this.renderer.setRenderTarget(target);
        this.renderer.render(this.scene, this.camera);
    }

    blur([a, b], spread = 1) {
        const u = this.blurPass.uniforms;
        u.tColor.value = a.texture;
        u.uDir.value.set(spread / a.width, 0);
        this.draw(this.blurPass, b);
        u.tColor.value = b.texture;
        u.uDir.value.set(0, spread / a.height);
        this.draw(this.blurPass, a);
    }

    render(scene, camera, time) {
        const r = this.renderer;
        r.getDrawingBufferSize(this.size);
        const scale = Math.min(1, this.q.pixelRatio / r.getPixelRatio());
        const w = Math.max(1, Math.round(this.size.x * scale));
        const h = Math.max(1, Math.round(this.size.y * scale));
        if (w !== this.w || h !== this.h || !this.main) this.resize(w, h);

        r.setRenderTarget(this.main);
        r.render(scene, camera);

        this.shared.uNearFar.value.set(camera.near, camera.far);
        const e = camera.projectionMatrix.elements;
        this.shared.uProj.value.set(1 / e[0], 1 / e[5]);
        const u = this.finalPass.uniforms;
        if (this.q.ao) {
            this.aoPass.uniforms.uTexel.value.set(1 / w, 1 / h);
            this.draw(this.aoPass, this.ao);
            u.tAO.value = this.ao.texture;
            u.uAoTexel.value.set(1 / this.ao.width, 1 / this.ao.height);
        }
        if (this.q.bloom) {
            const b = this.brightPass.uniforms;
            b.tColor.value = this.main.texture;
            b.uTexel.value.set(1 / w, 1 / h);
            this.draw(this.brightPass, this.b1[0]);
            this.blur(this.b1);
            this.blurPass.uniforms.tColor.value = this.b1[0].texture;
            this.blurPass.uniforms.uDir.value.set(1 / this.b1[0].width, 0);
            this.draw(this.blurPass, this.b2[0]);
            this.blur(this.b2, 1.5);
            this.blur(this.b2, 2.5);
            u.tBloom.value = this.b1[0].texture;
            u.tBloom2.value = this.b2[0].texture;
        }
        u.tColor.value = this.main.texture;
        u.uTexel.value.set(1 / w, 1 / h);
        u.uTime.value = time;
        this.draw(this.finalPass, null);
    }

    /**
     * Direkt rendering utan efterbehandling. Har skärmen högre pixelskala än
     * nivån tillåter ritas bilden mindre och skalas upp.
     */
    renderDirect(scene, camera) {
        const r = this.renderer;
        const scale = Math.min(1, this.q.pixelRatio / r.getPixelRatio());
        if (scale >= 1) {
            r.render(scene, camera);
            return;
        }
        r.getDrawingBufferSize(this.size);
        const w = Math.max(1, Math.round(this.size.x * scale));
        const h = Math.max(1, Math.round(this.size.y * scale));
        if (!this.scaled) {
            this.scaled = new THREE.WebGLRenderTarget(w, h, { colorSpace: r.outputColorSpace, stencilBuffer: false });
            // Samma flagga som Three.js XR-mål: tonmappning och färgrymd läggs
            // i målet, så bilden blir likadan som när den ritas direkt.
            this.scaled.isXRRenderTarget = true;
            this.scalePass = pass('varying vec2 vUv; uniform sampler2D tColor; void main() { gl_FragColor = vec4(texture2D(tColor, vUv).rgb, 1.0); }',
                { tColor: { value: this.scaled.texture } });
        } else if (this.scaled.width !== w || this.scaled.height !== h) {
            this.scaled.setSize(w, h);
        }
        r.setRenderTarget(this.scaled);
        r.render(scene, camera);
        this.draw(this.scalePass, null);
    }

    dispose() {
        if (this.scaled) {
            this.scaled.dispose();
            this.scalePass.dispose();
            this.scaled = null;
        }
        for (const t of this.targets) t.dispose();
        this.targets = [];
        this.main = null;
        this.finalPass?.dispose();
        this.finalPass = null;
    }
}
