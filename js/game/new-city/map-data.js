/**
 * Kartdata för staden i verklig skala. 1 enhet = 1 meter, +x öster, +z norr.
 * Samma data driver bild, kollision, vägvisning och karta. Noder har höjd y;
 * City är plant. Ren data utan Three.js.
 */

export const MAP_ID = 'ny';

/**
 * Gatuklasser. halfWidth är halva körbanan inklusive angöring eller parkering,
 * lane är körfältets mitt räknat från gatans mitt, speed i km/h.
 * render är klassen som renderingen använder.
 */
export const ROAD_CLASSES = {
    main: { name: 'Huvudgata', halfWidth: 5.5, sidewalk: 4.5, lane: 1.75, speed: 40, render: 'main' },
    local: { name: 'Lokalgata', halfWidth: 4.5, sidewalk: 2.5, lane: 1.75, speed: 30, render: 'street' },
    alley: { name: 'Gränd', halfWidth: 2.75, sidewalk: 1.5, lane: 1.3, speed: 30, render: 'alley' },
    link: { name: 'Förbindelseväg', halfWidth: 3.5, sidewalk: 2, lane: 1.75, speed: 50, render: 'street' },
    country: { name: 'Förbindelseväg', halfWidth: 3.5, sidewalk: 1.5, lane: 1.75, speed: 60, render: 'rural' },
    bridge: { name: 'Bro', halfWidth: 3.5, sidewalk: 2.5, lane: 1.75, speed: 50, render: 'bridge' },
    gravel: { name: 'Grusväg', halfWidth: 3, sidewalk: 1, lane: 1.4, speed: 30, render: 'rural' }
};

const X = { vasa: -40, west: 45, bridge: 90, east: 135, outer: 220 };
const Z = { quay: 20, mid: 85, city: 165, north: 235 };

// [namn, klass, [[x, z], ...]]. Varje punkt blir en nod och varje bit ett segment.
const STREETS = [
    ['Vasagatan', 'main', [[X.vasa, Z.quay], [X.vasa, Z.mid], [X.vasa, Z.city], [X.vasa, Z.north]]],
    ['Strandgatan', 'main', [[X.vasa, Z.quay], [X.west, Z.quay], [X.bridge, Z.quay], [X.east, Z.quay], [X.outer, Z.quay]]],
    ['Mellangatan', 'local', [[X.vasa, Z.mid], [X.west, Z.mid], [X.east, Z.mid], [X.outer, Z.mid]]],
    ['Citygatan', 'main', [[-100, Z.city], [X.vasa, Z.city], [X.west, Z.city], [X.east, Z.city], [X.outer, Z.city]]],
    ['Norrgatan', 'local', [[X.vasa, Z.north], [X.west, Z.north], [X.east, Z.north], [X.outer, Z.north]]],
    ['Tvärgata väst', 'local', [[X.west, Z.quay], [X.west, Z.mid], [X.west, Z.city], [X.west, Z.north]]],
    ['Tvärgata öst', 'main', [[X.east, Z.quay], [X.east, Z.mid], [X.east, Z.city], [X.east, Z.north], [X.east, 300]]],
    ['Östra gatan', 'local', [[X.outer, Z.quay], [X.outer, Z.mid], [X.outer, Z.city], [X.outer, Z.north]]],
    // Österut till hamnen.
    ['Hamnvägen', 'link', [[X.outer, Z.city], [370, Z.city], [430, Z.city]]],
    ['Kajvägen', 'local', [[430, Z.city], [430, 80], [370, 80], [370, Z.city]]],
    // Norrut till Solbacken.
    ['Norrleden', 'country', [[X.east, 300], [X.east, 390]]],
    ['Solbacksvägen', 'gravel', [[X.east, 390], [X.east, 425], [90, 425], [90, 390], [X.east, 390]]],
    // Söderut över Gamla stan till Södermalm.
    ['Söderbron', 'bridge', [[X.bridge, Z.quay], [X.bridge, -50]]],
    ['Skeppskajen', 'local', [[X.bridge, -50], [150, -50], [150, -100], [150, -150], [110, -150]]],
    ['Gränden', 'alley', [[150, -100], [112, -100]]],
    ['Slussbron', 'bridge', [[110, -150], [110, -240]]],
    ['Södergatan', 'main', [[110, -240], [-50, -240], [-50, -300], [110, -300], [110, -240]]],
    // Västerut över spåren till Kungsholmen och Flygstråket.
    ['Spårbron', 'bridge', [[-100, Z.city], [-190, Z.city]]],
    ['Kungsbron', 'bridge', [[-190, Z.city], [-300, Z.city]]],
    ['Kungsholmsgatan', 'link', [[-300, Z.city], [-520, Z.city]]],
    ['Västerbron', 'bridge', [[-520, Z.city], [-600, Z.city]]],
    ['Flygfältsvägen', 'country', [[-600, Z.city], [-650, Z.city], [-710, Z.city], [-710, 125], [-650, 125], [-650, Z.city]]]
];

const nodes = {};
const segments = [];
const nodeAt = ([x, z]) => {
    const id = `n${x}_${z}`;
    nodes[id] ||= { id, x, z, y: 0 };
    return id;
};
for (const [name, cls, pts] of STREETS) {
    for (let i = 1; i < pts.length; i++) segments.push({ id: `s${segments.length}`, a: nodeAt(pts[i - 1]), b: nodeAt(pts[i]), name, cls });
}
export const NODES = nodes;
export const SEGMENTS = segments;

/** Signalerade korsningar i City, för trafiken längre fram. */
export const SIGNALS = [[X.vasa, Z.city], [X.east, Z.city]].map(([x, z]) => `n${x}_${z}`);

const rect = (x0, z0, x1, z1, extra = {}) => ({ x0, z0, x1, z1, ...extra });

/** Land. Senare ytor skriver över tidigare. ground är en marktyp i renderingen. */
export const LAND = [
    rect(-200, 4, 330, 300, { id: 'norrmalm', name: 'Norrmalm', ground: 'concrete' }),
    rect(-200, 300, 330, 560, { id: 'solbacken', name: 'Solbacken', ground: 'grass' }),
    rect(330, 66, 500, 230, { id: 'hamnen', name: 'Hamnen', ground: 'asphalt' }),
    rect(20, -160, 160, -40, { id: 'gamla-stan', name: 'Gamla stan', ground: 'cobble' }),
    rect(-180, -420, 240, -212, { id: 'sodermalm', name: 'Södermalm', ground: 'concrete' }),
    rect(-530, 90, -290, 260, { id: 'kungsholmen', name: 'Kungsholmen', ground: 'concrete' }),
    rect(-800, 70, -590, 280, { id: 'flygstraket', name: 'Flygstråket', ground: 'grass' }),
    rect(52, 30, 125, 78, { id: 'parken', name: 'Parken', ground: 'park' }),
    rect(-70, 90, -50, 155, { id: 'centralplan', name: 'Centralplan', ground: 'pavement' }),
    rect(-108, 4, 330, 10, { id: 'kajen', name: 'Kajen', ground: 'pavement' }),
    rect(-170, 4, -112, 560, { id: 'sparomradet', name: 'Spårområdet', ground: 'gravel' })
];

/** Spårområdet väster om stationen. Spårbron går över det på z = 165. */
export const RAILWAY = rect(-170, -420, -112, 560, { tracks: [-160, -150, -132, -122] });

export const BOUNDS = rect(-820, -460, 520, 580);

/** Kvarter. kind styr hur kvarteret fylls. Måtten följer gaturummens ytterkant. */
const block = (id, kind, x0, z0, x1, z1, extra) => rect(x0, z0, x1, z1, { id, kind, ...extra });
export const BLOCKS = [
    block('hotellkvarteret', 'hotel', -30, 175, 38, 228),
    block('kontorskvarteret', 'station', -30, 92, 38, 155),
    block('strandkvarteret', 'stone', -30, 30, 38, 78),
    block('stenstaden', 'stone', 52, 175, 125, 228),
    block('citykvarteret', 'office', 52, 92, 125, 155),
    block('parken', 'park', 52, 30, 125, 78),
    block('bostadskvarteret', 'housing', 145, 175, 213, 228),
    block('ostrakontoren', 'office', 145, 92, 213, 155),
    block('ostrastranden', 'stone', 145, 30, 213, 78),
    // Bebyggd kant i norr och öster.
    block('norrkant-1', 'stone', -30, 242, 125, 258, { edge: 'south' }),
    block('norrkant-2', 'housing', 145, 242, 227, 258, { edge: 'south' }),
    block('ostkant-1', 'stone', 227, 60, 243, 155, { edge: 'west' }),
    block('ostkant-2', 'housing', 227, 175, 243, 240, { edge: 'west' }),
    // Norr om stationen.
    block('stationskanten', 'hotel', -104, 175, -50, 235, { edge: 'south-east' })
];

export const STATION = rect(-108, 95, -70, 150, { height: 18 });
/** Klocktornet står i stationens norra hörn intill Citygatan och syns från starten. */
export const CLOCK_TOWER = rect(-80, 144, -70, 154, { height: 46 });
export const PALACE = rect(36, -100, 100, -60, { height: 22 });

/** Enkla volymer utanför City tills spelplatserna byggs. */
export const OUTER_VOLUMES = [
    // Gamla stan
    rect(30, -140, 100, -110, { height: 14, style: 'oldtown' }),
    rect(110, -140, 140, -106, { height: 14, style: 'oldtown' }),
    rect(110, -94, 140, -60, { height: 14, style: 'oldtown' }),
    // Södermalm: Ragnars trähus vägg i vägg med Kärrtomten.
    rect(30, -262, 42, -251, { height: 6.4, style: 'wood', id: 'ragnars-hus' }),
    rect(-36, -270, 8, -251, { height: 17, style: 'classic' }),
    rect(56, -270, 98, -251, { height: 17, style: 'classic' }),
    rect(-90, -229, 90, -216, { height: 17, style: 'classic' }),
    rect(-90, -290, -62, -250, { height: 17, style: 'classic' }),
    rect(122, -300, 150, -230, { height: 17, style: 'classic' }),
    // Hamnen
    rect(380, 92, 420, 150, { height: 10, style: 'brick' }),
    rect(350, 180, 480, 210, { height: 10, style: 'brick' }),
    // Solbacken
    rect(150, 400, 162, 410, { height: 6.4, style: 'wood' }),
    rect(150, 440, 162, 450, { height: 6.4, style: 'wood' }),
    rect(72, 436, 84, 446, { height: 6.4, style: 'wood' }),
    // Kungsholmen
    rect(-480, 172, -414, 190, { height: 17, style: 'brick' }),
    rect(-386, 172, -320, 190, { height: 17, style: 'brick' }),
    rect(-490, 140, -320, 158, { height: 17, style: 'classic' })
];

// Utanför Citylägets räckvidd, med stängslet snett fram och klocktornet rakt fram.
export const START = { x: 118, z: 166.75, heading: -Math.PI / 2 };

const N = 0, E = Math.PI / 2, S = Math.PI, W = -Math.PI / 2;

/**
 * Platser med angöringsficka. Nycklarna är manusets plotId och landmarkId.
 * bay är där bilen stannar, lot är tomtens yta och front pekar från tomten mot gatan.
 */
export const PLACES = {
    citylaget: { kind: 'plot', name: 'Cityläget', bay: { x: 90, z: 160.6, heading: E }, lot: rect(65, 113, 115, 151), front: [0, 1] },
    hamnlaget: { kind: 'plot', name: 'Hamnläget', bay: { x: 433.3, z: 110, heading: S }, lot: rect(439, 90, 479, 130), front: [-1, 0] },
    solbacken: { kind: 'plot', name: 'Solbacken', bay: { x: 112, z: 426.6, heading: W }, lot: rect(98, 431, 126, 455), front: [0, -1] },
    karrtomten: { kind: 'plot', name: 'Kärrtomten', bay: { x: 20, z: -244.4, heading: W }, lot: rect(10, -270, 30, -251), front: [0, 1] },
    tegelkanten: { kind: 'plot', name: 'Tegelkanten', bay: { x: -400, z: 167, heading: W }, lot: rect(-412, 172, -388, 194), front: [0, -1] },
    flygstraket: { kind: 'plot', name: 'Flygstråket', bay: { x: -680, z: 167, heading: W }, lot: rect(-700, 173, -660, 205), front: [0, -1] },
    centralplan: { kind: 'landmark', name: 'Centralplan', bay: { x: -44.4, z: 120, heading: N }, at: { x: -60, z: 122 } },
    centralstationen: { kind: 'landmark', name: 'Centralstationen', bay: { x: -44.4, z: 142, heading: N }, at: { x: -89, z: 122 } },
    vasagatan: { kind: 'landmark', name: 'Vasagatan', bay: { x: -35.6, z: 200, heading: S }, at: { x: -40, z: 200 } },
    'gamla-stan': { kind: 'landmark', name: 'Gamla stan', bay: { x: 146.7, z: -88, heading: S }, at: { x: 125, z: -100 } },
    'kungliga-slottet': { kind: 'landmark', name: 'Kungliga slottet', bay: { x: 115, z: -53.3, heading: E }, at: { x: 68, z: -80 } }
};

/** Mätsträckan: start, Centralplan, Hamnläget, Cityläget. */
export const MEASURE_ROUTE = ['centralplan', 'hamnlaget', 'citylaget'];
