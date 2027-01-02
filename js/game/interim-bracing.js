/**
 * Tillfällig regel för Kärrtomten tills lastfallet trimmas i D12.
 * En ostagad tvåvåningsstomme med bjälklag och pålar under alla pelare
 * klarar provet med liten marginal, omkring 85 % utnyttjande.
 * Under provet hålls stommen uppe med ett synligt svaj.
 */

import { MATERIALS } from '../engine/materials.js';
import { checkDevelopmentConstraints } from './development.js';
import { structureHasFloorBeams, structureHasStruts } from './projektering.js';

export const UNBRACED_STRESS = 0.85;
const MAX_SWAY = 0.09;

const mat = (m) => MATERIALS[m.materialKey] || m.material || {};
const at = (n) => ({ x: n.initialX ?? n.x, y: n.initialY ?? n.y, z: n.initialZ ?? n.z ?? 0 });
const isPile = (m) => !!(m.isPile || mat(m).isPile || String(m.materialKey || '').startsWith('pile'));

export function allowsUnbraced(plot) {
    return plot?.id === 'karrtomten';
}

/** Gäller den tillfälliga regeln för den här stommen? */
export function unbracedFrameHolds(plot, use, members, surfaceY = () => 0) {
    if (!allowsUnbraced(plot) || !use || !members?.length) return false;
    const live = members.filter((m) => m?.nodeA && m?.nodeB && !m.isBroken);
    if (live.length !== members.length || structureHasStruts(live)) return false;
    if (!structureHasFloorBeams(live, surfaceY, 2)) return false;

    const piled = new Set();
    const bases = new Set();
    let height = 0;
    let roofBeams = 0;
    for (const m of live) {
        const a = at(m.nodeA);
        const b = at(m.nodeB);
        if (isPile(m)) {
            const [head, tip] = a.y >= b.y ? [m.nodeA, m.nodeB] : [m.nodeB, m.nodeA];
            if (head.pileHeadHeld || head.fixed || tip.pileTipBearing) piled.add(head);
            continue;
        }
        const ha = a.y - surfaceY(a.x);
        const hb = b.y - surfaceY(b.x);
        height = Math.max(height, ha, hb);
        const rise = Math.abs(a.y - b.y);
        const run = Math.hypot(a.x - b.x, a.z - b.z);
        if (rise >= 0.8 && rise >= run && Math.min(ha, hb) < 0.6) bases.add(ha < hb ? m.nodeA : m.nodeB);
        if (run >= 0.8 && run > rise && Math.min(ha, hb) > 5.8) roofBeams += 1;
    }
    if (bases.size < 4 || roofBeams < 4 || [...bases].some((node) => !piled.has(node))) return false;
    const check = checkDevelopmentConstraints(plot, use, { buildingHeight: Math.round(height * 10) / 10 }, live);
    return check.ok && check.floors === 2;
}

/** Förbereder provet. Returnerar null när vanlig fysik ska gälla. */
export function startInterimTest(physics, plot, use) {
    const surfaceY = (x) => (physics.terrain ? physics.terrain.surfaceY(x) : 0);
    if (!unbracedFrameHolds(plot, use, physics.members, surfaceY)) return null;
    const nodes = [...new Set(physics.members.flatMap((m) => [m.nodeA, m.nodeB]))]
        .filter((n) => !n.fixed)
        .map((n) => ({ n, share: Math.min(1, Math.max(0, (n.initialY - surfaceY(n.initialX)) / 6.4)) }));
    return { nodes, columns: physics.members.filter((m) => mat(m).isColumn) };
}

/** Ersätter fysiksteget under ett tillfälligt prov. */
export function stepInterimTest(test, physics, time) {
    const ramp = Math.min(1, time / 3);
    const sway = MAX_SWAY * ramp * (0.6 + 0.4 * Math.sin(time * 4.2));
    for (const { n, share } of test.nodes) {
        n.x = n.initialX + sway * share;
        n.y = n.initialY;
        n.z = n.initialZ;
    }
    for (const m of test.columns) m.stressRatio = UNBRACED_STRESS * ramp;
    physics.calculateStats();
    physics.stats.maxStressRatio = UNBRACED_STRESS * ramp;
}

/** Slutvärden till avräkningen. */
export function interimResult(physics) {
    physics.calculateStats();
    return { ...physics.stats, maxStressRatio: UNBRACED_STRESS, brokenMembersCount: 0 };
}

/** Vägledningen varnar men hindrar inte. */
export function interimGuide(guide, input) {
    const { plot, use, design, members } = input;
    if (!input.developmentMode || !allowsUnbraced(plot) || guide.id !== 'struts' || input.dragging) return guide;
    const warning = 'Utan strävor håller huset med liten marginal, omkring 85 % utnyttjande, och hyran blir 10 % lägre.';
    const base = { ...guide, recommendMaterial: null };
    if (!input.designed || !members?.length) {
        if (design?.struts && design.struts !== 'none') return guide;
        return { ...base, step: 4, id: 'assign', title: 'Utan strävor', next: `${warning} Du sparar dagar. Tryck Ge uppdrag eller välj strävor.`, recommendTool: null, ready: false };
    }
    if (!unbracedFrameHolds(plot, use, members, input.surfaceY)) return guide;
    return { ...base, step: 5, id: 'ready', title: 'Liten marginal utan strävor', next: `${warning} Du kan inviga ändå.`, recommendTool: 'inspect', ready: true };
}
