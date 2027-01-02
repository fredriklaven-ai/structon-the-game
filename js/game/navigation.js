/**
 * Vägvisning till en vald tomt i körläget.
 * Räknar kortaste väg längs gatorna, följer bilen längs rutten
 * och beskriver nästa sväng. Rena regler utan DOM och WebGL.
 *
 * Kursen följer city.js: ökad kurs är en högersväng.
 */

import { NEW_CITY } from './new-city/adapter.js';
import { ROUTE_TUNING, goalSide as baySide, goalSiteOnNewMap } from './drive-hud/places.js';
import { PLOT_REACH, ROADS, ROAD_HALF_WIDTH, canDriveTo, nearestPlot, onRoad, nearestPointOnRoad, plotSite } from './city.js';

/** Hur långt från rutten bilen får komma innan en ny väg räknas fram. */
export const OFF_ROUTE_LIMIT = 10;
const TURN_ANGLE = 0.5;
const UTURN_ANGLE = 2.3;
const ALIGN_ANGLE = 1.0;
/** Extra kostnad i meter, så att rutten väljer färre svängar och ogärna en U-sväng. */
const TURN_COST = NEW_CITY ? ROUTE_TUNING.turnCost : 14;
const UTURN_COST = NEW_CITY ? ROUTE_TUNING.uturnCost : 14;

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const asSegment = (a, b) => ({ x1: a.x, z1: a.z, x2: b.x, z2: b.z });

export function angleDelta(from, to) {
    let value = (to - from) % (Math.PI * 2);
    if (value > Math.PI) value -= Math.PI * 2;
    if (value < -Math.PI) value += Math.PI * 2;
    return value;
}

function crossing(a, b) {
    const rx = a.x2 - a.x1;
    const rz = a.z2 - a.z1;
    const sx = b.x2 - b.x1;
    const sz = b.z2 - b.z1;
    const denom = rx * sz - rz * sx;
    if (Math.abs(denom) < 1e-8) return null;
    const t = ((b.x1 - a.x1) * sz - (b.z1 - a.z1) * sx) / denom;
    const u = ((b.x1 - a.x1) * rz - (b.z1 - a.z1) * rx) / denom;
    if (t < -0.001 || t > 1.001 || u < -0.001 || u > 1.001) return null;
    return { x: a.x1 + t * rx, z: a.z1 + t * rz };
}

function buildNetwork(roads) {
    const nodes = [];
    const edges = [];
    const ids = new Map();
    const seen = new Set();
    const nodeAt = (x, z) => {
        const key = `${x.toFixed(2)},${z.toFixed(2)}`;
        if (!ids.has(key)) {
            ids.set(key, nodes.length);
            nodes.push({ x, z, links: [] });
        }
        return ids.get(key);
    };
    roads.forEach((road, i) => {
        const stops = [{ x: road.x1, z: road.z1, t: 0 }, { x: road.x2, z: road.z2, t: 1 }];
        roads.forEach((other, j) => {
            const hit = i === j ? null : crossing(road, other);
            if (hit) stops.push({ ...hit, t: nearestPointOnRoad(hit.x, hit.z, road).t });
        });
        stops.sort((p, q) => p.t - q.t);
        for (let k = 1; k < stops.length; k++) {
            const a = nodeAt(stops[k - 1].x, stops[k - 1].z);
            const b = nodeAt(stops[k].x, stops[k].z);
            const key = a < b ? `${a}-${b}` : `${b}-${a}`;
            if (a === b || seen.has(key)) continue;
            seen.add(key);
            const length = dist(nodes[a], nodes[b]);
            const edge = { a, b, length, segment: asSegment(nodes[a], nodes[b]), heading: bearing(nodes[a], nodes[b]) };
            edges.push(edge);
            nodes[a].links.push({ to: b, edge, heading: edge.heading });
            nodes[b].links.push({ to: a, edge, heading: edge.heading + Math.PI });
        }
    });
    return { nodes, edges };
}

/**
 * Vid Centralplan ligger två gator så tätt att körbanorna går ihop.
 * En gata som slutar där kopplas rakt fram till grannkörbanan i vägvisningen.
 */
function withJoins(roads) {
    const joins = [];
    for (const road of roads) {
        for (const [x, z, ox, oz] of [[road.x1, road.z1, road.x2, road.z2], [road.x2, road.z2, road.x1, road.z1]]) {
            const len = Math.hypot(x - ox, z - oz) || 1;
            const reach = ROAD_HALF_WIDTH * 1.4;
            const probe = { x1: x, z1: z, x2: x + ((x - ox) / len) * reach, z2: z + ((z - oz) / len) * reach };
            let hit = null;
            for (const other of roads) {
                if (other === road) continue;
                const c = crossing(probe, other);
                if (!c || Math.hypot(c.x - x, c.z - z) < 0.5) continue;
                if (!hit || Math.hypot(c.x - x, c.z - z) < Math.hypot(hit.x - x, hit.z - z)) hit = c;
            }
            if (hit) joins.push({ x1: x, z1: z, x2: hit.x, z2: hit.z });
        }
    }
    return [...roads, ...joins];
}

const NETWORK = buildNetwork(NEW_CITY ? ROADS : withJoins(ROADS));

function snap(edge, x, z) {
    const p = nearestPointOnRoad(x, z, edge.segment);
    return { edge, x: p.x, z: p.z, along: p.t * edge.length, offset: Math.hypot(p.x - x, p.z - z) };
}

function snapToNetwork(x, z) {
    let best = null;
    for (const edge of NETWORK.edges) {
        const hit = snap(edge, x, z);
        if (!best || hit.offset < best.offset - 1e-6) best = hit;
    }
    return best;
}

/** Platser på gatan där bilen står tillräckligt nära tomten. */
function approaches(site) {
    const closest = snapToNetwork(site.x, site.z);
    return NETWORK.edges
        .map((edge) => snap(edge, site.x, site.z))
        .filter((hit) => hit.offset <= closest.offset + 0.5);
}

function connectorIsClear(from, to) {
    const steps = Math.ceil(dist(from, to));
    for (let i = 1; i < steps; i++) {
        const t = i / steps;
        if (!canDriveTo(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)) return false;
    }
    return true;
}

/** Där rutten kan börja. Från en tomt får bilen välja vilken gata den kör ut på. */
function departures(from) {
    const closest = snapToNetwork(from.x, from.z);
    if (closest.offset <= ROAD_HALF_WIDTH) return [closest];
    const found = NETWORK.edges
        .map((edge) => snap(edge, from.x, from.z))
        .filter((hit) => hit.offset <= Math.min(PLOT_REACH, closest.offset + 4) && connectorIsClear(from, hit));
    return found.length ? found : [closest];
}

function turnCost(fromHeading, toHeading) {
    if (!Number.isFinite(fromHeading)) return 0;
    const delta = Math.abs(angleDelta(fromHeading, toHeading));
    if (delta > UTURN_ANGLE) return UTURN_COST;
    return delta >= TURN_ANGLE ? TURN_COST : 0;
}

/** Tar bort dubbletter och punkter mitt på en raksträcka. */
export function simplifyRoute(points) {
    const out = [];
    for (const point of points) {
        const last = out[out.length - 1];
        if (last && dist(last, point) < 0.3) continue;
        if (out.length >= 2) {
            const before = out[out.length - 2];
            if (Math.abs(angleDelta(bearing(before, last), bearing(last, point))) < 0.05) out.pop();
        }
        out.push({ x: point.x, z: point.z });
    }
    return out;
}

function measure(points) {
    const cumulative = [0];
    for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + dist(points[i - 1], points[i]));
    return cumulative;
}

/**
 * Kortaste väg längs gatorna från bilen till en punkt på gatan vid tomten.
 * Start och mål läggs in mitt på sin gatusträcka, så rutten vänder inte i onödan.
 */
/** Målet är ett tomt-id eller en valfri plats { id, name, x, z, radius }. */
const isPlace = (goal) => !!goal && typeof goal === 'object';
const goalSite = (goal) => (NEW_CITY ? goalSiteOnNewMap(goal) : isPlace(goal) ? goal : plotSite(goal));
const goalReach = (goal) => (isPlace(goal) ? (goal.radius || 10) : NEW_CITY ? ROUTE_TUNING.reach : PLOT_REACH);

export function findRoute(from, plotId) {
    const site = goalSite(plotId);
    if (!site || !from) return null;
    const { nodes } = NETWORK;
    const goals = approaches(site);
    let best = null;
    const consider = (total, start, goal, state) => {
        if (!best || total < best.total - 1e-6) best = { total, start, goal, state };
    };

    // Sökningen minns körriktningen in i varje korsning, så svängar kan kosta.
    const open = [];
    const settled = new Map();
    const reach = (state) => {
        const key = `${state.node}|${Math.round(angleDelta(0, state.heading) * 20)}`;
        const known = settled.get(key);
        if (known && known.total <= state.total) return;
        settled.set(key, state);
        open.push(state);
    };

    for (const start of departures(from)) {
        const onStreet = start.offset <= ROAD_HALF_WIDTH;
        const lead = onStreet ? 0 : start.offset;
        const entry = onStreet ? from.heading : bearing(from, start);
        const forward = start.edge.heading;
        const backward = forward + Math.PI;
        for (const goal of goals) {
            if (goal.edge !== start.edge) continue;
            const span = goal.along - start.along;
            const extra = Math.abs(span) > 1 ? turnCost(entry, span > 0 ? forward : backward) : 0;
            consider(lead + Math.abs(span) + extra, start, goal, null);
        }
        for (const [node, span, heading] of [[start.edge.a, start.along, backward], [start.edge.b, start.edge.length - start.along, forward]]) {
            if (span < 0.5) reach({ node, total: lead + span, heading: Number.isFinite(entry) ? entry : heading, start, prev: null });
            else reach({ node, total: lead + span + turnCost(entry, heading), heading, start, prev: null });
        }
    }

    while (open.length) {
        let pick = 0;
        for (let i = 1; i < open.length; i++) if (open[i].total < open[pick].total) pick = i;
        const state = open.splice(pick, 1)[0];
        if (best && state.total >= best.total) break;
        for (const goal of goals) {
            let span = -1;
            let heading = 0;
            if (goal.edge.a === state.node) [span, heading] = [goal.along, goal.edge.heading];
            else if (goal.edge.b === state.node) [span, heading] = [goal.edge.length - goal.along, goal.edge.heading + Math.PI];
            if (span < 0) continue;
            consider(state.total + span + (span > 0.5 ? turnCost(state.heading, heading) : 0), state.start, goal, state);
        }
        for (const link of nodes[state.node].links) {
            if (Math.abs(angleDelta(state.heading, link.heading)) > 3 && state.prev) continue;
            reach({
                node: link.to,
                total: state.total + link.edge.length + turnCost(state.heading, link.heading),
                heading: link.heading,
                start: state.start,
                prev: state
            });
        }
    }
    if (!best) return null;

    const middle = [];
    for (let at = best.state; at; at = at.prev) middle.unshift(nodes[at.node]);
    const raw = [...(best.start.offset > ROAD_HALF_WIDTH ? [from] : []), best.start, ...middle, best.goal];
    const points = simplifyRoute(raw);
    const cumulative = measure(points);
    const length = cumulative[cumulative.length - 1];

    // Sträckan fram till där bilen når tomten.
    let arrival = length;
    for (let s = length; s >= 0; s -= 0.5) {
        if (dist(pointAlong({ points, cumulative }, s), site) > goalReach(plotId)) break;
        arrival = s;
    }

    const turns = [];
    for (let i = 1; i < points.length - 1; i++) {
        const delta = angleDelta(bearing(points[i - 1], points[i]), bearing(points[i], points[i + 1]));
        if (Math.abs(delta) >= TURN_ANGLE && cumulative[i] < arrival) {
            turns.push({ at: cumulative[i], side: delta > 0 ? 'right' : 'left' });
        }
    }

    let goalSide = null;
    if (points.length >= 2 && best.goal.offset > ROAD_HALF_WIDTH) {
        const end = points[points.length - 1];
        const delta = angleDelta(bearing(points[points.length - 2], end), bearing(end, site));
        if (Math.abs(delta) >= TURN_ANGLE) goalSide = delta > 0 ? 'right' : 'left';
    }
    if (NEW_CITY && points.length >= 2) goalSide = baySide(plotId, bearing(points[points.length - 2], points[points.length - 1]));
    return { plotId: isPlace(plotId) ? null : plotId, points, cumulative, length, arrival, turns, goalSide };
}

function segmentIndex(route, s) {
    let i = 0;
    while (i < route.points.length - 2 && route.cumulative[i + 1] < s) i++;
    return i;
}

export function pointAlong(route, s) {
    const { points, cumulative } = route;
    if (points.length < 2) return { ...points[0], heading: 0 };
    const i = segmentIndex(route, s);
    const span = cumulative[i + 1] - cumulative[i] || 1;
    const t = Math.max(0, Math.min(1, (s - cumulative[i]) / span));
    const a = points[i];
    const b = points[i + 1];
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: bearing(a, b) };
}

/** Närmaste punkt på rutten, uttryckt som sträcka från start. */
export function locateOnRoute(route, x, z, near = null) {
    const { points, cumulative } = route;
    if (points.length < 2) return { along: 0, offset: dist(points[0], { x, z }) };
    let best = null;
    for (let i = 0; i < points.length - 1; i++) {
        const p = nearestPointOnRoad(x, z, asSegment(points[i], points[i + 1]));
        const offset = Math.hypot(p.x - x, p.z - z);
        const along = cumulative[i] + p.t * (cumulative[i + 1] - cumulative[i]);
        const jump = near === null ? 0 : Math.max(0, Math.abs(along - near) - 15);
        const score = offset + jump;
        if (!best || score < best.score) best = { along, offset, score };
    }
    return { along: best.along, offset: best.offset };
}

/** Den del av rutten som återstår framför bilen. */
export function remainingPoints(route, along) {
    const here = pointAlong(route, along);
    return [{ x: here.x, z: here.z }, ...route.points.filter((_, i) => route.cumulative[i] > along + 0.01)];
}

export function formatDistance(meters) {
    const value = Math.max(0, meters);
    if (value >= 1000) return `${(value / 1000).toFixed(1).replace('.', ',')}\u00a0km`;
    return `${value >= 20 ? Math.round(value / 5) * 5 : Math.max(1, Math.round(value))}\u00a0m`;
}

const SIDE_TEXT = { left: 'vänster', right: 'höger' };

/** Nästa instruktion till föraren. */
export function nextManeuver(route, car, along) {
    const remaining = Math.max(0, route.arrival - along);
    const ahead = pointAlong(route, Math.min(route.length, along + 1));
    const delta = angleDelta(car.heading || 0, ahead.heading);

    const turn = route.turns.find((item) => item.at > along - 2);
    const toTurn = turn ? Math.max(0, turn.at - along) : Infinity;

    // Har bilen just passerat ett hörn utan att ha svängt färdigt gäller samma sväng.
    const passed = route.turns.find((item) => along - item.at >= 2 && along - item.at < 10);
    if (passed && Math.abs(delta) > 0.8) {
        const before = pointAlong(route, passed.at - 1).heading;
        if (Math.abs(angleDelta(car.heading || 0, before)) < ALIGN_ANGLE) {
            return { kind: passed.side, distance: 0, text: `Sväng ${SIDE_TEXT[passed.side]} nu` };
        }
    }
    // Står bilen snett mot rutten, till exempel i en korsning, gäller svängen direkt.
    const inTurn = turn && toTurn < 12
        && Math.abs(angleDelta(car.heading || 0, pointAlong(route, turn.at + 1).heading)) < ALIGN_ANGLE;
    if (remaining > 4 && Math.abs(delta) > UTURN_ANGLE) {
        return { kind: 'uturn', distance: 0, text: 'Vänd' };
    }
    if (remaining > 4 && Math.abs(delta) > ALIGN_ANGLE && toTurn > 6 && !inTurn) {
        const side = delta > 0 ? 'right' : 'left';
        return { kind: side, distance: 0, text: `Sväng ${SIDE_TEXT[side]}` };
    }
    if (turn) {
        // I högre fart behöver föraren börja svänga tidigare.
        const now = Math.max(8, Math.abs(car.speed || 0) * 0.7);
        const text = toTurn < now ? `Sväng ${SIDE_TEXT[turn.side]} nu` : `Sväng ${SIDE_TEXT[turn.side]} om ${formatDistance(toTurn)}`;
        return { kind: turn.side, distance: toTurn, text };
    }
    if (remaining < (NEW_CITY ? ROUTE_TUNING.arriveWithin : 30)) {
        const where = route.goalSide ? ` till ${SIDE_TEXT[route.goalSide]}` : ' rakt fram';
        return { kind: 'arrive', side: route.goalSide, distance: remaining, text: `Målet${where} om ${formatDistance(remaining)}` };
    }
    return { kind: 'straight', distance: remaining, text: `Rakt fram ${formatDistance(remaining)}` };
}

let routeVersion = 0;

function plan(plotId, car) {
    const route = findRoute(car, plotId);
    if (!route) return null;
    routeVersion += 1;
    const place = isPlace(plotId) ? plotId : null;
    return { plotId: place ? null : plotId, place, route, version: routeVersion, along: 0, best: 0, rerouted: false, arrived: false, remaining: route.arrival, maneuver: null };
}

export function hasArrived(car, plotId) {
    if (NEW_CITY) {
        const site = goalSite(plotId);
        return !!car && !!site && dist(car, site) <= goalReach(plotId);
    }
    if (isPlace(plotId)) return !!car && dist(car, plotId) <= goalReach(plotId);
    return !!car && nearestPlot(car.x, car.z)?.id === plotId;
}

/** Startar vägvisning. Returnerar null om tomten saknas eller bilen redan är framme. */
export function startNavigation(car, plotId) {
    if (!car || hasArrived(car, plotId)) return null;
    const nav = plan(plotId, car);
    return nav ? updateNavigation(nav, car) : null;
}

/** Följer bilen längs rutten och räknar om vägen när föraren kör fel. */
export function updateNavigation(nav, car) {
    if (!nav || !car) return nav;
    const goal = nav.place || nav.plotId;
    if (hasArrived(car, goal)) {
        return { ...nav, arrived: true, rerouted: false, remaining: 0, maneuver: { kind: 'arrive', distance: 0, text: 'Du är framme' } };
    }
    let current = nav;
    let spot = locateOnRoute(nav.route, car.x, car.z, nav.along);
    // På tomtmark utanför gatan behålls rutten tills bilen når en gata.
    // Nära starten får bilen mer utrymme att vända innan vägen räknas om.
    const limit = nav.best < 12 ? OFF_ROUTE_LIMIT + 10 : OFF_ROUTE_LIMIT;
    const offRoute = spot.offset > limit && onRoad(car.x, car.z);
    const backtracked = nav.best - spot.along > (NEW_CITY ? ROUTE_TUNING.backtrack : 14);
    if (offRoute || backtracked) {
        const fresh = plan(goal, car);
        if (fresh) {
            current = nav.story ? { ...fresh, story: true } : fresh;
            spot = locateOnRoute(fresh.route, car.x, car.z, 0);
        }
    }
    return {
        ...current,
        along: spot.along,
        best: Math.max(current.best, spot.along),
        rerouted: current !== nav,
        remaining: Math.max(0, current.route.arrival - spot.along),
        maneuver: nextManeuver(current.route, car, spot.along)
    };
}

const ICONS = {
    straight: '<path d="M24 42V8M12 20 24 8l12 12"/>',
    right: '<path d="M14 42V26a8 8 0 0 1 8-8h18M30 8l10 10-10 10"/>',
    left: '<path d="M34 42V26a8 8 0 0 0-8-8H8M18 8 8 18l10 10"/>',
    uturn: '<path d="M34 42V20a10 10 0 0 0-20 0v14M6 26l8 9 8-9"/>',
    arrive: '<path d="M24 43S11 29 11 19a13 13 0 0 1 26 0c0 10-13 24-13 24Z"/><circle cx="24" cy="19" r="4.5"/>'
};

/** SVG-innehåll för instruktionens symbol i en 48×48-ruta. */
export function maneuverIcon(kind) {
    return ICONS[kind] || ICONS.straight;
}
