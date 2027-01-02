/**
 * PBR-material för staden. Fasta ytor delar ett gemensamt material (se surfaces.js)
 * där texturerna från img/city ligger i en texturarray. Licenser i img/city/LICENSES.md.
 */

import * as THREE from 'three';
import { CITY_PARS, FOG_FRAGMENT, WORLD_VERTEX, sharedUniforms } from './atmosphere.js';
import { PALETTE, makeRng } from './core.js';
import { KIND, LAYERS } from './surfaces.js';

const TEXTURE_ROOT = new URL('../../../img/city/', import.meta.url);

/**
 * Kopplar in stadens dimma och valfria tillägg i ett standardmaterial.
 */
export function patchMaterial(material, key, { pars = '', vertexPars = '', vertex = '', begin = '', color = '', rough = '', normal = '', emissive = '', light = '', uniforms = {} } = {}) {
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, sharedUniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vCityWorld;\n${vertexPars}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${begin}`)
            .replace('#include <project_vertex>', `#include <project_vertex>\n${WORLD_VERTEX}\n${vertex}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${CITY_PARS}\n${pars}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
                #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
                    vec3 vColorTint = vColor.rgb;
                #else
                    vec3 vColorTint = vec3(1.0);
                #endif
                ${color}`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emissive}`)
            .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${light}`)
            .replace('#include <fog_fragment>', FOG_FRAGMENT);
    };
    material.customProgramCacheKey = () => `city-${key}`;
    material.userData.cityPatched = true;
    return material;
}

const CITY_VARYINGS = /* glsl */ `
varying vec2 vCityUv;
varying vec4 vSurf;
varying vec4 vGrid;
varying vec4 vGrid2;
varying vec3 vCityN;
varying vec3 vCityT;
`;

const CITY_VERTEX_PARS = /* glsl */ `
${CITY_VARYINGS}
attribute vec4 aSurf;
attribute vec4 aGrid;
attribute vec4 aGrid2;
`;

const CITY_VERTEX = /* glsl */ `
vCityUv = uv;
vSurf = aSurf; vGrid = aGrid; vGrid2 = aGrid2;
// Tangenten räknas i objektets rum så att den följer med även om scenen speglas.
vec3 cityT = cross(vec3(0.0, 1.0, 0.0), objectNormal);
cityT = dot(cityT, cityT) < 0.04 ? vec3(1.0, 0.0, 0.0) : normalize(cityT);
vCityN = normalize(mat3(modelMatrix) * objectNormal);
vCityT = normalize(mat3(modelMatrix) * cityT);
`;

const KIND_DEFINES = Object.entries(KIND).map(([k, v]) => `#define K_${k} ${v}`).join('\n');

const CITY_FRAG_PARS = /* glsl */ `
${CITY_VARYINGS}
${KIND_DEFINES}
precision highp sampler2DArray;
uniform sampler2DArray uColorArr;
uniform sampler2DArray uDataArr;
uniform sampler2D uAtlas;
uniform sampler2D uShadowMask;
uniform vec4 uShadowRect;
uniform vec4 uLayer[${LAYERS.length}];
uniform vec4 uLayer2[${LAYERS.length}];
uniform float uRain;

const vec3 WINDOW_LIGHT = vec3(1.0, 0.66, 0.34);

vec3 layerColor(int l, vec2 uv, vec2 dx, vec2 dy) {
    vec3 st = vec3(uv * uLayer[l].w * vec2(1.0, -1.0), float(l));
    #ifdef SURFACE_MAPS
    vec3 c = textureGrad(uColorArr, st, dx * uLayer[l].w, dy * uLayer[l].w).rgb;
    #else
    float lod = log2(max(min(length(dx), length(dy)) * 1.5, max(length(dx), length(dy)) * 0.5) * uLayer[l].w * 512.0);
    vec3 c = textureLod(uColorArr, st, max(lod, 0.0)).rgb;
    #endif
    return mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))), uLayer2[l].y) * uLayer[l].rgb;
}
// xy = normal, z = råhet, w = skuggning.
vec4 layerData(int l, vec2 uv, vec2 dx, vec2 dy) {
    #ifdef SURFACE_MAPS
        vec4 d = textureGrad(uDataArr, vec3(uv * uLayer[l].w * vec2(1.0, -1.0), float(l)), dx * uLayer[l].w, dy * uLayer[l].w);
        d.z *= uLayer2[l].x;
        return d;
    #else
        return vec4(0.5, 0.5, 0.85 * uLayer2[l].x, 1.0);
    #endif
}

float boxMask(vec2 p, vec2 lo, vec2 hi, float aa) {
    vec2 d = min(p - lo, hi - p);
    return clamp(min(d.x, d.y) / aa + 0.5, 0.0, 1.0);
}
float lineMask(float d, float w, float aa) {
    return clamp((w - abs(d)) / aa + 0.5, 0.0, 1.0);
}

// Andel karm och spröjs i en fönsterruta. p och size i meter.
float frameMask(vec2 p, vec2 size, float bars, float aa) {
    vec2 e = min(p, size - p);
    float t = bars > 3.5 ? 0.08 : 0.06;
    float m = 1.0 - clamp((min(e.x, e.y) - t) / aa + 0.5, 0.0, 1.0);
    if (bars > 3.5) {
        float n = max(1.0, floor(size.x / 1.5 + 0.5));
        float cell = size.x / n;
        m = max(m, lineMask((fract(p.x / cell + 0.5) - 0.5) * cell, 0.04, aa));
        m = max(m, lineMask(p.y - size.y + 0.5, 0.04, aa));
    } else if (bars > 0.5) {
        m = max(m, lineMask(p.x - size.x * 0.5, 0.035, aa));
        if (bars > 1.5) m = max(m, lineMask(p.y - size.y * 0.7, 0.03, aa));
        if (bars > 2.5) m = max(m, lineMask(p.y - size.y * 0.35, 0.025, aa));
    }
    return m;
}

// Rum bakom glaset (interior mapping). w 0..1 över rutan, rd i fönstrets rum.
vec3 roomColor(vec2 w, vec3 rd, float seed, float kind, float lit) {
#ifndef SURFACE_MAPS
    // Låg kvalitet: enkel antydan av rum utan strålgång.
    float hs = hash12(vec2(seed * 91.7, 3.1));
    vec2 o = w + rd.xy / max(rd.z, 0.3) * 0.25;
    float body = mix(0.25, 0.6, smoothstep(0.2, 0.45, o.y + hs * 0.2)) * (0.7 + 0.3 * step(abs(o.x - 0.5), 0.45));
    if (kind < 0.5 && hs > 0.4 && min(w.x, 1.0 - w.x) < 0.2) body = 0.8;
    vec3 lc = mix(WINDOW_LIGHT, vec3(1.0, 0.86, 0.68), step(1.5, kind));
    return body * (0.1 * uDaylight + 0.01 + lc * lit * (kind > 0.5 ? 0.5 : 0.7)) * mix(0.55, 1.0, smoothstep(1.0, 0.8, w.y));
#else
    rd.z = max(rd.z, 0.05);
    rd.xy += vec2(1e-3);
    vec2 ext = kind > 0.5 ? vec2(0.62, 0.62) : vec2(1.0, 0.85);
    vec3 ro = vec3(w - 0.5, 0.0);
    float depth = kind > 0.5 && kind < 1.5 ? 1.1 : 1.6;
    vec3 inv = 1.0 / rd;
    vec3 tt = (sign(rd) * vec3(ext, depth) - ro) * inv;
    tt.z = depth * inv.z;
    float t = min(min(abs(tt.x), abs(tt.y)), tt.z);
    vec3 hit = ro + rd * t;
    float h1 = hash12(vec2(seed * 91.7, 3.1));
    float h2 = hash12(vec2(seed * 47.3, 8.7));
    bool shop = kind > 0.5 && kind < 1.5;
    vec3 c = shop ? mix(vec3(0.6, 0.45, 0.3), vec3(0.5, 0.5, 0.48), h1) : mix(vec3(0.55, 0.5, 0.44), vec3(0.42, 0.46, 0.5), h1);
    if (t == abs(tt.y)) {
        c = rd.y > 0.0 ? vec3(0.7) : vec3(0.25, 0.18, 0.13);
        if (rd.y > 0.0 && kind > 0.5) {
            vec2 g = fract(hit.xz * vec2(3.0, 2.0));
            c += vec3(2.0) * step(0.3, g.x) * step(g.x, 0.7) * step(0.3, g.y) * step(g.y, 0.6) * lit;
        }
    } else if (t == tt.z) {
        vec2 q = hit.xy / ext;
        float furn = step(q.y, -0.25 + 0.3 * h2) * step(abs(q.x - (h1 - 0.5)), 0.45);
        c = mix(c, vec3(0.18, 0.14, 0.12) + 0.2 * h2, furn);
        if (shop) {
            vec2 gq = q * vec2(14.0, 5.0);
            vec2 g = floor(gq);
            vec2 gf = fract(gq);
            float item = hash12(g + seed * 13.0);
            vec3 goods = mix(vec3(0.35, 0.25, 0.18), vec3(item, hash12(g + 1.7), hash12(g + 4.1)), 0.22) * (0.4 + item);
            float shape = step(gf.y, 0.35 + 0.5 * hash12(g + 9.1)) * step(0.15, gf.x);
            vec3 shelf = mix(vec3(0.08, 0.07, 0.06), goods, shape);
            shelf = mix(shelf, vec3(0.3, 0.22, 0.15), step(gf.y, 0.1));
            c = mix(c * 0.6, shelf * 0.8, step(q.y, 0.55) * step(abs(q.x), 0.85) * step(0.3, h2));
        }
    } else {
        c *= 0.7;
        if (shop) {
            vec2 gq = vec2(hit.z * 6.0, hit.y / ext.y * 4.0);
            float item = hash12(floor(gq) + seed * 7.0);
            float goods = step(hit.y, 0.1) * step(0.3, fract(gq.y)) * step(0.2, fract(gq.x)) * step(0.4, item) * step(0.4, h2);
            c = mix(c * 0.45, vec3(0.22, 0.18, 0.14) * (0.5 + item), goods);
        }
    }
    c *= mix(1.0, 0.55, hit.z / depth);
    vec3 lamp = mix(WINDOW_LIGHT, vec3(1.0, 0.86, 0.68), step(1.5, kind)) * (0.75 + 0.5 * h2);
    float day = 0.09 * uDaylight + 0.01;
    vec3 col = c * (day + lamp * lit * (kind > 0.5 ? 0.75 : 1.0));
    if (kind < 0.5) {
        float side = min(w.x, 1.0 - w.x);
        float curtain = step(side, 0.08 + 0.22 * h2) * step(0.3, h1);
        float blind = step(1.0 - h1 * 0.7, w.y) * step(h1, 0.3);
        vec3 cloth = mix(vec3(0.75, 0.7, 0.62), vec3(0.5, 0.42, 0.38), step(0.8, h2)) * (0.88 + 0.12 * sin(w.x * 50.0));
        col = mix(col, cloth * (0.25 * uDaylight + lamp * lit * 0.55), max(curtain, blind));
    } else if (kind > 1.5) {
        float blind = step(1.0 - h2 * 0.8, w.y) * step(0.5, h1);
        col = mix(col, vec3(0.5, 0.52, 0.55) * (0.2 * uDaylight + lit * 0.3) * (0.85 + 0.15 * step(0.5, fract(w.y * 20.0))), blind);
    }
    return col * mix(0.55, 1.0, smoothstep(1.0, 0.8, w.y));
#endif
}

float leafMask(vec2 p, float density, out float tone) {
    vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * p * 6.5;
    vec2 id = floor(q);
    float h = hash12(id);
    tone = hash12(id + 7.3);
    vec2 f = fract(q) - 0.5 + (vec2(tone, fract(tone * 13.0)) - 0.5) * 0.4;
    float a = tone * 6.28;
    f = mat2(cos(a), sin(a), -sin(a), cos(a)) * f;
    return step(1.0 - density, h) * step(length(f * vec2(1.0, 1.6)), 0.22 + 0.14 * fract(tone * 7.7));
}
vec3 leafColor(float tone) {
    return mix(vec3(0.5, 0.26, 0.04), vec3(0.22, 0.1, 0.03), tone) * (0.7 + 0.6 * fract(tone * 5.1));
}
`;

const CITY_COLOR = /* glsl */ `
vec4 S = vSurf; vec4 G = vGrid; vec4 G2 = vGrid2;
vec3 tint = vColorTint;
int kind = int(S.x + 0.5);
int lay = int(S.y + 0.5);
vec2 uv = vCityUv;
vec2 duvX = dFdx(uv), duvY = dFdy(uv);
float aa = max(max(length(duvX), length(duvY)), 1e-4);
vec3 N = normalize(vCityN);
vec3 T = normalize(vCityT - N * dot(vCityT, N));
vec3 B = normalize(cross(N, T));
if (abs(N.y) < 0.98 && B.y < 0.0) B = -B;
vec3 V = vCityWorld - cameraPosition;
float dist = length(V);
V /= max(dist, 1e-3);
vec3 rd = vec3(dot(V, T), dot(V, B), -dot(V, N));

vec3 albedo = tint;
float cRough = 0.8, cMetal = 0.0, cAo = 1.0, cGlass = 0.0;
vec3 cEmit = vec3(0.0);
vec3 cN = vec3(0.0, 0.0, 1.0);
vec2 wp = vec2(vCityWorld.x + vCityWorld.z, vCityWorld.y);

bool textured = kind <= K_GRASS || kind == K_FACADE || kind == K_ROOF;
if (textured) {
    vec3 tc = layerColor(lay, uv, duvX, duvY);
    vec4 td = layerData(lay, uv, duvX, duvY);
    albedo = tc * tint;
    cRough = td.z;
    cAo = td.w;
    cN.xy = (td.xy * 2.0 - 1.0) * 0.9;
}

if (kind == K_WALL || kind == K_FACADE) {
    float wear = kind == K_FACADE ? G2.w : 1.0;
    #ifdef SURFACE_MAPS
    float grime = vnoise(wp * vec2(0.35, 0.12)) * 0.6 + vnoise(wp * 1.7) * 0.4;
    float streak = vnoise(vec2(wp.x * 2.5, wp.y * 0.25));
    #else
    float grime = vnoise(wp * vec2(0.35, 0.12));
    float streak = 0.5;
    #endif
    albedo *= mix(1.0, mix(0.8, 1.06, grime) * mix(0.92, 1.03, streak), wear);
    // Stänk och skugga närmast marken.
    albedo *= mix(0.6, 1.0, smoothstep(0.0, 1.2 + grime, vCityWorld.y));
    albedo *= 1.0 - uRain * 0.15;
} else if (kind == K_GROUND || kind == K_ASPHALT) {
    #ifdef SURFACE_MAPS
    float m = vnoise(vCityWorld.xz * 0.15) * 0.65 + vnoise(vCityWorld.xz * 0.8) * 0.35;
    float pn = vnoise(vCityWorld.xz * 0.11 + 7.0) * 0.65 + vnoise(vCityWorld.xz * 0.55) * 0.35;
    #else
    float m = 0.5;
    float pn = vnoise(vCityWorld.xz * 0.13 + 7.0) * 0.7 + 0.15;
    #endif
    float wetK = kind == K_ASPHALT ? 1.0 : S.z;
    float edge = 99.0;
    if (kind == K_ASPHALT) {
        #ifdef SURFACE_MAPS
        vec3 macro = layerColor(lay, uv * 0.21 + 2.5, duvX * 0.21, duvY * 0.21) * tint;
        albedo = mix(albedo, macro, 0.4) * mix(0.75, 1.15, m);
        #endif
        // G = (läge tvärs, läge längs, halv bredd, 1 när gatan är känd).
        vec2 rp = G.w > 0.5 ? G.xy : vCityWorld.xz;
        if (G.w > 0.5) {
            edge = G.z - abs(G.x);
            float lane = abs(abs(G.x) - G.z * 0.5);
            float track = smoothstep(0.45, 0.1, abs(lane - 0.85));
            albedo *= 1.0 - 0.12 * track;
            pn += track * 0.05 + smoothstep(1.2, 0.0, edge) * 0.12;
            albedo *= mix(0.7, 1.0, smoothstep(0.0, 0.8, edge));
        }
        // Lagningar.
        vec2 cs = vec2(2.2, 5.0);
        vec2 cell = floor(rp / cs);
        vec2 f = fract(rp / cs);
        float ph = hash12(cell + 3.0);
        float inPatch = step(0.88, ph) * boxMask(f, vec2(0.1, 0.1 + 0.3 * fract(ph * 31.0)), vec2(0.85, 0.9), 0.004);
        albedo *= 1.0 - 0.35 * inPatch;
        cRough -= 0.1 * inPatch;
    } else {
        albedo *= mix(0.8, 1.08, m);
    }
    float damp = uWet * wetK;
    float th = 0.92 - uWet * 0.45;
    float puddle = smoothstep(th, th + 0.12, pn) * step(0.2, uWet) * wetK;
    albedo *= mix(1.0, 0.5, damp) * (1.0 - 0.35 * puddle);
    cRough = mix(cRough, 0.36, damp * 0.9);
    cRough = mix(cRough, 0.1, puddle);
    cN.xy *= mix(1.0, 0.08, puddle);
    #ifdef SURFACE_MAPS
    if (uRain > 0.05 && dist < 40.0) {
        vec2 rq = vCityWorld.xz * 2.5;
        vec2 rid = floor(rq);
        float rh = hash12(rid);
        float ph2 = fract(uTime * 1.3 + rh);
        vec2 rf = fract(rq) - 0.5 + (vec2(rh, fract(rh * 9.0)) - 0.5) * 0.4;
        float rl = length(rf);
        float ring = sin((rl - ph2 * 0.4) * 60.0) * smoothstep(0.08, 0.0, abs(rl - ph2 * 0.4)) * (1.0 - ph2);
        cN.xy += rf / max(rl, 1e-3) * ring * 0.35 * uRain * puddle;
    }
    #endif
    if (kind == K_ASPHALT && edge < 2.5 && G.w > 1.5) {
        float clump = smoothstep(0.35, 0.75, vnoise(vCityWorld.xz * 0.25));
        float dens = smoothstep(1.3, 0.0, edge) * (0.2 + 0.8 * clump) + 0.015 * clump;
        float tone;
        float lm = leafMask(vCityWorld.xz, dens, tone);
        float far = smoothstep(25.0, 60.0, dist);
        lm = mix(lm, dens * 0.2, far);
        albedo = mix(albedo, leafColor(mix(tone, 0.5, far)) * mix(1.0, 0.7, damp), lm);
        cRough = mix(cRough, 0.7, lm);
    }
} else if (kind == K_GRASS) {
    #ifdef SURFACE_MAPS
    vec3 macro = layerColor(lay, uv * 0.137 + 1.3, duvX * 0.137, duvY * 0.137) * tint;
    albedo = mix(albedo, macro, 0.45);
    #endif
    float m = vnoise(vCityWorld.xz * 0.08) * 0.6 + vnoise(vCityWorld.xz * 0.4) * 0.4;
    albedo *= mix(vec3(0.72, 0.8, 0.7), vec3(1.3, 1.1, 0.8), m) * (1.0 - 0.2 * uWet);
    cRough = 0.95;
} else if (kind == K_ROOF) {
    cMetal = S.z;
    cRough = mix(cRough, 0.3, uWet * 0.6);
    albedo *= mix(0.85, 1.08, vnoise(vCityWorld.xz * 0.4 + vCityWorld.y));
} else if (kind == K_PAINT) {
    cRough = S.z;
    cMetal = S.w;
} else if (kind == K_GLOW) {
    cEmit = tint * S.z;
    albedo = tint * 0.2;
    cRough = 0.4;
} else if (kind == K_LAMP) {
    cEmit = tint * S.z * uLamps;
    albedo = mix(vec3(0.5), tint, 0.5);
    cRough = 0.4;
} else if (kind == K_SIGN) {
    albedo = textureGrad(uAtlas, uv, duvX, duvY).rgb * tint;
    cEmit = albedo * (0.08 + 0.5 * uLamps) * S.z;
    cRough = 0.5;
} else if (kind == K_MARKING) {
    float wear = vnoise(vCityWorld.xz * 3.0) * 0.6 + vnoise(vCityWorld.xz * 17.0) * 0.4;
    if (wear < 0.28 && dist < 50.0) discard;
    albedo = tint * mix(0.45, 0.75, wear) * (1.0 - 0.35 * uWet);
    cRough = mix(0.65, 0.35, uWet);
} else if (kind == K_RAILING) {
    bool fence = S.z > 0.5;
    // På håll glesas spjälorna ut i stället för att flimra.
    float pitch = (fence ? 0.2 : 0.13) * exp2(max(0.0, floor(log2(aa / 0.035))));
    float cover = fence ? 0.1 : 0.25;
    bool rail = uv.y > 0.95 || (uv.y > 0.04 && uv.y < 0.08);
    if (fence) rail = rail || fract(uv.y * 5.0) < 0.05 || fract(uv.x / 3.5) < 0.012;
    else rail = rail || uv.y > 0.93;
    if (!rail && fract(uv.x / pitch) > max(cover, aa / pitch)) discard;
    cRough = 0.5;
    cMetal = 0.4;
} else if (kind == K_DECAL) {
    vec2 q = uv * 2.0 - 1.0;
    if (S.z < 0.5) {
        float r = length(q);
        if (r > 1.0) discard;
        vec2 g = abs(fract(q * 6.0) - 0.5);
        albedo = vec3(0.035) + 0.03 * step(max(g.x, g.y), 0.3) * step(r, 0.8) + 0.02 * step(0.86, r);
    } else {
        vec2 g = fract(q * vec2(5.0, 1.0));
        float hole = step(0.4, g.x) * step(max(abs(q.x), abs(q.y)), 0.82);
        albedo = mix(vec3(0.05), vec3(0.005), hole);
    }
    cRough = 0.5;
    cMetal = 0.4;
} else if (kind == K_LEAVES) {
    vec2 q = uv * 2.0 - 1.0;
    float dens = (1.0 - smoothstep(0.1, 1.0, length(q))) * 0.35;
    float tone;
    if (leafMask(vCityWorld.xz + 3.1, dens, tone) < 0.5) discard;
    albedo = leafColor(tone) * (1.0 - 0.3 * uWet);
    cRough = 0.7;
} else if (kind == K_FAR) {
    vec2 q = wp / vec2(3.0, 3.4);
    vec2 f = fract(q);
    float win = step(0.3, f.x) * step(f.x, 0.75) * step(0.35, f.y) * step(f.y, 0.8) * step(abs(N.y), 0.5);
    albedo *= mix(1.0, 0.55, win);
    cEmit = WINDOW_LIGHT * win * step(hash12(floor(q)), uWindows * 0.6) * 0.8;
    cRough = 0.9;
} else if (kind == K_GLASS) {
    float lit = G.z < 0.0 ? 1.0 : step(G.z, uWindows);
    float fm = G.w < 0.0 ? 0.0 : frameMask(uv * G.xy, G.xy, G.w, aa * max(G.x, G.y));
    cEmit = roomColor(uv, rd, S.z, S.w, lit) * (1.0 - fm);
    albedo = mix(vec3(0.02, 0.022, 0.025), tint, fm);
    cRough = mix(0.06, 0.5, fm);
    cGlass = 1.0 - fm;
}

if (kind == K_FACADE) {
    float code = floor(G2.z + 0.5);
    float dark = step(19.5, code); code -= dark * 20.0;
    float office = step(9.5, code); code -= office * 10.0;
    vec2 cellSize = G.xy;
    vec2 wsize = G.zw;
    vec2 cell = floor(uv / cellSize);
    vec2 p = uv - cell * cellSize;
    float valid = step(0.0, cell.x) * step(cell.x, S.w - 0.5) * step(0.0, cell.y);
    vec2 lo = vec2((cellSize.x - wsize.x) * 0.5, G2.x);
    vec2 hi = lo + wsize;
    float fa = max(aa, 0.004);
    vec3 frameCol = dark > 0.5 ? vec3(0.05, 0.05, 0.05) : vec3(0.62, 0.6, 0.55);
    vec3 trimCol = vec3(0.62, 0.58, 0.5);
    bool curtain = code > 2.5 && code < 3.5;

    if (curtain) {
        albedo = tint * 0.8;
        cMetal = 0.4; cRough = 0.4;
        cN.xy = vec2(0.0);
    } else if (code > 1.5 && code < 2.5) {
        // Bröstningsband och elementfogar.
        float band = 1.0 - clamp((p.y - lo.y) / fa + 0.5, 0.0, 1.0);
        albedo *= mix(1.0, 0.82, band);
        albedo *= 1.0 - 0.35 * max(lineMask(p.y, 0.015, fa), lineMask(p.x, 0.012, fa) * valid) * (1.0 - smoothstep(0.02, 0.1, aa));
    }
    // Ränder under fönsterblecken.
    float below = lo.y - p.y;
    float inX = boxMask(vec2(p.x, 0.0), vec2(lo.x, -1.0), vec2(hi.x, 1.0), 0.1);
    #ifdef SURFACE_MAPS
    float drip = vnoise(vec2(uv.x * 9.0, uv.y * 0.8 + G2.y));
    #else
    float drip = hash12(vec2(floor(uv.x * 8.0), cell.y));
    #endif
    albedo *= 1.0 - 0.28 * G2.w * valid * inX * step(0.0, below) * smoothstep(0.35, 0.8, drip) * (1.0 - below / max(lo.y, 0.1) * 0.6);

    if (code < 0.5) {
        float surround = boxMask(p, lo - vec2(0.14, 0.0), hi + vec2(0.14, 0.16), fa) * valid;
        float cap = boxMask(p, vec2(lo.x - 0.22, hi.y + 0.16), vec2(hi.x + 0.22, hi.y + 0.3), fa) * valid;
        albedo = mix(albedo, trimCol * (0.75 + 0.3 * dot(albedo, vec3(0.4))), max(surround, cap) * 0.8);
        albedo *= 1.0 - 0.3 * cap * (1.0 - smoothstep(0.0, 0.06, p.y - hi.y - 0.16));
    } else if (code < 1.5) {
        float surround = boxMask(p, lo - 0.1, hi + 0.1, fa) * valid;
        albedo = mix(albedo, trimCol * 0.9, surround * 0.75);
    } else if (code > 3.5) {
        float lintel = boxMask(p, vec2(lo.x - 0.1, hi.y), vec2(hi.x + 0.1, hi.y + 0.24), fa) * valid;
        albedo = mix(albedo, trimCol * 0.75, lintel);
    }
    if (!curtain) {
        float sill = boxMask(p, vec2(lo.x - 0.08, lo.y - 0.08), vec2(hi.x + 0.08, lo.y), fa) * valid;
        albedo = mix(albedo, vec3(0.3), sill);
    }

    float open = boxMask(p, lo, hi, fa) * valid;
    if (open > 0.0) {
        float h = hash12(cell + G2.y * 1.37);
        float hRow = hash12(vec2(cell.y, G2.y + 4.0));
        float share = clamp(uWindows + S.z, 0.0, 1.0);
        float lit = office > 0.5 ? step(mix(h, hRow, 0.6), share) : step(h, share);
        float rkind = office > 0.5 ? 2.0 : 0.0;
        // Nischen: glaset ligger en bit in och förskjuts med blickriktningen.
        float depth = curtain ? 0.06 : 0.2;
        vec2 shift = rd.xy / max(rd.z, 0.15) * depth;
        vec2 gp = p + shift - lo;
        float inner = boxMask(gp, vec2(0.0), wsize, fa);
        float bars = curtain ? -1.0 : (code < 0.5 || code > 3.5) ? 2.0 : code < 1.5 ? 3.0 : 1.0;
        float fm = bars < 0.0 ? 0.0 : frameMask(gp, wsize, bars, fa);
        float farK = smoothstep(0.06, 0.2, aa);
        vec3 room;
        if (farK < 1.0) room = roomColor(clamp(gp / wsize, 0.0, 1.0), rd, h, rkind, lit);
        else room = vec3(0.0);
        room = mix(room, vec3(0.04) * uDaylight + WINDOW_LIGHT * lit * 0.3, farK);
        fm *= 1.0 - farK * 0.6;
        vec3 reveal = curtain ? tint * 0.6 : albedo * (gp.y > wsize.y ? 0.45 : gp.y < 0.0 ? 0.95 : 0.7);
        float gl = inner * (1.0 - fm);
        vec3 inside = mix(reveal, mix(vec3(0.02, 0.022, 0.025), frameCol, fm), inner);
        albedo = mix(albedo, inside, open);
        cEmit = room * gl * open;
        cRough = mix(cRough, mix(0.5, 0.06, gl), open * inner);
        cMetal *= 1.0 - open;
        cAo = mix(cAo, mix(0.6, 1.0, inner), open);
        cN.xy *= 1.0 - open;
        cGlass = gl * open;
    }
}
diffuseColor.rgb = albedo;
`;

const CITY_ROUGH = /* glsl */ `
roughnessFactor = clamp(cRough, 0.05, 1.0);
`;
const CITY_NORMAL = /* glsl */ `
if (dot(cN.xy, cN.xy) > 1e-5) {
    vec3 wn = normalize(T * cN.x + B * cN.y + N * sqrt(max(1.0 - dot(cN.xy, cN.xy), 0.1)));
    normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}
`;
const CITY_LIGHT = /* glsl */ `
{
    reflectedLight.indirectDiffuse *= cAo;
    // Glaset speglar mer än vanlig F0 för att läsas som fönster i gatuvyn.
    reflectedLight.indirectSpecular *= mix(1.0, 2.2, cGlass);
    reflectedLight.directDiffuse *= 1.0 - cGlass;
    if (uShadowRect.w > 0.0 && N.y > 0.7 && vCityWorld.y < 1.5) {
        vec2 suv = (vCityWorld.xz - uShadowRect.xy) * uShadowRect.z;
        float sh = texture2D(uShadowMask, suv).r * uShadowRect.w;
        reflectedLight.directDiffuse *= 1.0 - sh;
        reflectedLight.directSpecular *= 1.0 - sh;
    }
}
`;

function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

function canvasTex(c, srgb = true) {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

function loadImage(url) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
    });
}

function pixels(ctx, img, size) {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
}

function arrayTexture(size, depth, srgb, fill) {
    const data = new Uint8Array(size * size * 4 * depth);
    for (let l = 0; l < depth; l++) {
        const c = fill(l);
        const layer = new Uint8Array(size * size * 4);
        for (let i = 0; i < layer.length; i += 4) layer.set(c, i);
        data.set(layer, l * layer.length);
    }
    const t = new THREE.DataArrayTexture(data, size, size, depth);
    t.format = THREE.RGBAFormat;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
}

/** Stående lockpanel, 2 m per upprepning. */
function woodLayer(size) {
    const color = new Uint8Array(size * size * 4), data = new Uint8Array(size * size * 4);
    const rng = makeRng(8);
    const boards = 12;
    const tones = Array.from({ length: boards }, () => 0.9 + rng() * 0.1);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = (x / size) * boards, b = Math.floor(u), f = u - b;
            const batten = f < 0.25;
            const edge = f < 0.04 ? -0.6 : f > 0.21 && f < 0.25 ? 0.6 : 0;
            const grain = 0.96 + 0.04 * Math.sin(x * 1.7 + Math.sin(y * 0.05 + b) * 2);
            const v = 235 * tones[b] * grain * (f >= 0.25 && f < 0.3 ? 0.7 : 1);
            const i = (y * size + x) * 4;
            color.set([v, v, v, 255], i);
            data.set([128 + edge * 120, 128, 230, batten ? 255 : 225], i);
        }
    }
    return { color, data };
}

// ---- Skyltatlas ----
export const SHOP_NAMES = ['BAGERI', 'CAFÉ', 'APOTEK', 'BOKHANDEL', 'BLOMMOR', 'KIOSK', 'FRISÖR', 'KROG', 'LIVS', 'OPTIK', 'HOTELL', 'SKOR', 'PIZZA', 'ANTIK', 'CYKEL', 'SKRÄDDERI'];
const SHOP_COLORS = [['#26382e', '#e6dcc0'], ['#d9d2c2', '#4a2c22'], ['#dcdcd6', '#2c6a48'], ['#28344a', '#e4e4e0'], ['#d6c8b8', '#6a3444'], ['#7a3a30', '#ece6da'], ['#232325', '#d8c090'], ['#3b2622', '#e0cfa8']];

export const ROAD_SIGNS = { crossing: 0, parking: 1, noParking: 2, speed30: 3, speed50: 4, noEntry: 5 };

function drawRoadSign(g, i) {
    const disc = (r, c) => { g.fillStyle = c; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.fill(); };
    const blue = '#1f4f9a', yellow = '#e8b923', red = '#b3261e';
    g.fillStyle = blue;
    g.fillRect(0, 0, 256, 256);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (i === 0) {
        g.fillStyle = yellow;
        g.beginPath(); g.moveTo(128, 22); g.lineTo(236, 222); g.lineTo(20, 222); g.fill();
        g.fillStyle = g.strokeStyle = '#111';
        g.beginPath(); g.arc(132, 100, 13, 0, Math.PI * 2); g.fill();
        g.lineWidth = 15; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(130, 122); g.lineTo(124, 160); g.lineTo(104, 196);
        g.moveTo(124, 160); g.lineTo(150, 196);
        g.moveTo(104, 150); g.lineTo(128, 126); g.lineTo(154, 148); g.stroke();
        for (let k = 0; k < 5; k++) g.fillRect(66 + k * 27, 204, 16, 9);
    } else if (i === 1) {
        g.fillStyle = '#f0f0f0'; g.font = 'bold 190px Helvetica, Arial, sans-serif'; g.fillText('P', 128, 138);
    } else {
        g.fillStyle = red; g.fillRect(0, 0, 256, 256);
        if (i === 5) { g.fillStyle = yellow; g.fillRect(40, 106, 176, 44); return; }
        disc(100, i === 2 ? blue : yellow);
        if (i === 2) {
            g.strokeStyle = red; g.lineWidth = 30;
            g.beginPath(); g.moveTo(50, 50); g.lineTo(206, 206); g.stroke();
        } else {
            g.fillStyle = '#111'; g.font = 'bold 120px Helvetica, Arial, sans-serif'; g.fillText(i === 3 ? '30' : '50', 128, 136);
        }
    }
}

/**
 * Atlas 1024 × 1536: 16 butiksskyltar (512 × 128), 8 vägmärken (256 × 256)
 * och en byggskylt (512 × 256). mirrored speglar texten för en spegelvänd bild.
 */
function signAtlas(mirrored) {
    const c = canvas(1024, 1536);
    const g = c.getContext('2d');
    const cell = (x, y, w, fn) => {
        g.save();
        g.translate(mirrored ? x + w : x, y);
        if (mirrored) g.scale(-1, 1);
        fn();
        g.restore();
    };
    SHOP_NAMES.forEach((name, i) => cell((i % 2) * 512, Math.floor(i / 2) * 128, 512, () => {
        const [bg, fg] = SHOP_COLORS[i % SHOP_COLORS.length];
        g.fillStyle = bg;
        g.fillRect(0, 0, 512, 128);
        g.fillStyle = fg;
        g.font = `${i % 3 === 0 ? 'italic ' : ''}bold 72px ${i % 2 ? 'Georgia, serif' : 'Helvetica, Arial, sans-serif'}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(name, 256, 68, 450);
    }));
    for (let i = 0; i < 6; i++) cell((i % 4) * 256, 1024 + Math.floor(i / 4) * 256, 256, () => drawRoadSign(g, i));
    cell(512, 1280, 512, () => {
        g.fillStyle = PALETTE.siteSign;
        g.fillRect(0, 0, 512, 256);
        g.fillStyle = '#1c1a16';
        g.fillRect(16, 16, 480, 8);
        g.fillRect(16, 232, 480, 8);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = 'bold 84px Helvetica, Arial, sans-serif';
        g.fillText('STRUCTON', 256, 108, 460);
        g.font = 'bold 34px Helvetica, Arial, sans-serif';
        g.fillText('HÄR BYGGER VI', 256, 180, 440);
    });
    return canvasTex(c);
}

function atlasUv(x, y, w, h) {
    const e = 2;
    const u0 = (x + e) / 1024, u1 = (x + w - e) / 1024, v1 = 1 - (y + e) / 1536, v0 = 1 - (y + h - e) / 1536;
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
}
export const signUv = (i) => { const k = i % SHOP_NAMES.length; return atlasUv((k % 2) * 512, Math.floor(k / 2) * 128, 512, 128); };
export const roadSignUv = (name) => { const k = ROAD_SIGNS[name] ?? 1; return atlasUv((k % 4) * 256, 1024 + Math.floor(k / 4) * 256, 256, 256); };
export const siteSignUv = () => atlasUv(512, 1280, 512, 256);

// ---- Löv ----
/** Gemensam atlas: vänster halva löv (neutral grå som färgas per träd), höger barr. */
function foliageAtlas() {
    const c = canvas(512, 256);
    const g = c.getContext('2d');
    const rng = makeRng(5);
    g.strokeStyle = '#6a5a48';
    g.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
        g.beginPath();
        g.moveTo(128, 128);
        const a = rng() * Math.PI * 2;
        g.lineTo(128 + Math.cos(a) * 95, 128 + Math.sin(a) * 95);
        g.stroke();
    }
    for (let i = 0; i < 1100; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 112 * (0.8 + 0.2 * Math.sin(a * 5));
        const l = 55 + rng() * 40 - r * 0.1;
        g.fillStyle = `hsl(${30 + rng() * 30}, ${10 + rng() * 20}%, ${l}%)`;
        g.beginPath();
        g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 8, 5, rng() * Math.PI, 0, Math.PI * 2);
        g.fill();
    }
    g.save();
    g.translate(256, 0);
    g.scale(1, 2);
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
        const dir = i % 2 ? 1 : -1;
        const y0 = 10 + rng() * 50, len = 50 + rng() * 70, droop = 30 + rng() * 35;
        for (let k = 0; k < 70; k++) {
            const t = rng();
            const x = 128 + dir * len * t;
            const y = Math.min(124, y0 + droop * t * t + (rng() - 0.5) * 10);
            g.strokeStyle = `hsl(${105 + rng() * 30}, ${20 + rng() * 12}%, ${13 + rng() * 16 + (1 - y / 128) * 6}%)`;
            g.lineWidth = 3;
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + dir * 6, y + 6 + rng() * 6); g.stroke();
        }
    }
    g.restore();
    return canvasTex(c);
}

function waterNormals() {
    const size = 256;
    const data = new Uint8Array(size * size * 4);
    const rng = makeRng(3);
    const waves = Array.from({ length: 24 }, () => ({
        kx: Math.round((rng() - 0.5) * 24), ky: Math.round((rng() - 0.5) * 24), p: rng() * 6.28, a: 0.4 + rng()
    })).filter((w) => w.kx || w.ky);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let dx = 0, dy = 0;
            for (const w of waves) {
                const k = Math.hypot(w.kx, w.ky);
                const d = (Math.cos(((w.kx * x + w.ky * y) / size) * Math.PI * 2 + w.p) * w.a) / Math.sqrt(k);
                dx += (d * w.kx) / k;
                dy += (d * w.ky) / k;
            }
            const i = (y * size + x) * 4;
            const l = Math.hypot(dx * 0.12, dy * 0.12, 1);
            data[i] = ((-dx * 0.12) / l * 0.5 + 0.5) * 255;
            data[i + 1] = ((-dy * 0.12) / l * 0.5 + 0.5) * 255;
            data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
            data[i + 3] = 255;
        }
    }
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
}

export class MaterialLibrary {
    /** options.mirrored: bilden speglas i sidled, så text ritas spegelvänd. */
    constructor(renderer, { mirrored = false, quality = { surfaceMaps: true, anisotropy: 4 }, textureSize = 512, textureRoot = TEXTURE_ROOT } = {}) {
        this.renderer = renderer;
        this.quality = quality;
        this.mirrored = mirrored;
        this.root = textureRoot;
        this.size = textureSize;
        this.pending = [];
        this.materials = new Map();

        this.colorArr = arrayTexture(this.size, LAYERS.length, true, (l) => [...LAYERS[l].fallback, 255]);
        this.dataArr = arrayTexture(512, LAYERS.length, false, () => [128, 128, 220, 255]);
        const wood = LAYERS.findIndex((l) => l.generated);
        this.colorArr.image.data.set(woodLayer(this.size).color, wood * this.size * this.size * 4);
        this.dataArr.image.data.set(woodLayer(512).data, wood * 512 * 512 * 4);
        if (!sharedUniforms.uShadowMask.value) {
            sharedUniforms.uShadowMask.value = new THREE.DataTexture(new Uint8Array(4), 1, 1);
            sharedUniforms.uShadowMask.value.needsUpdate = true;
        }
        this.uniforms = {
            uColorArr: { value: this.colorArr },
            uDataArr: { value: this.dataArr },
            uAtlas: { value: signAtlas(mirrored) },
            uLayer: { value: LAYERS.map((l) => new THREE.Vector4(1, 1, 1, 1 / l.scale)) },
            uLayer2: { value: LAYERS.map((l) => new THREE.Vector4(l.rough, 0, 0, 0)) }
        };
        this.city = this.cityMaterial();
        this.loadColors();
        this.setQuality(quality);
    }

    cityMaterial() {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
        patchMaterial(mat, 'city', {
            uniforms: this.uniforms, pars: CITY_FRAG_PARS, vertexPars: CITY_VERTEX_PARS, vertex: CITY_VERTEX,
            color: CITY_COLOR, rough: CITY_ROUGH, normal: CITY_NORMAL, emissive: 'totalEmissiveRadiance = cEmit;', light: CITY_LIGHT
        });
        const compile = mat.onBeforeCompile;
        mat.onBeforeCompile = (shader) => {
            compile(shader);
            shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMetal;');
        };
        return mat;
    }

    image(id, kind) {
        return loadImage(new URL(`${id}-${kind}.jpg`, this.root).href);
    }

    loadColors() {
        const ctx = canvas(this.size, this.size).getContext('2d', { willReadFrequently: true });
        const jobs = LAYERS.map(async (l, i) => {
            if (l.generated) return;
            const img = await this.image(l.id, 'color');
            if (!img) return;
            this.colorArr.image.data.set(pixels(ctx, img, this.size), i * this.size * this.size * 4);
            this.uniforms.uLayer.value[i].set(l.gain[0], l.gain[1], l.gain[2], 1 / l.scale);
            this.uniforms.uLayer2.value[i].y = l.desat || 0;
        });
        this.pending.push(Promise.all(jobs).then(() => { this.colorArr.needsUpdate = true; }));
    }

    loadData() {
        if (this.dataLoaded) return;
        this.dataLoaded = true;
        const ctx = canvas(512, 512).getContext('2d', { willReadFrequently: true });
        const jobs = LAYERS.map(async (l, i) => {
            if (l.generated) return;
            const [n, arm] = await Promise.all([this.image(l.id, 'normal'), this.image(l.id, 'arm')]);
            if (!n || !arm) return;
            const nd = pixels(ctx, n, 512), ad = pixels(ctx, arm, 512);
            const out = this.dataArr.image.data, o = i * 512 * 512 * 4;
            for (let k = 0; k < nd.length; k += 4) {
                out[o + k] = nd[k];
                out[o + k + 1] = nd[k + 1];
                out[o + k + 2] = ad[k + 1];
                out[o + k + 3] = ad[k];
            }
        });
        this.pending.push(Promise.all(jobs).then(() => { this.dataArr.needsUpdate = true; }));
    }

    /** Löses när alla begärda texturer har laddats. */
    ready() {
        return Promise.all(this.pending);
    }

    setQuality(q) {
        this.quality = q;
        if (q.surfaceMaps) this.loadData();
        if (!!this.city.defines.SURFACE_MAPS !== q.surfaceMaps) {
            if (q.surfaceMaps) this.city.defines.SURFACE_MAPS = 1;
            else delete this.city.defines.SURFACE_MAPS;
            this.city.needsUpdate = true;
        }
        const aniso = Math.min(q.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
        for (const t of [this.colorArr, this.dataArr]) {
            if (t.anisotropy !== aniso) { t.anisotropy = aniso; t.needsUpdate = true; }
        }
    }

    get(key) {
        if (key === 'city') return this.city;
        if (!this.materials.has(key)) this.materials.set(key, this.create(key));
        return this.materials.get(key);
    }

    create(key) {
        switch (key) {
            case 'foliage':
                return patchMaterial(new THREE.MeshStandardMaterial({ map: foliageAtlas(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 }), 'foliage', {
                    vertexPars: 'uniform float uTime; uniform float uWind;',
                    begin: `{
                        #ifdef USE_INSTANCING
                            vec2 ph = instanceMatrix[3].xz;
                        #else
                            vec2 ph = vec2(0.0);
                        #endif
                        float sway = max(transformed.y - 2.0, 0.0) * 0.02 * (0.4 + uWind * 2.0);
                        transformed.x += sin(uTime * 1.3 + ph.x + transformed.y) * sway;
                        transformed.z += cos(uTime * 1.1 + ph.y + transformed.x) * sway;
                    }`,
                    // Normalerna pekar ut från kronans mitt på båda sidor av kortet.
                    normal: 'normal = normalize(vNormal);',
                    light: 'reflectedLight.indirectDiffuse *= 1.3; reflectedLight.directDiffuse += diffuseColor.rgb * 0.25 * uDaylight * max(dot(normalize(vCityWorld - cameraPosition), uSunDir), 0.0);'
                });
            case 'bark':
                return patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 'bark', {
                    color: 'diffuseColor.rgb *= 0.6 + 0.6 * vnoise(vec2((vCityWorld.x + vCityWorld.z) * 18.0, vCityWorld.y * 3.0));'
                });
            case 'water':
                return patchMaterial(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.035, 0.04), roughness: 0.1, metalness: 0 }), 'water', {
                    uniforms: { uWaves: { value: waterNormals() } },
                    pars: 'uniform sampler2D uWaves;',
                    normal: `{
                        vec2 w = vCityWorld.xz;
                        vec3 a = texture2D(uWaves, w * 0.045 + uTime * vec2(0.012, 0.007)).xyz * 2.0 - 1.0;
                        vec3 b = texture2D(uWaves, w * 0.11 - uTime * vec2(0.018, -0.01)).xyz * 2.0 - 1.0;
                        vec3 c = texture2D(uWaves, w * 0.013 + uTime * vec2(-0.004, 0.006)).xyz * 2.0 - 1.0;
                        vec2 d = (a.xy + b.xy * 0.6 + c.xy * 0.8) * (0.8 + uWind * 0.6);
                        d *= mix(0.55, 0.15, smoothstep(30.0, 400.0, length(vCityWorld - cameraPosition)));
                        normal = normalize((viewMatrix * vec4(normalize(vec3(d.x, 1.0, d.y)), 0.0)).xyz);
                    }`
                });
            default:
                throw new Error(`Okänt material ${key}`);
        }
    }
}
