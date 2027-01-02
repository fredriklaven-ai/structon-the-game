/**
 * Exakt uppdelning av axelparallella rektanglar. Alla kanter blir rutgränser,
 * så ytorna möts utan glipor eller överlapp. Ren logik utan Three.js.
 */

const uniq = (list) => [...new Set(list.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);

/**
 * layers: [{ x0, z0, x1, z1, value }]. Senare lager vinner om inte pick anges.
 * Returnerar ett rutnät med ett värde per cell (null = tomt).
 */
export function rasterize(layers, pick = (prev, next) => next) {
    const xs = uniq(layers.flatMap((l) => [l.x0, l.x1])), zs = uniq(layers.flatMap((l) => [l.z0, l.z1]));
    const xi = new Map(xs.map((v, i) => [v, i])), zi = new Map(zs.map((v, i) => [v, i]));
    const r = (v) => Math.round(v * 1000) / 1000;
    const nx = Math.max(0, xs.length - 1), nz = Math.max(0, zs.length - 1);
    const cells = new Array(nx * nz).fill(null);
    for (const l of layers) {
        const i0 = xi.get(r(l.x0)), i1 = xi.get(r(l.x1)), k0 = zi.get(r(l.z0)), k1 = zi.get(r(l.z1));
        for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) cells[k * nx + i] = pick(cells[k * nx + i], l.value);
    }
    const at = (i, k) => (i < 0 || k < 0 || i >= nx || k >= nz ? null : cells[k * nx + i]);
    const find = (arr, v) => {
        let lo = 0, hi = arr.length - 1;
        if (v < arr[0] || v >= arr[hi]) return -1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m; else hi = m; }
        return lo;
    };
    return { xs, zs, nx, nz, at, valueAt: (x, z) => at(find(xs, x), find(zs, z)) };
}

/** Slår ihop grannceller med samma nyckel till så få rektanglar som möjligt. */
export function mergeCells(g, key = (v) => v, maxSize = Infinity) {
    const used = new Uint8Array(g.nx * g.nz), out = [];
    for (let k = 0; k < g.nz; k++) {
        for (let i = 0; i < g.nx; i++) {
            const v = g.at(i, k);
            if (v == null || used[k * g.nx + i]) continue;
            const id = key(v);
            if (id == null) continue;
            const same = (a, b) => { const o = g.at(a, b); return o != null && !used[b * g.nx + a] && key(o) === id; };
            let w = 1, h = 1;
            while (i + w < g.nx && same(i + w, k) && g.xs[i + w + 1] - g.xs[i] <= maxSize) w++;
            grow: while (k + h < g.nz && g.zs[k + h + 1] - g.zs[k] <= maxSize) {
                for (let a = 0; a < w; a++) if (!same(i + a, k + h)) break grow;
                h++;
            }
            for (let b = 0; b < h; b++) used.fill(1, (k + b) * g.nx + i, (k + b) * g.nx + i + w);
            out.push({ x0: g.xs[i], x1: g.xs[i + w], z0: g.zs[k], z1: g.zs[k + h], key: id, value: v });
        }
    }
    return out;
}

/**
 * Kanter där test(inne, ute) gäller, sammanslagna till raka sträckor.
 * (nx, nz) pekar ut från den inre cellen.
 */
export function edges(g, test) {
    const out = [];
    const scan = (n, m, get, emit) => {
        for (let line = 0; line <= n; line++) {
            for (const dir of [1, -1]) {
                let start = -1, val = null;
                for (let j = 0; j <= m; j++) {
                    const a = dir > 0 ? get(line - 1, j) : get(line, j), b = dir > 0 ? get(line, j) : get(line - 1, j);
                    const on = j < m && a != null && test(a, b);
                    if (on && start < 0) { start = j; val = a; }
                    if (!on && start >= 0) { emit(line, start, j, dir, val); start = -1; }
                }
            }
        }
    };
    scan(g.nx, g.nz, (i, k) => g.at(i, k), (i, a, b, d, value) => out.push({ x1: g.xs[i], z1: g.zs[a], x2: g.xs[i], z2: g.zs[b], nx: d, nz: 0, value }));
    scan(g.nz, g.nx, (k, i) => g.at(i, k), (k, a, b, d, value) => out.push({ x1: g.xs[a], z1: g.zs[k], x2: g.xs[b], z2: g.zs[k], nx: 0, nz: d, value }));
    return out;
}

/** Rektangel kring ett axelparallellt vägsegment. */
export function roadRect(r, half, ext0 = 0, ext1 = 0) {
    const ax = r.x1 - r.ux * ext0, az = r.z1 - r.uz * ext0, bx = r.x2 + r.ux * ext1, bz = r.z2 + r.uz * ext1;
    const px = Math.abs(r.uz) * half, pz = Math.abs(r.ux) * half;
    return { x0: Math.min(ax, bx) - px, x1: Math.max(ax, bx) + px, z0: Math.min(az, bz) - pz, z1: Math.max(az, bz) + pz };
}
