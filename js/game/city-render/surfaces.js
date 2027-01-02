/**
 * Yttyper i stadens gemensamma material. Alla fasta ytor delar ett material
 * med texturerna i en texturarray, så ett helt kvarter ritas i ett anrop.
 */

export const KIND = {
    WALL: 0, GROUND: 1, ASPHALT: 2, GRASS: 3, PAINT: 4, GLASS: 5,
    FACADE: 6, GLOW: 7, LAMP: 8, SIGN: 9, MARKING: 10, RAILING: 11, ROOF: 12, DECAL: 13, LEAVES: 14, FAR: 15
};

// Ordningen är lagret i texturarrayen. scale = meter per upprepning.
// gain och rough läggs på i materialet. fallback syns tills texturen laddats.
export const LAYERS = [
    { id: 'asphalt', scale: 5, gain: [0.5, 0.51, 0.54], rough: 1, fallback: [70, 71, 74] },
    { id: 'pavement', scale: 1.05, gain: [1, 1, 1], rough: 1, fallback: [180, 180, 180] },
    { id: 'cobble', scale: 2.4, gain: [1, 1, 1], rough: 1, fallback: [158, 158, 158] },
    { id: 'granite', scale: 2.4, gain: [1.5, 1.5, 1.5], rough: 0.95, fallback: [200, 200, 200] },
    { id: 'brick', scale: 3, gain: [0.8, 0.85, 0.9], rough: 1, desat: 0.35, fallback: [120, 80, 66] },
    { id: 'plaster', scale: 3.5, gain: [1.3, 1.3, 1.3], rough: 1, fallback: [235, 235, 235] },
    { id: 'concrete', scale: 3.5, gain: [1.4, 1.4, 1.4], rough: 1, fallback: [225, 225, 225] },
    { id: 'stone', scale: 2.2, gain: [1.35, 1.35, 1.35], rough: 1, fallback: [215, 215, 215] },
    { id: 'rooftile', scale: 4, gain: [1.8, 1.8, 1.8], rough: 0.9, fallback: [220, 220, 220] },
    { id: 'roofmetal', scale: 3, gain: [1.8, 1.8, 1.8], rough: 0.6, fallback: [220, 220, 220] },
    { id: 'grass', scale: 4, gain: [0.6, 0.72, 0.5], rough: 1, desat: 0.15, fallback: [80, 88, 50] },
    { id: 'gravel', scale: 3, gain: [0.75, 0.7, 0.64], rough: 1, fallback: [130, 124, 116] },
    { id: 'wood', scale: 2, gain: [1, 1, 1], rough: 0.9, fallback: [220, 220, 220], generated: true }
];

const layer = (id) => LAYERS.findIndex((l) => l.id === id);

/**
 * Nyckel -> [kind, layer, p0, p1]. PAINT: p0 råhet, p1 metall. GROUND och ROOF:
 * p0 hur mycket väta som fastnar respektive metall. GLOW och LAMP: p0 styrka.
 */
export const SURFACES = {
    asphalt: [KIND.ASPHALT, layer('asphalt'), 0, 0],
    pavement: [KIND.GROUND, layer('pavement'), 0.6, 0],
    cobble: [KIND.GROUND, layer('cobble'), 0.9, 0],
    gravel: [KIND.GROUND, layer('gravel'), 0.2, 0],
    yard: [KIND.GROUND, layer('concrete'), 0.6, 0],
    grass: [KIND.GRASS, layer('grass'), 0, 0],
    granite: [KIND.WALL, layer('granite'), 0, 0],
    brick: [KIND.WALL, layer('brick'), 0, 0],
    plaster: [KIND.WALL, layer('plaster'), 0, 0],
    concrete: [KIND.WALL, layer('concrete'), 0, 0],
    stone: [KIND.WALL, layer('stone'), 0, 0],
    wood: [KIND.WALL, layer('wood'), 0, 0],
    rooftile: [KIND.ROOF, layer('rooftile'), 0, 0],
    roofmetal: [KIND.ROOF, layer('roofmetal'), 0.3, 0],
    roofdeck: [KIND.ROOF, layer('gravel'), 0, 0],
    paint: [KIND.PAINT, 0, 0.6, 0],
    matte: [KIND.PAINT, 0, 0.92, 0],
    gloss: [KIND.PAINT, 0, 0.3, 0.2],
    metal: [KIND.PAINT, 0, 0.45, 0.6],
    chrome: [KIND.PAINT, 0, 0.2, 1],
    darkglass: [KIND.PAINT, 0, 0.06, 0.5],
    glow: [KIND.GLOW, 0, 2.2, 0],
    lamp: [KIND.LAMP, 0, 6, 0],
    sign: [KIND.SIGN, 0, 1, 0],
    roadsign: [KIND.SIGN, 0, 0.1, 0],
    marking: [KIND.MARKING, 0, 0, 0],
    railing: [KIND.RAILING, 0, 0, 0],
    fence: [KIND.RAILING, 0, 1, 0],
    bark: [KIND.PAINT, 0, 0.95, 0],
    manhole: [KIND.DECAL, 0, 0, 0],
    grate: [KIND.DECAL, 0, 1, 0],
    leaves: [KIND.LEAVES, 0, 0, 0],
    far: [KIND.FAR, 0, 0, 0]
};

export function layerIndex(id) {
    return Math.max(0, layer(id));
}
