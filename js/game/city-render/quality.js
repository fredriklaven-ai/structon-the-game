/**
 * Kvalitetsnivåer för 3D-staden. Ren logik utan Three.js så att den kan testas.
 */

export const QUALITY_ORDER = ['low', 'medium', 'high'];
export const QUALITY_STORAGE_KEY = 'structon.graphicsQuality';

// Budgeten följer designdokumentets prestandaavsnitt. vehicles och pedestrians
// är tak för kommande trafik och gående.
export const QUALITY_LEVELS = {
    low: {
        id: 'low',
        label: 'Låg',
        targetFps: 30,
        minFps: 24,
        budget: { drawCalls: 150, triangles: 300000 },
        pixelRatio: 1,
        shadowMapSize: 0,
        shadowRange: 0,
        bakedShadows: true,
        post: false,
        msaa: 0,
        ao: false,
        bloom: false,
        surfaceMaps: false,
        anisotropy: 2,
        lod: [35, 110],
        viewDistance: 150,
        cloudOctaves: 3,
        treeDensity: 0.5,
        rainDrops: 600,
        headlights: false,
        vehicles: 8,
        pedestrians: 12
    },
    medium: {
        id: 'medium',
        label: 'Mellan',
        targetFps: 60,
        minFps: 40,
        budget: { drawCalls: 300, triangles: 800000 },
        pixelRatio: 1.5,
        shadowMapSize: 2048,
        shadowRange: 60,
        bakedShadows: false,
        post: true,
        msaa: 0,
        ao: false,
        bloom: false,
        surfaceMaps: true,
        anisotropy: 4,
        lod: [60, 200],
        viewDistance: 250,
        cloudOctaves: 4,
        treeDensity: 0.8,
        rainDrops: 1500,
        headlights: false,
        vehicles: 20,
        pedestrians: 40
    },
    high: {
        id: 'high',
        label: 'Hög',
        targetFps: 60,
        minFps: 45,
        budget: { drawCalls: 500, triangles: 1500000 },
        pixelRatio: 2,
        shadowMapSize: 2048,
        shadowRange: 70,
        bakedShadows: false,
        post: true,
        msaa: 4,
        ao: true,
        bloom: true,
        surfaceMaps: true,
        anisotropy: 8,
        lod: [60, 200],
        viewDistance: 400,
        cloudOctaves: 5,
        treeDensity: 1,
        rainDrops: 3000,
        headlights: true,
        vehicles: 32,
        pedestrians: 70
    }
};

/** 0 = full detalj, 1 = förenklad, 2 = låda med fasadmönster. */
export function lodLevel(distance, q) {
    if (distance < q.lod[0]) return 0;
    return distance < q.lod[1] ? 1 : 2;
}

export function withinBudget(stats, q) {
    return stats.drawCalls <= q.budget.drawCalls && stats.triangles <= q.budget.triangles;
}

export function isQuality(id) {
    return QUALITY_ORDER.includes(id);
}

export function nextQuality(id) {
    const index = QUALITY_ORDER.indexOf(id);
    return QUALITY_ORDER[(index + 1) % QUALITY_ORDER.length];
}

export function lowerQuality(id) {
    const index = QUALITY_ORDER.indexOf(id);
    return index > 0 ? QUALITY_ORDER[index - 1] : null;
}

/** Gissar en rimlig startnivå utifrån grafikkort och enhet. */
export function detectQuality({ gpu = '', mobile = false, cores = 8, memory = 8, maxTextureSize = 8192 } = {}) {
    const name = String(gpu).toLowerCase();
    if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(name)) return 'low';
    if (maxTextureSize < 4096 || memory <= 2) return 'low';
    if (mobile) return /apple|adreno.*(7|8)\d\d|immortalis/.test(name) && memory >= 4 ? 'medium' : 'low';
    if (/nvidia|geforce|rtx|radeon rx|radeon pro|apple m\d/.test(name)) return 'high';
    if (cores <= 2) return 'low';
    return 'medium';
}

/** Adressens ?quality= går före sparat val, som går före automatisk nivå. */
export function resolveQuality({ search = '', stored = null, device = {} } = {}) {
    const fromUrl = new URLSearchParams(search).get('quality');
    if (isQuality(fromUrl)) return { id: fromUrl, auto: false };
    if (isQuality(stored)) return { id: stored, auto: false };
    return { id: detectQuality(device), auto: true };
}

/** Sänker nivån ett steg när bildfrekvensen varit låg en stund. */
export class FrameBudget {
    constructor({ minFps = 26, window = 4, warmup = 3 } = {}) {
        this.minFps = minFps;
        this.window = window;
        this.warmup = warmup;
        this.reset();
    }

    reset() {
        this.elapsed = 0;
        this.frames = 0;
        this.waited = 0;
    }

    /** Returnerar true när nivån bör sänkas. */
    sample(dt) {
        // Långa uppehåll kommer från flikbyten eller menyer och räknas inte.
        if (!(dt > 0) || dt > 1) return false;
        if (this.waited < this.warmup) {
            this.waited += dt;
            return false;
        }
        this.elapsed += dt;
        this.frames += 1;
        if (this.elapsed < this.window) return false;
        const fps = this.frames / this.elapsed;
        this.reset();
        return fps < this.minFps;
    }
}
