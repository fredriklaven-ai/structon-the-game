/**
 * Ljuslägen för staden. Id:n följer fältet `mood` i uppdragsdatan.
 * Färger är linjära RGB-värden. Ren data utan Three.js.
 */

export const DEFAULT_MOOD = 'sen_eftermiddag';

const BASE = {
    // Solens riktning: azimut i grader medurs från norr, höjd i grader.
    azimuth: 225,
    elevation: 12,
    // Ljuset som kastar skuggor får stå lite högre än solskivan så att gatorna nås.
    lightElevation: 24,
    sunColor: [1.0, 0.72, 0.48],
    sunIntensity: 4.2,
    sunDisc: 1,
    zenith: [0.14, 0.19, 0.28],
    horizon: [0.52, 0.53, 0.55],
    haze: [1.3, 0.8, 0.46],
    hazeAmount: 0.8,
    cloudDark: [0.22, 0.24, 0.29],
    cloudLit: [1.15, 0.9, 0.72],
    cloudCover: 0.62,
    ground: [0.13, 0.12, 0.11],
    ambientSky: [0.62, 0.72, 0.9],
    ambientGround: [0.5, 0.42, 0.36],
    ambient: 0.4,
    envIntensity: 0.9,
    fogDensity: 0.0022,
    fogHeight: 45,
    exposure: 0.8,
    saturation: 0.88,
    shadowTint: [0.93, 1.0, 1.07],
    highlightTint: [1.06, 1.0, 0.93],
    bloom: 1,
    wetness: 0.7,
    windows: 0.3,
    lamps: 0.35,
    rain: 0,
    wind: 0.3
};

const mood = (id, label, values) => ({ ...BASE, ...values, id, label });

export const MOODS = {
    gryning: mood('gryning', 'Gryning', {
        azimuth: 100, elevation: 6, lightElevation: 16,
        sunColor: [1.0, 0.62, 0.45], sunIntensity: 1.5,
        zenith: [0.07, 0.1, 0.17], horizon: [0.3, 0.34, 0.42], haze: [1.1, 0.62, 0.42], hazeAmount: 0.7,
        cloudDark: [0.2, 0.23, 0.3], cloudLit: [0.95, 0.66, 0.56], cloudCover: 0.45,
        ambientSky: [0.55, 0.65, 0.9], ambientGround: [0.3, 0.3, 0.34], ambient: 0.5,
        fogDensity: 0.0035, fogHeight: 30, exposure: 1.0, saturation: 0.78,
        wetness: 0.45, windows: 0.35, lamps: 1
    }),
    dag: mood('dag', 'Dag', {
        azimuth: 190, elevation: 30, lightElevation: 34,
        sunColor: [1.0, 0.93, 0.84], sunIntensity: 3.4,
        zenith: [0.14, 0.26, 0.48], horizon: [0.66, 0.72, 0.78], haze: [1.0, 0.95, 0.88], hazeAmount: 0.4,
        cloudDark: [0.42, 0.46, 0.53], cloudLit: [1.35, 1.32, 1.28], cloudCover: 0.5,
        ambientSky: [0.6, 0.74, 1.0], ambientGround: [0.45, 0.42, 0.38], ambient: 0.5,
        fogDensity: 0.0016, exposure: 0.72, saturation: 0.9, envIntensity: 0.85,
        shadowTint: [0.9, 0.98, 1.1], highlightTint: [1.02, 1.0, 0.98],
        wetness: 0.15, windows: 0.06, lamps: 0
    }),
    sen_eftermiddag: mood('sen_eftermiddag', 'Sen eftermiddag', {}),
    regn: mood('regn', 'Regn', {
        azimuth: 200, elevation: 35, lightElevation: 55,
        sunColor: [0.85, 0.9, 1.0], sunIntensity: 0.5, sunDisc: 0,
        zenith: [0.18, 0.2, 0.22], horizon: [0.32, 0.34, 0.36], haze: [0.36, 0.38, 0.4], hazeAmount: 0.1,
        cloudDark: [0.13, 0.14, 0.16], cloudLit: [0.36, 0.38, 0.4], cloudCover: 0.95,
        ambientSky: [0.75, 0.8, 0.88], ambientGround: [0.3, 0.3, 0.3], ambient: 0.7,
        fogDensity: 0.0045, fogHeight: 80, exposure: 1.0, saturation: 0.7,
        shadowTint: [0.95, 1.0, 1.05], highlightTint: [1.0, 1.0, 1.0],
        wetness: 1, windows: 0.4, lamps: 0.6, rain: 1, wind: 0.7
    }),
    bla_timmen: mood('bla_timmen', 'Blå timmen', {
        azimuth: 250, elevation: 2, lightElevation: 40,
        sunColor: [0.5, 0.62, 1.0], sunIntensity: 0.3, sunDisc: 0,
        zenith: [0.015, 0.035, 0.1], horizon: [0.08, 0.13, 0.25], haze: [0.3, 0.24, 0.3], hazeAmount: 0.35,
        cloudDark: [0.03, 0.045, 0.09], cloudLit: [0.1, 0.14, 0.24], cloudCover: 0.4,
        ground: [0.05, 0.05, 0.06],
        ambientSky: [0.4, 0.52, 0.9], ambientGround: [0.25, 0.22, 0.2], ambient: 0.4,
        fogDensity: 0.003, exposure: 1.25, saturation: 0.9,
        shadowTint: [0.9, 0.98, 1.12], highlightTint: [1.08, 1.0, 0.9], bloom: 1.5,
        wetness: 0.85, windows: 0.6, lamps: 1
    })
};

// Äldre eller ännu inte byggda lägen faller tillbaka på närmaste befintliga.
const ALIASES = { mulen_dag: 'dag', storm: 'regn', vinter: 'dag', var: 'sen_eftermiddag' };

export const MOOD_ORDER = Object.keys(MOODS);

export function resolveMood(id) {
    if (Object.hasOwn(MOODS, id)) return id;
    return Object.hasOwn(ALIASES, id) ? ALIASES[id] : DEFAULT_MOOD;
}

export function isMood(id) {
    return Object.hasOwn(MOODS, id) || Object.hasOwn(ALIASES, id);
}

/** Riktning mot solen i världskoordinater. */
export function sunVector(azimuth, elevation) {
    const a = (azimuth * Math.PI) / 180;
    const e = (elevation * Math.PI) / 180;
    return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}

export function blendMoods(a, b, t) {
    const k = Math.max(0, Math.min(1, t));
    const out = { ...b };
    for (const key of Object.keys(BASE)) {
        const va = a[key], vb = b[key];
        if (Array.isArray(vb)) out[key] = vb.map((v, i) => va[i] + (v - va[i]) * k);
        else if (key === 'azimuth') {
            const d = ((((vb - va) % 360) + 540) % 360) - 180;
            out[key] = va + d * k;
        } else out[key] = va + (vb - va) * k;
    }
    return out;
}

/** Håller aktuellt ljus och tonar mjukt över till nästa läge. */
export class MoodMixer {
    constructor(id = DEFAULT_MOOD) {
        this.id = resolveMood(id);
        this.current = MOODS[this.id];
        this.from = this.current;
        this.t = 1;
        this.duration = 0;
    }

    set(id, duration = 0) {
        this.id = resolveMood(id);
        this.from = this.current;
        this.duration = Math.max(0, duration);
        this.t = this.duration > 0 ? 0 : 1;
        if (this.t === 1) this.current = MOODS[this.id];
        return this.id;
    }

    get blending() {
        return this.t < 1;
    }

    /** Returnerar true om ljuset ändrades. */
    update(dt) {
        if (this.t >= 1) return false;
        this.t = Math.min(1, this.t + dt / this.duration);
        const e = this.t * this.t * (3 - 2 * this.t);
        this.current = this.t >= 1 ? MOODS[this.id] : blendMoods(this.from, MOODS[this.id], e);
        return true;
    }
}
