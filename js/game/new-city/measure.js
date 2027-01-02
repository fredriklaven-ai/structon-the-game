/**
 * Mätläge för den nya kartan. ?stats=1 visar bildfrekvens, ritanrop och
 * trianglar. ?mat=1 kör dessutom mätsträckan automatiskt och sammanfattar.
 */

import { measureRoute, pointOnPath } from './map.js';

export class Measurement {
    constructor(speed = 20) {
        this.route = measureRoute();
        this.speed = speed;
        this.along = 0;
        this.frames = 0;
        this.seconds = 0;
        this.peak = { drawCalls: 0, triangles: 0, at: null };
        this.sum = { drawCalls: 0, triangles: 0 };
        this.done = false;
    }

    /** Nästa läge längs sträckan. Kursen jämnas ut genom kurvorna. */
    pose(dt) {
        this.along = Math.min(this.route.length, this.along + this.speed * dt);
        if (this.along >= this.route.length) this.done = true;
        const p = pointOnPath(this.route.points, this.along);
        const a = pointOnPath(this.route.points, this.along - 6), b = pointOnPath(this.route.points, this.along + 6);
        return { x: p.x, z: p.z, heading: Math.atan2(b.x - a.x, b.z - a.z), speed: this.done ? 0 : this.speed };
    }

    record(stats, dt, at) {
        this.frames++;
        this.seconds += dt;
        this.sum.drawCalls += stats.drawCalls;
        this.sum.triangles += stats.triangles;
        if (stats.drawCalls > this.peak.drawCalls) Object.assign(this.peak, { drawCalls: stats.drawCalls, at: at && { x: Math.round(at.x), z: Math.round(at.z) } });
        this.peak.triangles = Math.max(this.peak.triangles, stats.triangles);
    }

    summary() {
        const n = Math.max(1, this.frames);
        return {
            frames: this.frames, length: Math.round(this.route.length), done: this.done,
            fps: this.seconds ? this.frames / this.seconds : 0,
            drawCalls: { avg: Math.round(this.sum.drawCalls / n), max: this.peak.drawCalls },
            triangles: { avg: Math.round(this.sum.triangles / n), max: this.peak.triangles },
            busiest: this.peak.at
        };
    }
}
