/**
 * Gående på trottoarer och övergångsställen. De väntar vid kanten när en bil
 * närmar sig och följer signalerna. Ren logik utan Three.js.
 */

import { makeRng } from '../../city-render/core.js';
import { planHeight } from '../street-plan.js';
import { sample } from './lanes.js';
import { greenLeft, signalOffset } from './traffic.js';
import { walkNetwork } from './walks.js';

export const WALK_SPAWN = { near: 120, far: 200, drop: 220 };

/** Andel ute och andel med paraply per ljusläge. */
export function crowdFor(mood) {
    if (mood === 'regn') return { share: 0.6, umbrellas: 0.8 };
    if (mood === 'gryning') return { share: 0.4, umbrellas: 0 };
    if (mood === 'bla_timmen') return { share: 0.6, umbrellas: 0.05 };
    return { share: 1, umbrellas: mood === 'sen_eftermiddag' ? 0.08 : 0 };
}

const tmp = {};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Avstånd från en punkt till en vriden låda, 0 inuti. */
export function boxDistance(x, z, b) {
    const dx = x - b.x, dz = z - b.z;
    const u = Math.max(0, Math.abs(dx * b.fx + dz * b.fz) - b.halfLength);
    const w = Math.max(0, Math.abs(dx * b.fz - dz * b.fx) - b.halfWidth);
    return Math.hypot(u, w);
}

export class Pedestrians {
    constructor({ max = 40, seed = 17, traffic = null, network = walkNetwork() } = {}) {
        this.net = network;
        this.max = max;
        this.traffic = traffic;
        this.rng = makeRng(seed);
        this.people = [];
        this.pool = [];
        this.serial = 0;
        this.focus = null;
        this.player = null;
        this.time = 0;
        this.spawnClock = 0;
        this.crossed = 0;
        this.detours = [];
        this.mood = null;
        this.setMood('sen_eftermiddag');
    }

    setMood(mood) {
        if (mood === this.mood) return;
        this.mood = mood;
        Object.assign(this, crowdFor(mood));
        for (const p of this.people) p.umbrella = p.luck < this.umbrellas;
    }

    get target() {
        const f = this.focus;
        let k = 1;
        if (f && !this.fixed) {
            if (f.z > 280 || f.x < -250) k = 0.15;
            else if (f.x > 280) k = 0.25;
            else if (f.z < -20) k = 0.5;
        }
        return Math.round(this.max * this.share * k);
    }

    take(extra) {
        const p = this.pool.pop() || {};
        const r = this.rng;
        Object.assign(p, {
            id: ++this.serial, seed: r(), luck: r(), x: 0, y: 0, z: 0, heading: 0, fx: 0, fz: 1,
            halfLength: 0.3, halfWidth: 0.3, speed: 1.15 + r() * 0.5, v: 0, phase: r() * 6, gait: 0,
            edge: null, dir: 1, s: 0, state: 'walk', spot: null, wait: 0, lane: 0.15 + r() * 0.35, off: 0,
            bag: r() < 0.4, height: 0.93 + r() * 0.14, ...extra
        });
        p.umbrella = p.luck < this.umbrellas;
        this.people.push(p);
        return p;
    }

    /** Ställer en person på en gångkant. */
    spawn(edge, s = this.rng() * edge.len, dir = this.rng() < 0.5 ? 1 : -1) {
        const p = this.take({ edge, s, dir });
        p.off = p.lane;
        this.place(p, 1);
        return p;
    }

    /** En person som står still på en given plats. */
    stand(x, z, heading = 0, spot = null) {
        const p = this.take({ x, z, heading, state: 'stand', spot, y: planHeight(x, z) });
        p.fx = Math.sin(heading); p.fz = Math.cos(heading);
        return p;
    }

    remove(p) {
        const i = this.people.indexOf(p);
        if (i >= 0) this.people.splice(i, 1);
        this.pool.push(p);
    }

    clear() {
        this.pool.push(...this.people);
        this.people = [];
        this.publish();
    }

    pickEdge(near, far, hide) {
        const f = this.focus;
        let total = 0;
        const list = [];
        for (const e of this.net.edges) {
            if (e.kind !== 'walk' || e.len < 6) continue;
            const d = Math.hypot(e.mx - f.x, e.mz - f.z);
            if (d < near || d > far) continue;
            let w = e.weight * e.len;
            if (this.traffic?.view) {
                const out = this.traffic.hidden(e.mx, e.mz);
                if (hide && !out) w *= 0.15;
                else if (!hide && out) w *= 0.35;
            }
            total += w;
            list.push([e, w]);
        }
        let r = this.rng() * total;
        for (const [e, w] of list) if ((r -= w) <= 0) return e;
        return list.length ? list[list.length - 1][0] : null;
    }

    addOne(near, far, hide) {
        const f = this.focus;
        const standing = this.people.filter((p) => p.state === 'stand').length;
        if (standing < this.target * 0.3) {
            let best = null, score = 0;
            for (const s of this.net.spots) {
                const d = Math.hypot(s.x - f.x, s.z - f.z);
                if (d < near || d > far || this.people.some((p) => p.spot === s)) continue;
                const k = s.weight * this.rng();
                if (k > score) { score = k; best = s; }
            }
            if (best && this.rng() < 0.6) return this.stand(best.x, best.z, best.heading, best);
        }
        const e = this.pickEdge(near, far, hide);
        return e ? this.spawn(e) : null;
    }

    populate() {
        for (let i = 0; i < this.target * 2 && this.people.length < this.target; i++) if (!this.addOne(4, i < this.target ? 110 : 160, false)) break;
    }

    manage(dt) {
        const f = this.focus;
        const dist = (p) => Math.hypot(p.x - f.x, p.z - f.z);
        for (const p of [...this.people]) {
            const d = dist(p);
            if (d > WALK_SPAWN.drop) this.remove(p);
            else if (this.people.length > this.target && d > 60 && (!this.traffic || this.traffic.hidden(p.x, p.z))) this.remove(p);
        }
        this.spawnClock -= dt;
        if (this.spawnClock > 0) return;
        this.spawnClock = 0.3;
        // Gående hinner sällan in från 120 m, så den som saknas fylls på i omgångar.
        for (let i = 0; i < 2 && this.people.length < this.target; i++) this.addOne(WALK_SPAWN.near, WALK_SPAWN.far, true);
    }

    update(dt, focus = null) {
        if (focus) {
            const jump = !this.focus || Math.hypot(focus.x - this.focus.x, focus.z - this.focus.z) > 80;
            this.focus = { x: focus.x, z: focus.z };
            this.player = this.traffic?.ghost ? null : { x: focus.x, z: focus.z, fx: Math.sin(focus.heading || 0), fz: Math.cos(focus.heading || 0), v: focus.speed || 0, halfLength: 2.3, halfWidth: 0.92 };
            if (jump && !this.fixed) { this.clear(); this.populate(); }
        }
        dt = Math.min(dt, 2);
        this.time += dt;
        if (this.focus && !this.fixed) this.manage(dt);
        for (const p of this.people) if (p.state !== 'stand') this.walk(p, dt);
        this.publish();
    }

    /** Talar om för trafiken vilka övergångsställen som används. */
    publish() {
        const t = this.traffic;
        if (!t) return;
        t.occupied.clear();
        t.walkers.length = 0;
        for (const p of this.people) {
            if (p.edge?.kind === 'cross' && p.state === 'walk') {
                t.occupied.add(p.edge.crossing.index);
                t.walkers.push(p);
            }
        }
    }

    /** Får man gå ut på övergångsstället nu? */
    canCross(e, waited = 0) {
        const c = e.crossing, t = this.traffic;
        const pl = this.player;
        if (pl) {
            const dx = c.x - pl.x, dz = c.z - pl.z, d = Math.hypot(dx, dz);
            if (d < c.half + 5) return false;
            const toward = ((dx * pl.fx + dz * pl.fz) / d) * pl.v;
            if (toward > 0.5 && d < 12 + toward * 4) return false;
        }
        if (!t) return true;
        if (c.signal) {
            // Gående över en öst-västlig gata går när nord-sydlig trafik har grönt.
            const axis = c.dx ? 'ns' : 'ew';
            if (greenLeft(t.time, axis, signalOffset(c.node)) < 6) return false;
            return !t.crossingBusy(c, 0);
        }
        // Efter en stunds väntan räcker en kortare lucka; då stannar bilarna.
        return !t.crossingBusy(c, waited > 6 ? 1.2 : 3);
    }

    choose(p, at) {
        const options = at.edges.filter((e) => e !== p.edge);
        if (!options.length) return p.edge;
        let total = 0;
        const f = this.focus;
        const w = options.map((e) => {
            let k = e.kind === 'cross' ? 0.7 : 1.5;
            k *= 0.5 + e.weight * 0.5;
            if (f && !this.fixed) {
                const o = e.a === at ? e.b : e.a;
                const d = Math.hypot(o.x - f.x, o.z - f.z);
                if (d > 90 && d > Math.hypot(at.x - f.x, at.z - f.z)) k *= 0.2;
            }
            total += k;
            return k;
        });
        let r = this.rng() * total;
        for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return options[i];
        return options[0];
    }

    enter(p, e, at) {
        p.edge = e;
        p.dir = e.a === at ? 1 : -1;
        p.s = 0;
        if (e.kind === 'cross') { p.state = 'wait'; p.wait = 0; }
    }

    walk(p, dt) {
        let moving = true;
        if (p.state === 'wait') {
            p.wait += dt;
            if (p.wait > 0.4 && this.canCross(p.edge, p.wait)) { p.state = 'walk'; p.wait = 0; }
            else {
                moving = false;
                if (p.wait > 40) {
                    // Ger upp och går vidare längs trottoaren.
                    const at = p.dir > 0 ? p.edge.a : p.edge.b;
                    const other = at.edges.find((e) => e.kind !== 'cross');
                    if (other) { p.state = 'walk'; this.enter(p, other, at); }
                }
            }
        }
        if (moving && this.player) {
            // Stanna hellre än att gå in i spelarens bil.
            const ax = p.x + p.fx * 0.9, az = p.z + p.fz * 0.9;
            const d = boxDistance(ax, az, this.player);
            if (d < 0.8 && d <= boxDistance(p.x, p.z, this.player)) {
                moving = false;
                p.wait += dt;
                if (p.wait > (p.edge.kind === 'cross' ? 5 : 3)) { p.dir = -p.dir; p.s = p.edge.len - p.s; p.off = -p.off; p.wait = 0; }
            } else if (p.state === 'walk') p.wait = 0;
        }
        const want = moving ? p.speed * (p.edge.kind === 'cross' ? 1.15 : 1) : 0;
        p.v += Math.max(-4 * dt, Math.min(3 * dt, want - p.v));
        if (!moving && p.v < 0.05) p.v = 0;
        const step = p.v * dt;
        p.s += step;
        p.phase += step * 4.4;
        p.gait += ((moving ? 1 : 0) - p.gait) * Math.min(1, dt * 6);
        let guard = 0;
        while (p.s >= p.edge.len && guard++ < 4) {
            const at = p.dir > 0 ? p.edge.b : p.edge.a, rest = p.s - p.edge.len;
            if (p.edge.kind === 'cross') this.crossed++;
            this.enter(p, this.choose(p, at), at);
            if (p.state === 'wait') break;
            p.s = rest;
        }
        p.off += (p.lane - p.off) * Math.min(1, dt * 1.5);
        this.place(p, dt);
    }

    place(p, dt) {
        const e = p.edge;
        sample(e, p.dir > 0 ? p.s : e.len - p.s, tmp);
        const fx = tmp.fx * p.dir, fz = tmp.fz * p.dir;
        let x = tmp.x + fz * p.off, z = tmp.z - fx * p.off;
        for (const d of this.detours) {
            const u = Math.abs((x - d.x) * d.fx + (z - d.z) * d.fz), w = (x - d.x) * d.fz - (z - d.z) * d.fx;
            if (u > d.len + 4 || Math.abs(w) > 1.5) continue;
            const k = Math.min(1, (d.len + 4 - u) / 4), to = Math.max(w, w + (d.shift - w) * k);
            x += d.fz * (to - w); z -= d.fx * (to - w);
        }
        const k = dt >= 1 ? 1 : Math.min(1, dt * 8);
        p.x += (x - p.x) * k;
        p.z += (z - p.z) * k;
        p.heading = wrap(p.heading + wrap(Math.atan2(fx, fz) - p.heading) * (dt >= 1 ? 1 : Math.min(1, dt * 7)));
        p.fx = Math.sin(p.heading); p.fz = Math.cos(p.heading);
        const y = planHeight(p.x, p.z);
        p.y += (y - p.y) * (dt >= 1 ? 1 : Math.min(1, dt * 12));
    }
}
