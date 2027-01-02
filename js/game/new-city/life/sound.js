/**
 * Ljudet i staden: motor, däck, stadsbrus, hamnens måsar och vatten,
 * vind i tallarna och regn mot taket. Allt skapas med Web Audio och går
 * genom spelets huvudvolym, så att ljud av gäller även här.
 * Mixen räknas i rena funktioner som går att testa utan ljud.
 */

import { LAND } from '../map.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const away = (r, x, z) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

const CITY = { x0: -100, x1: 240, z0: 30, z1: 260 };
const HARBOUR = LAND.find((l) => l.id === 'hamnen');
const FOREST = LAND.find((l) => l.id === 'solbacken');
const SHORES = LAND.slice(0, 7);

/** Avstånd till närmaste strand. */
export function shoreDistance(x, z) {
    const l = SHORES.find((r) => away(r, x, z) === 0);
    if (!l) return 0;
    const sides = [x - l.x0, l.x1 - x, z - l.z0, l.z1 - z];
    // Gränser mellan landytor är ingen strand.
    const probe = [[l.x0 - 1, z], [l.x1 + 1, z], [x, l.z0 - 1], [x, l.z1 + 1]];
    return Math.min(...sides.map((d, i) => (SHORES.some((r) => away(r, ...probe[i]) === 0) ? 999 : d)));
}

/** Miljöljudets nivåer 0..1 på en plats. mood är ljuslägets värden. */
export function ambienceAt(x, z, mood = {}) {
    const rain = mood.rain || 0, wind = mood.wind ?? 0.3;
    const quiet = mood.id === 'gryning' ? 0.55 : mood.id === 'bla_timmen' ? 0.7 : 1;
    const forest = 1 - smooth(0, 50, away({ ...FOREST, z0: 320 }, x, z));
    const harbour = 1 - smooth(0, 90, away(HARBOUR, x, z));
    const outer = z < -200 || x < -280 ? 0.45 : 0;
    const city = Math.max(1 - smooth(0, 160, away(CITY, x, z)), outer) * (1 - forest * 0.9);
    const shore = 1 - smooth(5, 60, shoreDistance(x, z));
    const daylight = mood.id === 'bla_timmen' ? 0.2 : 1;
    return {
        city: clamp(city * quiet),
        harbour: clamp(harbour * (0.6 + 0.4 * quiet)),
        water: clamp(Math.max(shore * 0.6, harbour) * (1 - forest)),
        gulls: clamp(Math.max(harbour, shore * 0.25) * (1 - forest) * (1 - rain * 0.8) * daylight),
        forest: clamp(forest * (0.7 + wind * 0.6)),
        birds: clamp(forest * (1 - rain) * daylight),
        wind: clamp(wind * (0.3 + 0.5 * Math.max(harbour, forest))),
        rain: clamp(rain)
    };
}

// Växlarnas övre fart i m/s.
const GEARS = [8, 14, 21, 29, 40];

/** Växel, varvtal och nivå för motorn. */
export function engineAt(car = {}) {
    const v = Math.abs(car.speed || 0);
    let gear = GEARS.findIndex((g) => v < g);
    if (gear < 0) gear = GEARS.length - 1;
    const lo = gear ? GEARS[gear - 1] : 0, k = clamp((v - lo) / (GEARS[gear] - lo));
    const load = clamp(((car.accel || 0) * Math.sign(car.speed || 1)) / 2.5);
    const rpm = (gear ? 1700 : 850) + k * (gear ? 2100 : 2900) + load * 250;
    return { gear: gear + 1, rpm, load, hz: rpm / 30, level: 0.45 + 0.35 * load + 0.2 * clamp(v / 30) };
}

/** Däckljud: rulljud i alla väder och fräs på våt asfalt. */
export function tyresAt(car = {}, mood = {}, surface = 'road') {
    const v = clamp(Math.abs(car.speed || 0) / 20, 0, 1.4);
    const wet = Math.max(mood.rain || 0, (mood.wetness || 0) * 0.8);
    const rough = surface === 'road' ? 0 : 1;
    return { roll: v * (0.6 + rough * 0.5), hiss: surface === 'grass' ? 0 : v * wet, skid: clamp((Math.abs(car.slip || 0) - 1) / 3) };
}

/** Nivå från fordon i närheten och från tåget. */
export function passingAt(x, z, cars = [], train = null) {
    let sum = 0;
    for (const c of cars) {
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < 60) sum += (1 - d / 60) ** 2 * clamp(0.2 + (c.v || 0) / 10);
    }
    let rail = 0;
    if (train) {
        const d = Math.hypot(train.x - x, Math.max(0, Math.abs(train.z - z) - 40));
        rail = (1 - smooth(10, 180, d)) * clamp(train.moving * 2);
    }
    return { traffic: clamp(sum), train: rail };
}

// ---- Web Audio ----

function noiseBuffer(ctx, seconds, fill) {
    const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        fill(d, ctx.sampleRate);
        // Mjuk skarv i loopen.
        const f = Math.floor(ctx.sampleRate * 0.05);
        for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
    }
    return buf;
}
const white = (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; };
const brown = (d) => { let b = 0; for (let i = 0; i < d.length; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = b * 3.5; } };
/** Droppar mot plåttak. */
const drops = (d, rate) => {
    for (let k = 0; k < (d.length / rate) * 70; k++) {
        const at = Math.floor(Math.random() * (d.length - rate * 0.03)), f = 500 + Math.random() * 2200, a = 0.1 + Math.random() ** 3 * 0.8;
        for (let i = 0; i < rate * 0.025; i++) d[at + i] += a * Math.exp(-i / (rate * 0.004)) * (Math.sin((i / rate) * f * 6.283) * 0.6 + (Math.random() - 0.5) * 0.8);
    }
};

export class StreetSound {
    constructor() {
        this.ctx = null;
        this.mix = null;
        this.engine = null;
        this.clock = 0;
        this.next = { gull: 1, bird: 2, clank: 4, horn: 12 };
        this.heard = 0;
        this.on = false;
    }

    /** Kopplar in sig på spelets ljudmotor när den finns. */
    attach(audio = globalThis.structon?.audio) {
        if (this.ctx) return true;
        if (!audio?.ctx || !audio.masterGain) {
            if (!this.armed && globalThis.addEventListener) {
                this.armed = true;
                const wake = () => { const a = globalThis.structon?.audio; a?.init?.(); a?.resume?.(); };
                for (const e of ['keydown', 'pointerdown']) globalThis.addEventListener(e, wake, { passive: true });
            }
            return false;
        }
        this.build(audio.ctx, audio.masterGain);
        audio.resume?.();
        // Tystnar när körvyn slutar ritas, till exempel i byggläget.
        this.watch = setInterval(() => {
            const g = globalThis.structon, idle = performance.now() - this.heard;
            if (this.on && (idle > 2500 || globalThis.document?.hidden || (g && (g.isPaused || g.gameState !== 'drive')))) this.setOn(false);
        }, 200);
        return true;
    }

    build(ctx, out) {
        this.ctx = ctx;
        this.bus = ctx.createGain();
        this.bus.gain.value = 0;
        this.bus.connect(out);
        const W = noiseBuffer(ctx, 4, white), B = noiseBuffer(ctx, 5, brown), D = noiseBuffer(ctx, 3, drops);
        const gain = (v, to = this.bus) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
        const filter = (type, f, q, to) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
        const loop = (buf, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * buf.duration * 0.9); return s; };
        const lfo = (hz, depth, param) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(param); o.start(); };
        const bed = (buf, type, f, q, rate) => { const g = gain(0), m = gain(1, g), n = filter(type, f, q, m); loop(buf, n, rate); return { g: g.gain, f: n.frequency, m: m.gain }; };
        this.noise = W;

        this.beds = {
            city: bed(B, 'lowpass', 260, 0.7),
            crowd: bed(W, 'bandpass', 520, 1.2, 0.8),
            harbour: bed(B, 'bandpass', 110, 2, 0.7),
            water: bed(W, 'lowpass', 700, 0.5, 0.6),
            forest: bed(W, 'bandpass', 900, 0.6, 0.9),
            wind: bed(B, 'bandpass', 400, 1.5, 1.3),
            rain: bed(W, 'highpass', 1800, 0.4),
            drops: bed(D, 'lowpass', 3500, 0.5),
            roll: bed(B, 'lowpass', 500, 0.8, 1.2),
            hiss: bed(W, 'bandpass', 2400, 0.7),
            skid: bed(W, 'bandpass', 1100, 8),
            traffic: bed(B, 'bandpass', 300, 0.8, 1.5),
            train: bed(B, 'lowpass', 220, 1, 1.1)
        };
        const b = this.beds;
        lfo(0.23, 0.45, b.water.m); lfo(0.31, 250, b.water.f);
        lfo(0.11, 0.4, b.forest.m); lfo(0.07, 350, b.forest.f);
        lfo(0.13, 0.35, b.wind.m); lfo(0.09, 120, b.wind.f);
        lfo(0.17, 0.15, b.city.m); lfo(0.4, 0.3, b.crowd.m);
        lfo(3.2, 0.3, b.train.m);

        // Motor: två övertonsrika oscillatorer genom ett lågpass.
        this.motor = gain(0);
        this.motorFilter = filter('lowpass', 300, 1.5, this.motor);
        this.oscs = [['sawtooth', 1, 0.5], ['square', 0.5, 0.35], ['triangle', 2, 0.3]].map(([type, k, v]) => {
            const o = ctx.createOscillator();
            o.type = type; o.frequency.value = 30 * k;
            o.connect(gain(v, this.motorFilter)); o.start();
            return { o, k };
        });
    }

    setOn(on) {
        if (!this.ctx || on === this.on) return;
        this.on = on;
        this.level = on ? 0.8 : 0;
        this.bus.gain.setTargetAtTime(this.level, this.ctx.currentTime, on ? 0.4 : 0.12);
    }

    /** state: bilen. mood: ljuslägets värden. */
    update(dt, state, mood, { cars, train, surface, active = true, duck = false } = {}) {
        const mix = (this.mix = { ...ambienceAt(state.x, state.z, mood), ...tyresAt(state, mood, surface), ...passingAt(state.x, state.z, cars, train) });
        const e = (this.engine = engineAt(state));
        if (!this.attach()) return;
        this.heard = performance.now();
        this.setOn(active);
        if (!active) return;
        const t = this.ctx.currentTime, b = this.beds;
        const set = (p, v, k = 0.5) => p.setTargetAtTime(v, t, k);
        // Sänk ljudet medan en scen eller telefonen är öppen.
        const level = duck ? 0.3 : 0.8;
        if (level !== this.level) { this.level = level; set(this.bus.gain, level, 0.3); }
        set(b.city.g, mix.city * 0.5);
        set(b.crowd.g, mix.city * 0.025);
        set(b.harbour.g, mix.harbour * 0.35);
        set(b.water.g, mix.water * 0.07);
        set(b.forest.g, mix.forest * 0.09);
        set(b.wind.g, mix.wind * 0.25);
        set(b.rain.g, mix.rain * 0.035);
        set(b.drops.g, mix.rain * 0.16);
        set(b.roll.g, mix.roll * 0.22, 0.1);
        set(b.roll.f, 250 + mix.roll * 500, 0.1);
        set(b.hiss.g, mix.hiss * 0.06, 0.1);
        set(b.skid.g, mix.skid * 0.12, 0.05);
        set(b.traffic.g, mix.traffic * 0.3, 0.3);
        set(b.train.g, mix.train * 0.6, 0.4);
        for (const { o, k } of this.oscs) set(o.frequency, e.hz * k, 0.08);
        set(this.motorFilter.frequency, 160 + e.rpm * 0.08 + e.load * 250, 0.1);
        set(this.motor.gain, e.level * 0.07, 0.1);

        this.clock += dt;
        const due = (key, level, gap) => {
            if (this.clock < this.next[key]) return false;
            this.next[key] = this.clock + gap * (0.6 + Math.random() * 0.8);
            return Math.random() < level;
        };
        if (due('gull', mix.gulls, 3.5)) this.gull(mix.gulls);
        if (due('bird', mix.birds, 2.5)) this.bird(mix.birds);
        if (due('clank', mix.harbour, 7)) this.clank(mix.harbour);
        if (due('horn', mix.harbour, 40)) this.horn(mix.harbour);
    }

    voice(pan = Math.random() * 1.4 - 0.7) {
        const g = this.ctx.createGain();
        g.gain.value = 0;
        if (this.ctx.createStereoPanner) {
            const p = this.ctx.createStereoPanner();
            p.pan.value = pan;
            g.connect(p).connect(this.bus);
        } else g.connect(this.bus);
        return g;
    }

    tone(to, type, t, dur, f0, f1, f2, vol) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.linearRampToValueAtTime(f1, t + dur * 0.3);
        o.frequency.linearRampToValueAtTime(f2, t + dur);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol, t + dur * 0.15);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(to);
        o.start(t); o.stop(t + dur + 0.02);
    }

    gull(k) {
        const out = this.voice(), bp = this.ctx.createBiquadFilter();
        out.gain.value = 1;
        bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 1.5; bp.connect(out);
        let t = this.ctx.currentTime + 0.05;
        const base = 1100 + Math.random() * 400, n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) {
            const d = i ? 0.18 : 0.4;
            this.tone(bp, 'sawtooth', t, d, base, base * 1.6, base * 0.9, 0.05 * k);
            t += d + 0.08;
        }
    }

    bird(k) {
        const out = this.voice();
        out.gain.value = 1;
        let t = this.ctx.currentTime + 0.05;
        const base = 2800 + Math.random() * 1500, n = 3 + Math.floor(Math.random() * 5);
        for (let i = 0; i < n; i++) {
            this.tone(out, 'sine', t, 0.08, base, base * 1.25, base * (i % 2 ? 0.85 : 1.1), 0.018 * k);
            t += 0.12;
        }
    }

    clank(k) {
        const out = this.voice(), t = this.ctx.currentTime + 0.05, base = 180 + Math.random() * 120;
        out.gain.value = 1;
        for (const m of [1, 2.76, 5.4]) this.tone(out, 'sine', t, 1.2 / m ** 0.5, base * m, base * m, base * m, (0.03 * k) / m ** 0.5);
    }

    horn(k) {
        const out = this.voice(0.3), lp = this.ctx.createBiquadFilter(), t = this.ctx.currentTime + 0.05;
        out.gain.value = 1;
        lp.type = 'lowpass'; lp.frequency.value = 400; lp.connect(out);
        for (const f of [98, 147]) this.tone(lp, 'sawtooth', t, 2.8, f, f, f * 0.99, 0.04 * k);
    }
}
