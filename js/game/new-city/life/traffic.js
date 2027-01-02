/**
 * Trafiksimulering: avståndshållning, väjning i korsningar, signaler och
 * en buss i slinga. Fordonen kommer ur en pool runt spelaren.
 * Ren logik utan Three.js.
 */

import { makeRng, pick } from '../../city-render/core.js';
import { laneNetwork, sample } from './lanes.js';

export const VEHICLES = {
    estate: { halfLength: 2.3, halfWidth: 0.9, accel: 2.2, weight: 4 },
    small: { halfLength: 1.95, halfWidth: 0.86, accel: 2.4, weight: 3 },
    van: { halfLength: 2.6, halfWidth: 1.0, accel: 1.8, weight: 2 },
    taxi: { halfLength: 2.3, halfWidth: 0.9, accel: 2.4, weight: 0.8 },
    bus: { halfLength: 6, halfWidth: 1.25, accel: 1.1, weight: 0 }
};
export const PAINTS = ['#8d9094', '#c9c8c2', '#2f3338', '#4d5866', '#6b2f2c', '#5a6152', '#7c7466', '#a3a7a8', '#3e4a44', '#26303d'];
const VAN_PAINTS = ['#d2d1cb', '#b9bcbd', '#8a8f93', '#4f5a66'];
export const TAXI_PAINT = '#1f2224';
export const BUS_PAINT = '#8e2f2a';

export const SPAWN = { near: 120, far: 200, drop: 240, coarse: 100 };

// ---- Signaler ----
const GREEN = 14;
const PHASES = [['green', GREEN], ['amber', 3], ['red', 2 + 20.5], ['ready', 1.5]];
export const CYCLE = 41;

/** Signalbild för en axel ('ew' eller 'ns') vid tiden t: 'green', 'amber', 'red' eller 'ready' (rött och gult). */
export function signalState(t, axis, offset = 0) {
    let u = (((t + offset + (axis === 'ns' ? CYCLE / 2 : 0)) % CYCLE) + CYCLE) % CYCLE;
    for (const [name, d] of PHASES) {
        if (u < d) return name;
        u -= d;
    }
    return 'red';
}
/** Sekunder kvar av grönt, eller 0. */
export function greenLeft(t, axis, offset = 0) {
    const u = (((t + offset + (axis === 'ns' ? CYCLE / 2 : 0)) % CYCLE) + CYCLE) % CYCLE;
    return Math.max(0, GREEN - u);
}
const OFFSETS = { 'n-40_165': 0, n135_165: 9 };
export const signalOffset = (id) => OFFSETS[id] || 0;

// ---- Körning ----
const GAP = 2.2, HEADWAY = 1.3, COMFORT = 2.6, HARD = 8;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const tmp = {};

/** Andel av trafikens tak i ett ljusläge. */
export const trafficShare = (mood) => (mood === 'gryning' ? 1 / 3 : mood === 'bla_timmen' ? 0.7 : 1);

const inCity = (x, z) => x > -110 && x < 250 && z > 0 && z < 270;

export class Traffic {
    constructor({ max = 20, seed = 16, network = laneNetwork() } = {}) {
        this.net = network;
        this.max = max;
        this.share = 1;
        this.rng = makeRng(seed);
        this.time = 0;
        this.cars = [];
        this.pool = [];
        this.serial = 0;
        this.focus = null;
        this.player = null;
        this.view = null;
        this.occupied = new Set();
        this.walkers = [];
        this.parked = [];
        this.spawnClock = 0;
        this.stats = { passed: 0, redStops: 0, busStops: 0, longestWait: 0 };
        this.bus = null;
        this.reset();
    }

    reset() {
        for (const s of [...this.net.lanes, ...this.net.turns]) s.cars = [];
        for (const n of this.net.nodes.values()) { n.holders.clear(); n.waiters.clear(); }
        this.pool.push(...this.cars);
        this.cars = [];
        this.bus = null;
        this.focus = null;
    }

    get target() { return Math.max(1, Math.round(this.max * this.share * this.density)); }
    get density() {
        if (!this.focus || this.fixed) return 1;
        const { x, z } = this.focus;
        if (inCity(x, z)) return 1;
        return z < -200 && x > -180 ? 0.6 : x < -590 || z > 300 ? 0.3 : 0.45;
    }

    signal(node, axis) { return signalState(this.time, axis, signalOffset(node.id || node)); }

    // ---- Pool ----
    pickType(lane) {
        const r = this.rng();
        if (r < (lane.road.name === 'Vasagatan' ? 0.35 : 0.08)) return 'taxi';
        return r < 0.52 ? 'estate' : r < 0.82 ? 'small' : 'van';
    }

    spawn(lane, s, type = this.pickType(lane)) {
        const spec = VEHICLES[type];
        const car = this.pool.pop() || {};
        const color = type === 'taxi' ? TAXI_PAINT : type === 'bus' ? BUS_PAINT : pick(this.rng, type === 'van' ? VAN_PAINTS : PAINTS);
        Object.assign(car, spec, {
            id: ++this.serial, type, color, seg: lane, s, v: lane.speed * 0.6, pace: 0.85 + this.rng() * 0.2,
            next: null, hold: null, x: 0, z: 0, fx: lane.fx, fz: lane.fz, heading: 0, shift: 0, shiftTo: 0,
            braking: false, blink: 0, waited: 0, since: 0, give: 0, ghost: false, pressed: 0, still: 0, blocked: 0, acc: 0, dwell: 0, served: null, odo: 0, atRed: false, active: true
        });
        car.next = this.choose(car, lane);
        lane.cars.push(car);
        this.cars.push(car);
        if (type === 'bus') this.bus = car;
        this.pose(car);
        return car;
    }

    remove(car) {
        this.release(car);
        if (car.seg.kind === 'lane') car.seg.to.waiters.delete(car);
        drop(car.seg.cars, car);
        drop(this.cars, car);
        if (car === this.bus) this.bus = null;
        car.active = false;
        this.pool.push(car);
    }

    choose(car, lane) {
        if (car.type === 'bus' && lane.loop) return lane.loop;
        let total = 0;
        const w = lane.turns.map((t) => {
            let k = (t.to.rank === 3 ? 4 : 1) * (t.dir === 'straight' ? 2.5 : 1);
            // Färre lämnar City, och den som är utanför dras tillbaka mot spelaren.
            const end = t.to.to;
            if (!inCity(end.x, end.z) && inCity(t.node.x, t.node.z)) k *= 0.25;
            if (this.focus && !this.fixed) {
                const d = Math.hypot(end.x - this.focus.x, end.z - this.focus.z), d0 = Math.hypot(t.node.x - this.focus.x, t.node.z - this.focus.z);
                if (d > d0 && d > 90) k *= 0.3;
            }
            total += k;
            return k;
        });
        let r = this.rng() * total;
        for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return lane.turns[i];
        return lane.turns[lane.turns.length - 1];
    }

    free(lane, s, room = 14) {
        if (lane.cars.some((c) => Math.abs(c.s - s) < room + c.halfLength)) return false;
        if (s < 20 && lane.into.some((t) => t.node.holders.size && [...t.node.holders].some((c) => c.hold === t))) return false;
        return true;
    }

    hidden(x, z) {
        const v = this.view;
        if (!v) return true;
        const dx = x - v.x, dz = z - v.z, d = Math.hypot(dx, dz) || 1;
        return (dx * v.fx + dz * v.fz) / d < 0.55;
    }

    /** Letar en ledig plats i ett ringformat område runt spelaren. */
    findSpot(lanes, near, far, { hide = false, tries = 30 } = {}) {
        const f = this.focus;
        let fallback = null;
        for (let i = 0; i < tries; i++) {
            const lane = pick(this.rng, lanes);
            if (lane.len < 16) continue;
            if (lane.rank < 3 && this.rng() < 0.6) continue;
            const s = 7 + this.rng() * (lane.len - 14);
            sample(lane, s, tmp);
            const d = Math.hypot(tmp.x - f.x, tmp.z - f.z);
            if (d < near || d > far || !this.free(lane, s)) continue;
            // Fordon på väg mot spelaren föredras.
            if (hide && i < tries * 0.7 && (f.x - tmp.x) * lane.fx + (f.z - tmp.z) * lane.fz < 0) continue;
            // Vid start fylls gatan framför spelaren först.
            if (!hide && this.view && i < tries * 0.5 && this.rng() < 0.7 && this.hidden(tmp.x, tmp.z)) continue;
            if (!hide || this.hidden(tmp.x, tmp.z)) return { lane, s };
            fallback ||= { lane, s };
        }
        return fallback;
    }

    populate() {
        const f = this.focus;
        const nearLoop = this.net.loop.some((l) => Math.hypot(l.to.x - f.x, l.to.z - f.z) < SPAWN.far);
        if (nearLoop && !this.bus) {
            const spot = this.findSpot(this.net.loop, 35, 150, { tries: 60 }) || this.findSpot(this.net.loop, 30, SPAWN.far, { tries: 60 });
            if (spot) this.spawn(spot.lane, spot.s, 'bus');
        }
        const lanes = this.nearby();
        for (let i = 0; i < 200 && lanes.length && this.cars.length < this.target; i++) {
            const spot = this.findSpot(lanes, 25, i < 100 ? 130 : SPAWN.far);
            if (spot) this.spawn(spot.lane, spot.s);
        }
    }

    nearby() {
        const f = this.focus;
        return this.net.lanes.filter((l) => {
            const mx = (l.points[0].x + l.points[1].x) / 2, mz = (l.points[0].z + l.points[1].z) / 2;
            return Math.hypot(mx - f.x, mz - f.z) < SPAWN.far + l.len / 2;
        });
    }

    manage(dt) {
        const f = this.focus;
        const dist = (c) => Math.hypot(c.x - f.x, c.z - f.z);
        for (const c of [...this.cars]) {
            const d = dist(c);
            // Bort med fordon långt borta, och med dem som fastnat bakom spelaren utom synhåll.
            const stuck = c.still > 45 || (c.blocked > 20 && this.hidden(c.x, c.z) && d > 25);
            const leaving = c !== this.bus && d > 170 && (c.x - f.x) * c.fx + (c.z - f.z) * c.fz > 0 && this.hidden(c.x, c.z);
            if (d > SPAWN.drop || stuck || leaving) this.remove(c);
            else if (this.cars.length > this.target && c !== this.bus && (d > 100 || this.hidden(c.x, c.z)) && d > 40) this.remove(c);
        }
        this.spawnClock -= dt;
        if (this.spawnClock > 0) return;
        this.spawnClock = 0.4;
        if (!this.bus) {
            const spot = this.findSpot(this.net.loop, SPAWN.near, SPAWN.far, { hide: true });
            if (spot) {
                if (this.cars.length >= this.target) {
                    const victim = this.cars.reduce((a, b) => (dist(a) > dist(b) ? a : b));
                    this.remove(victim);
                }
                this.spawn(spot.lane, spot.s, 'bus');
            }
        }
        if (this.cars.length < this.target) {
            const lanes = this.nearby();
            const spot = lanes.length && this.findSpot(lanes, SPAWN.near, SPAWN.far, { hide: true });
            if (spot) this.spawn(spot.lane, spot.s);
        }
    }

    // ---- Steg ----
    /**
     * focus: spelarens bil { x, z, heading, speed } eller null för en fast
     * uppsättning fordon. view: kamerans läge och riktning { x, z, fx, fz }.
     */
    update(dt, focus = this.focus, view = this.view) {
        this.view = view;
        if (focus) {
            const jump = !this.focus || Math.hypot(focus.x - this.focus.x, focus.z - this.focus.z) > 80;
            this.focus = { x: focus.x, z: focus.z };
            this.player = this.ghost ? null : { x: focus.x, z: focus.z, fx: Math.sin(focus.heading || 0), fz: Math.cos(focus.heading || 0), v: focus.speed || 0, halfLength: 2.3, halfWidth: 0.92 };
            if (jump && !this.fixed) {
                for (const c of [...this.cars]) this.remove(c);
                this.populate();
            }
        }
        let left = Math.min(dt, 2);
        while (left > 1e-6) {
            const h = Math.min(left, 0.1);
            left -= h;
            this.step(h);
        }
    }

    step(dt) {
        this.time += dt;
        if (this.focus && !this.fixed) this.manage(dt);
        for (const c of this.cars) {
            c.acc += dt;
            const far = this.focus && Math.hypot(c.x - this.focus.x, c.z - this.focus.z) > SPAWN.coarse;
            if (far && c.acc < 0.1 - 1e-6) continue;
            this.drive(c, c.acc);
            c.acc = 0;
        }
    }

    release(car) {
        if (car.hold) car.hold.node.holders.delete(car);
        car.hold = null;
    }

    /** Närmaste hinder framför längs banan: { gap, v }. */
    leader(car) {
        let gap = Infinity, v = 0;
        const consider = (o, d) => {
            const g = d - o.halfLength - car.halfLength;
            if (g < gap) { gap = g; v = o.v; }
        };
        let seg = car.seg, base = -car.s;
        for (let k = 0; k < 4 && seg && base < 70; k++) {
            for (const o of seg.cars) if (o !== car && (k > 0 || o.s > car.s || (o.s === car.s && o.id < car.id))) consider(o, base + o.s);
            if (seg.kind === 'lane') {
                const t = k === 0 ? car.next : null;
                // Den som nyss svängt av åt ett annat håll står kvar i vägen en bit.
                for (const u of seg.turns) if (u !== t) for (const o of u.cars) if (o.s < 8 + o.halfLength) consider(o, base + seg.len + o.s);
                base += seg.len;
                seg = t;
            } else {
                for (const u of seg.from.turns) if (u !== seg && k === 0) for (const o of u.cars) if (o.s > car.s && car.s < 6) consider(o, base + o.s);
                base += seg.len;
                seg = seg.to;
            }
        }
        return { gap, v };
    }

    exitFree(car, t) {
        const lane = t.to;
        let used = car.halfLength * 2 + GAP;
        for (const o of lane.cars) {
            if (o.s - o.halfLength < car.halfLength * 2 + 1 && o.v < 4) return false;
            if (o.v < 3) used += o.halfLength * 2 + GAP;
        }
        for (const o of t.node.holders) if (o.hold.to === lane && o.seg !== lane) used += o.halfLength * 2 + GAP;
        // Korta sträckor släpper alltid fram ett fordon.
        return used <= lane.len || (!lane.cars.length && used === car.halfLength * 2 + GAP);
    }

    mayGo(car, dist) {
        const t = car.next, n = t.node;
        if (n.signal) {
            const st = this.signal(n, car.seg.axis);
            if (st === 'red' || st === 'ready') return false;
            if (st === 'amber' && dist > (car.v * car.v) / 8) return false;
        }
        for (const c of t.crossings) if (this.occupied.has(c.index)) return false;
        if (this.playerIn(n, t)) return false;
        return this.exitFree(car, t);
    }

    /** Vänta utanför korsningen medan spelaren är i den eller på väg in. */
    playerIn(n, t) {
        const p = this.player;
        if (!p) return false;
        const dx = n.x - p.x, dz = n.z - p.z, d = Math.hypot(dx, dz);
        if (d > 60) return false;
        const same = p.fx * t.from.fx + p.fz * t.from.fz > 0.8;
        if (same) return false;
        if (d < n.setback - 2) return true;
        const toward = ((dx * p.fx + dz * p.fz) / d) * p.v;
        return toward > 3 && d - n.setback < toward * 2;
    }

    priority(car) {
        const t = car.next;
        return car.seg.rank * 3 + (t.dir === 'left' ? 0 : 2) + (this.time - car.since) * 1.2 + (car.type === 'bus' ? 1 : 0);
    }

    request(car, dist) {
        const t = car.next, n = t.node;
        if (n.through) return true;
        if (!n.waiters.has(car)) { n.waiters.add(car); car.since = this.time; }
        if (!this.mayGo(car, dist)) return false;
        for (const o of n.holders) if (t.conflicts.has(o.hold)) return false;
        // Bara den med högst företräde i hela korsningen väjs för, så att tre bilar inte väntar på varandra.
        let top = car, best = this.priority(car);
        for (const o of n.waiters) {
            if (o === car) continue;
            const theirs = this.priority(o);
            if ((theirs > best || (theirs === best && o.id < top.id)) && this.mayGo(o, o.seg.len - o.s - o.halfLength)) { top = o; best = theirs; }
        }
        if (top !== car && t.conflicts.has(top.next)) return false;
        n.waiters.delete(car);
        n.holders.add(car);
        car.hold = t;
        return true;
    }

    /** Punkt d meter framför fordonet längs den planerade vägen. */
    ahead(car, d, out) {
        let seg = car.seg, s = car.s + d;
        if (s > seg.len) {
            s -= seg.len;
            seg = seg.kind === 'lane' ? car.next : seg.to;
            if (s > seg.len && seg.kind === 'turn') { s -= seg.len; seg = seg.to; }
        }
        return sample(seg, s, out);
    }

    /** Avstånd till ett hinder (spelaren eller en gående) i fordonets väg. */
    obstacle(car, o, reach) {
        const dx = o.x - car.x, dz = o.z - car.z;
        if (dx * dx + dz * dz > (reach + car.halfLength + 4) ** 2) return Infinity;
        const along = dx * car.fx + dz * car.fz;
        if (along < 0) return Infinity;
        const cos = Math.abs(o.fx * car.fx + o.fz * car.fz), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
        const ext = o.halfLength * cos + o.halfWidth * sin, wid = o.halfWidth * cos + o.halfLength * sin;
        for (let d = 0; d <= reach + car.halfLength; d += 1.5) {
            const p = this.ahead(car, d, tmp);
            const px = p.x + p.fz * car.shift, pz = p.z - p.fx * car.shift;
            const rx = o.x - px, rz = o.z - pz;
            if (Math.abs(rx * p.fz - rz * p.fx) < car.halfWidth + wid + 0.15 && Math.abs(rx * p.fx + rz * p.fz) < ext + 0.8) {
                return Math.max(0, d - car.halfLength - 0.8);
            }
        }
        return Infinity;
    }

    /** Väjer åt höger när spelaren ligger nära mittlinjen. */
    yieldShift(car) {
        const p = this.player;
        if (!p) return 0;
        const dx = p.x - car.x, dz = p.z - car.z;
        const along = dx * car.fx + dz * car.fz;
        if (along < -8 - car.halfLength || along > 40) return 0;
        const side = dx * car.fz - dz * car.fx + car.shift;
        const need = car.halfWidth + p.halfWidth + 0.5;
        if (car.give > 0) {
            // Fastlåst mot spelaren: maka sig åt det håll som är närmast.
            const s = side > -0.5 ? -1 : 1, to = clamp(side + s * need, -3, 3);
            return to > 0 ? Math.min(to, this.curbRoom(car)) : to;
        }
        if (side > -0.8 || side < -need) return 0;
        const want = need + side;
        const room = (car.seg.kind === 'lane' ? car.seg.room : car.seg.to.room) + 0.9;
        return want <= room ? Math.min(want, this.curbRoom(car)) : 0;
    }

    /** Hur långt åt höger bilen kan väja utan att gå in i en parkerad bil. */
    curbRoom(car) {
        let room = Infinity;
        for (const o of this.parked) {
            const dx = o.x - car.x, dz = o.z - car.z;
            if (dx * dx + dz * dz > 1600) continue;
            const along = dx * car.fx + dz * car.fz, side = dx * car.fz - dz * car.fx + car.shift;
            if (side < 0 || along < -(car.halfLength + o.halfLength + 1) || along > car.halfLength + o.halfLength + 8 + car.v * 1.5) continue;
            room = Math.min(room, Math.max(0, side - o.halfWidth - car.halfWidth - 0.2));
        }
        return room;
    }

    drive(car, dt) {
        const seg = car.seg;
        let limit = seg.speed * car.pace;
        let { gap, v: lead } = this.leader(car);
        let stop = Infinity;
        const front = seg.len - car.s - car.halfLength;
        car.shiftTo = 0;

        if (seg.kind === 'lane') {
            const t = car.next;
            const reach = Math.max(10, car.v * 2.2);
            // Sakta in före svängen.
            limit = Math.min(limit, Math.sqrt(t.speed ** 2 + 2 * 2 * Math.max(0, front)));
            car.blink = front < 35 ? (t.dir === 'right' ? 1 : t.dir === 'left' || t.dir === 'back' ? -1 : 0) : 0;

            if (seg.stop && car.type === 'bus' && car.served !== seg.stop) {
                const d = seg.stop.s - car.s;
                if (d > -1 && d < 40) {
                    stop = Math.max(0, d);
                    if (d < 22 && !seg.stop.built) car.shiftTo = Math.min(1.6, seg.room);
                    if (d < 4 && car.v < 0.4) {
                        car.dwell += dt;
                        if (car.dwell > 8) { car.served = seg.stop; car.dwell = 0; this.stats.busStops++; }
                    }
                }
            }
            if (!car.hold && !seg.to.through) {
                const first = !seg.cars.some((o) => o !== car && o.s > car.s);
                if (first && front < reach && stop === Infinity) {
                    if (!this.request(car, front)) stop = Math.max(0, front);
                    else car.waited = 0;
                } else if (front < reach) stop = Math.min(stop, Math.max(0, front));
                if (stop < Infinity && seg.to.waiters.has(car)) {
                    car.waited += dt;
                    if (seg.to.signal && car.v < 0.5 && !car.atRed && this.signal(seg.to, seg.axis) === 'red') { car.atRed = true; this.stats.redStops++; }
                }
            }
            if (car.shiftTo === 0) car.shiftTo = this.yieldShift(car);
        } else {
            car.shiftTo = this.yieldShift(car);
            car.blink = seg.dir === 'right' ? 1 : seg.dir === 'straight' ? 0 : -1;
            if (car.hold && car.hold !== seg) this.release(car);
        }

        const reach = clamp(car.v * 2.5 + 6, 8, 40);
        let blocked = false;
        if (this.player && !car.ghost) {
            const g = this.obstacle(car, this.player, reach);
            if (g < gap) {
                const along = (this.player.fx * car.fx + this.player.fz * car.fz) * this.player.v;
                gap = g; lead = Math.max(0, along);
                blocked = g < 8;
            }
        }
        for (const w of this.walkers) {
            const g = this.obstacle(car, w, Math.min(reach, 25));
            if (g < gap) { gap = g; lead = 0; }
        }
        if (car.pressed > 0) car.pressed = Math.max(0, car.pressed - dt * 0.3);
        car.blocked = blocked && car.v < 0.5 ? car.blocked + dt : blocked ? car.blocked : Math.max(0, car.blocked - dt);
        const pl = this.player, idle = pl && Math.abs(pl.v) < 2;
        const queued = pl && pl.fx * car.fx + pl.fz * car.fz > 0.7 ? 6 : 2;
        if (idle && car.blocked > queued) car.give = 4;
        else car.give = Math.max(0, car.give - dt);
        // Sista utvägen om ingen kommer loss: släpp förbi varandra.
        if (idle && car.blocked > queued + 6) car.ghost = true;
        if (car.ghost && (!this.player || Math.hypot(this.player.x - car.x, this.player.z - car.z) > car.halfLength + 5)) car.ghost = false;

        // Intelligent Driver Model, med en virtuell ledare vid stopplinjen.
        const v0 = Math.max(0.5, limit);
        let a = car.accel * (1 - (car.v / v0) ** 4);
        const follow = (g, lv, s0) => {
            const want = s0 + Math.max(0, car.v * HEADWAY + (car.v * (car.v - lv)) / (2 * Math.sqrt(car.accel * COMFORT)));
            return -car.accel * (want / Math.max(g, 0.1)) ** 2;
        };
        let brake = 0;
        if (gap < Infinity) brake = Math.min(brake, follow(gap, lead, GAP));
        if (stop < Infinity) {
            // Mjuk inbromsning som landar på linjen.
            const need = stop > 0.05 ? (car.v * car.v) / (2 * stop) : HARD;
            if (need > 1.2 || stop < 3) brake = Math.min(brake, -Math.max(need * 1.1, stop < 3 ? 1.5 : 0) - Math.max(0, a));
            else brake = Math.min(brake, follow(stop, 0, 0.5));
        }
        a = clamp(a + brake, -HARD, car.accel);
        if (car.v < 0.2 && a < 0.3 && (gap < GAP + 1.5 || stop < 1.5)) a = Math.min(a, -1);
        const before = car.v;
        car.v = Math.max(0, car.v + a * dt);
        let move = car.v * dt;
        const hard = Math.min(gap - 0.4, stop + 0.3);
        if (move > hard) { move = Math.max(0, hard); car.v = Math.min(car.v, move / dt); }
        car.braking = car.v < before - 0.5 * dt || car.v < 0.3;

        car.still = car.v < 0.3 && car.dwell === 0 ? car.still + dt : 0;
        if (car.still > this.stats.longestWait) this.stats.longestWait = car.still;

        const rate = (car.give > 0 ? 1.5 : car.v > 0.5 ? 1.4 : 0.4) * dt;
        car.shift += clamp(car.shiftTo - car.shift, -rate, rate);
        car.s += move;
        car.odo += move;
        this.advance(car);
        this.pose(car);
    }

    advance(car) {
        while (car.s > car.seg.len) {
            const seg = car.seg;
            if (seg.kind === 'lane') {
                if (!car.hold && !seg.to.through) { car.s = seg.len; car.v = 0; break; }
                drop(seg.cars, car);
                car.s -= seg.len;
                car.seg = car.next;
                car.seg.cars.push(car);
            } else {
                drop(seg.cars, car);
                car.s -= seg.len;
                car.seg = seg.to;
                car.seg.cars.push(car);
                car.next = this.choose(car, car.seg);
                car.served = null;
                car.atRed = false;
                this.stats.passed++;
            }
        }
        if (car.hold && car.seg === car.hold.to && (car.s > car.halfLength || car.still > 2)) this.release(car);
    }

    pose(car) {
        const p = sample(car.seg, car.s, tmp);
        let fx = p.fx, fz = p.fz;
        if (car.seg.kind === 'turn' && car.seg.points.length > 2) {
            // Karossen följer kordan mellan axlarna.
            const k = car.halfLength * 0.6;
            const a = sample(car.seg, car.s - k), b = sample(car.seg, car.s + k);
            const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
            fx = (b.x - a.x) / l; fz = (b.z - a.z) / l;
        }
        car.x = p.x + fz * car.shift;
        car.z = p.z - fx * car.shift;
        car.fx = fx; car.fz = fz;
        car.heading = Math.atan2(fx, fz);
    }

    /** Är någon på väg genom övergångsstället, eller strax framme? */
    crossingBusy(c, horizon = 3) {
        const n = this.net.nodes.get(c.node);
        for (const o of n.holders) if (o.hold.crossings.includes(c)) return true;
        for (const t of n.turns) {
            if (!t.crossings.includes(c) || t.from.fx * c.dx + t.from.fz * c.dz > -0.5) continue;
            for (const o of t.from.cars) {
                const d = t.from.len - o.s - o.halfLength;
                if (o.v > 2 && d < o.v * horizon) return true;
            }
        }
        return false;
    }
}

function drop(list, item) {
    const i = list.indexOf(item);
    if (i >= 0) list.splice(i, 1);
}
