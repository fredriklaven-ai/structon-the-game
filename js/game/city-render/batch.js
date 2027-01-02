/**
 * Samlar statisk geometri i en gemensam ström så att ett helt kvarter
 * ritas med ett enda anrop.
 */

import * as THREE from 'three';
import { KIND, SURFACES, layerIndex } from './surfaces.js';

const tmpColor = new THREE.Color();
const colorCache = new Map();
const ZERO = [0, 0, 0, 0];

export function rgb(color) {
    if (Array.isArray(color)) return color;
    let c = colorCache.get(color);
    if (!c) {
        tmpColor.set(color);
        c = [tmpColor.r, tmpColor.g, tmpColor.b];
        colorCache.set(color, c);
    }
    return c;
}

export function shade(color, k) {
    const c = rgb(color);
    return [c[0] * k, c[1] * k, c[2] * k];
}

export const UV01 = [[0, 0], [1, 0], [1, 1], [0, 1]];

class Stream {
    constructor() {
        this.pos = []; this.nor = []; this.uv = []; this.col = [];
        this.surf = []; this.grid = []; this.grid2 = []; this.idx = [];
    }
    get count() { return this.pos.length / 3; }
}

/** Ritverktyg bundet till en yta i en ström. */
class Pen {
    constructor(stream, surf, grid = ZERO, grid2 = ZERO) {
        this.s = stream;
        this.surf = surf;
        this.grid = grid;
        this.grid2 = grid2;
    }

    vertex(p, n, u, v, c) {
        const s = this.s;
        s.pos.push(p[0], p[1], p[2]);
        s.nor.push(n[0], n[1], n[2]);
        s.uv.push(u, v);
        s.col.push(c[0], c[1], c[2]);
        s.surf.push(this.surf[0], this.surf[1], this.surf[2], this.surf[3]);
        s.grid.push(this.grid[0], this.grid[1], this.grid[2], this.grid[3]);
        s.grid2.push(this.grid2[0], this.grid2[1], this.grid2[2], this.grid2[3]);
    }

    /** Fyrhörning moturs sedd framifrån. UV i världsmeter om inget anges. */
    quad(a, b, c, d, color = '#ffffff', uvs = null, colors = null) {
        const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
        let e2x = d[0] - a[0], e2y = d[1] - a[1], e2z = d[2] - a[2];
        if (Math.abs(e2x) + Math.abs(e2y) + Math.abs(e2z) < 1e-6) { e2x = c[0] - a[0]; e2y = c[1] - a[1]; e2z = c[2] - a[2]; }
        let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        const n = [nx, ny, nz];
        const base = this.s.count;
        const col = rgb(color);
        const pts = [a, b, c, d];
        let tx = nz, tz = -nx;
        const tl = Math.hypot(tx, tz);
        const flat = tl < 0.2;
        if (!flat) { tx /= tl; tz /= tl; }
        const bx = ny * tz, by = nz * tx - nx * tz, bz = -ny * tx;
        for (let i = 0; i < 4; i++) {
            const p = pts[i];
            let u, v;
            if (uvs) [u, v] = uvs[i];
            else if (flat) { u = p[0]; v = -p[2]; }
            else { u = p[0] * tx + p[2] * tz; v = p[0] * bx + p[1] * by + p[2] * bz; }
            this.vertex(p, n, u, v, colors ? rgb(colors[i]) : col);
        }
        this.s.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    /** Dubbelsidig fyrhörning. */
    sheet(a, b, c, d, color, uvs = null) {
        this.quad(a, b, c, d, color, uvs);
        this.quad(a, d, c, b, color, uvs && [uvs[0], uvs[3], uvs[2], uvs[1]]);
    }

    tri(a, b, c, color = '#ffffff') {
        const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        const len = Math.hypot(nx, ny, nz) || 1;
        const n = [nx / len, ny / len, nz / len];
        const base = this.s.count;
        const col = rgb(color);
        const tl = Math.hypot(n[0], n[2]) || 1;
        const tx = n[2] / tl, tz = -n[0] / tl;
        for (const p of [a, b, c]) {
            if (Math.abs(n[1]) > 0.98) this.vertex(p, n, p[0], -p[2], col);
            else this.vertex(p, n, p[0] * tx + p[2] * tz, p[1], col);
        }
        this.s.idx.push(base, base + 1, base + 2);
    }

    floor(x0, z0, x1, z1, y, color) {
        this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color);
    }

    box(x0, y0, z0, x1, y1, z1, color, { bottom = false, top = true } = {}) {
        this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
        this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
        this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
        this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
        if (top) this.floor(x0, z0, x1, z1, y1, color);
        if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    }

    /** Låda i ett lokalt system f(u, y, w). */
    obox(f, u0, y0, w0, u1, y1, w1, color, { back = true, bottom = true, top = true } = {}) {
        const q = (a, b, c, d) => (f.flip ? this.quad(a, d, c, b, color) : this.quad(a, b, c, d, color));
        q(f(u0, y0, w1), f(u1, y0, w1), f(u1, y1, w1), f(u0, y1, w1));
        if (back) q(f(u1, y0, w0), f(u0, y0, w0), f(u0, y1, w0), f(u1, y1, w0));
        q(f(u1, y0, w1), f(u1, y0, w0), f(u1, y1, w0), f(u1, y1, w1));
        q(f(u0, y0, w0), f(u0, y0, w1), f(u0, y1, w1), f(u0, y1, w0));
        if (top) q(f(u0, y1, w1), f(u1, y1, w1), f(u1, y1, w0), f(u0, y1, w0));
        if (bottom) q(f(u0, y0, w0), f(u1, y0, w0), f(u1, y0, w1), f(u0, y0, w1));
    }

    /** Rektangel i planet w, vänd utåt. */
    rect(f, u0, y0, u1, y1, w, color, uvs = null) {
        if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3) return;
        if (f.flip) this.quad(f(u1, y0, w), f(u0, y0, w), f(u0, y1, w), f(u1, y1, w), color, uvs);
        else this.quad(f(u0, y0, w), f(u1, y0, w), f(u1, y1, w), f(u0, y1, w), color, uvs);
    }

    /** Horisontell yta i ett lokalt system. */
    strip(f, u0, u1, w0, w1, y, color, uvs = null) {
        const a = f(u0, y, w1), b = f(u1, y, w1), c = f(u1, y, w0), d = f(u0, y, w0);
        if (f.flip) this.quad(a, d, c, b, color, uvs && [uvs[0], uvs[3], uvs[2], uvs[1]]);
        else this.quad(a, b, c, d, color, uvs);
    }

    cylinder(x, y0, z, r0, r1, h, color, seg = 8, cap = true) {
        const col = rgb(color);
        const base = this.s.count;
        for (let i = 0; i <= seg; i++) {
            const a = (i / seg) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
            this.vertex([x + cx * r0, y0, z + cz * r0], [cx, 0, cz], (i / seg) * r0 * 6.28, y0, col);
            this.vertex([x + cx * r1, y0 + h, z + cz * r1], [cx, 0, cz], (i / seg) * r0 * 6.28, y0 + h, col);
        }
        for (let i = 0; i < seg; i++) {
            const k = base + i * 2;
            this.s.idx.push(k, k + 1, k + 3, k, k + 3, k + 2);
        }
        if (cap && r1 > 0) {
            const c = this.s.count;
            this.vertex([x, y0 + h, z], [0, 1, 0], x, -z, col);
            for (let i = 0; i <= seg; i++) {
                const a = (i / seg) * Math.PI * 2;
                this.vertex([x + Math.cos(a) * r1, y0 + h, z + Math.sin(a) * r1], [0, 1, 0], x, -z, col);
            }
            for (let i = 0; i < seg; i++) this.s.idx.push(c, c + i + 2, c + i + 1);
        }
    }

    /** Körbana i gatans system. Materialet får läget tvärs och längs för hjulspår och rännsten. */
    road(f, s0, s1, half, y, color, mode = 1) {
        const keep = this.grid;
        const c = [[s0, half], [s1, half], [s1, -half], [s0, -half]];
        if (f.flip) c.reverse();
        const base = this.s.count;
        const col = rgb(color);
        for (const [s, w] of c) {
            this.grid = [w, s, half, mode];
            const p = f(s, y, w);
            this.vertex(p, [0, 1, 0], p[0], -p[2], col);
        }
        this.grid = keep;
        this.s.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    /** Räcke mellan två punkter. */
    railing(a, b, y0, y1, color) {
        const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
        this.sheet([a[0], a[1] + y0, a[2]], [b[0], b[1] + y0, b[2]], [b[0], b[1] + y1, b[2]], [a[0], a[1] + y1, a[2]], color, [[0, 0], [len, 0], [len, 1], [0, 1]]);
    }

    /** Lägger in en färdig Three.js-geometri. */
    geometry(geo, matrix, color = '#ffffff') {
        const col = rgb(color);
        const pos = geo.attributes.position, nor = geo.attributes.normal;
        const nm = new THREE.Matrix3().getNormalMatrix(matrix);
        const p = new THREE.Vector3(), n = new THREE.Vector3();
        const base = this.s.count;
        for (let i = 0; i < pos.count; i++) {
            p.fromBufferAttribute(pos, i).applyMatrix4(matrix);
            n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
            const flat = Math.abs(n.y) > 0.7;
            this.vertex([p.x, p.y, p.z], [n.x, n.y, n.z], flat ? p.x : p.x + p.z, flat ? -p.z : p.y, col);
        }
        if (geo.index) for (let i = 0; i < geo.index.count; i++) this.s.idx.push(base + geo.index.getX(i));
        else for (let i = 0; i < pos.count; i++) this.s.idx.push(base + i);
    }
}

export class MeshBuilder {
    constructor() {
        this.stream = new Stream();
        this.pens = new Map();
    }

    get triangles() {
        return this.stream.idx.length / 3;
    }

    /** Ritverktyg med egna parametrar, se surfaces.js. */
    custom(surf, grid = ZERO, grid2 = ZERO) {
        return new Pen(this.stream, surf, grid, grid2);
    }

    /** Ritverktyg för en yta i surfaces.js. */
    get(key) {
        let pen = this.pens.get(key);
        if (!pen) {
            const surf = SURFACES[key];
            if (!surf) throw new Error(`Okänd yta ${key}`);
            pen = new Pen(this.stream, surf);
            this.pens.set(key, pen);
        }
        return pen;
    }

    /**
     * Fönsterglas med rum bakom. room: 0 bostad, 1 butik, 2 kontor.
     * threshold 0..1 avgör när ljuset tänds; lägre värde tänds tidigare.
     * bars: 0 inga, 1 mittpost, 2 korspost, 3 spröjs.
     */
    glass(f, u0, y0, u1, y1, w, { seed = 0.5, room = 0, threshold = 0.5, bars = 0, frame = '#d8d4cc' } = {}) {
        if (u1 - u0 < 0.05 || y1 - y0 < 0.05) return;
        const pen = new Pen(this.stream, [KIND.GLASS, 0, seed, room], [u1 - u0, y1 - y0, threshold, bars]);
        pen.rect(f, u0, y0, u1, y1, w, frame, UV01);
    }

    /**
     * Fasadyta där fönsterrutnätet ritas i materialet.
     * grid kommer från facadeGrid(). origin är höjden där första våningen börjar.
     * lit lägger till andel tända fönster; clean dämpar slitaget.
     */
    facade(f, u0, y0, u1, y1, color, { wall, grid, origin = y0, left = u0, seed = 0, pattern = 0, lit = 0, w = 0, office = false, clean = false, darkFrame = false }) {
        const code = pattern + (office ? 10 : 0) + (darkFrame ? 20 : 0);
        const pen = new Pen(this.stream, [KIND.FACADE, layerIndex(wall), lit, grid.bays],
            [grid.bay, grid.floorHeight, grid.winW, grid.winH], [grid.sill, Math.abs(seed) % 97, code, clean ? 0.25 : 1]);
        const a = u0 - left - grid.margin, b = u1 - left - grid.margin;
        pen.rect(f, u0, y0, u1, y1, w, color, [[a, y0 - origin], [b, y0 - origin], [b, y1 - origin], [a, y1 - origin]]);
    }

    build() {
        const s = this.stream;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(s.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(s.col, 3));
        g.setAttribute('aSurf', new THREE.Float32BufferAttribute(s.surf, 4));
        g.setAttribute('aGrid', new THREE.Float32BufferAttribute(s.grid, 4));
        g.setAttribute('aGrid2', new THREE.Float32BufferAttribute(s.grid2, 4));
        g.setIndex(s.idx);
        g.computeBoundingSphere();
        g.computeBoundingBox();
        return g;
    }

    mesh(material, { castShadow = true, receiveShadow = true, name = '' } = {}) {
        const m = new THREE.Mesh(this.build(), material);
        m.castShadow = castShadow;
        m.receiveShadow = receiveShadow;
        m.matrixAutoUpdate = false;
        m.name = name;
        return m;
    }
}

/** En MeshBuilder per ruta i ett rutnät, så att det utanför bild sorteras bort. */
export class ChunkedBuilder {
    constructor(size = 100) {
        this.size = size;
        this.chunks = new Map();
    }

    at(x, z) {
        const key = `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
        let b = this.chunks.get(key);
        if (!b) this.chunks.set(key, (b = new MeshBuilder()));
        return b;
    }

    build(material, group = new THREE.Group(), opts = {}) {
        for (const [key, b] of this.chunks) if (b.triangles) group.add(b.mesh(material, { ...opts, name: `${opts.name || 'chunk'}:${key}` }));
        return group;
    }
}

/** Lokalt system: u längs (ux, uz), w längs normalen (nx, nz). */
export function frame(ox, oz, ux, uz, nx, nz, oy = 0) {
    const f = (u, y, w) => [ox + ux * u + nx * w, y + oy, oz + uz * u + nz * w];
    f.flip = -uz * nx + ux * nz < 0;
    f.ux = ux; f.uz = uz; f.nx = nx; f.nz = nz;
    return f;
}

/** Högerhänt system med w längs (nx, nz) och u åt höger sett utifrån. */
export function facing(x, z, nx, nz, y = 0) {
    return frame(x, z, nz, -nx, nx, nz, y);
}
