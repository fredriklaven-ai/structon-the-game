/**
 * Byggvägledning: nästa steg, hur noder, balkar och pelare sätts,
 * och när huset är redo att analyseras. Ändrar inte byggreglerna.
 */

import { checkDevelopmentConstraints, columnBases } from './development.js';

const HOW_TO = [
    'Nod: dra en pelare eller balk. Noderna skapas i ändarna och snäpper till närmaste meter. Ett tryck utan drag lämnar ingen nod.',
    'Pelare: välj Pelare och dra rakt upp från en nod.',
    'Balk: välj Balk och dra sidledes mellan två noder.',
    'Analys: när kraven är nådda, välj Analys eller Invig projektet.'
];

function liveMembers(members) {
    return (members || []).filter((member) => member && !member.isBroken && member.nodeA && member.nodeB);
}

function materialOf(member) {
    return member.material || {};
}

function isPile(member) {
    const key = String(member.materialKey || '');
    return !!(member.isPile || materialOf(member).isPile || key.startsWith('pile'));
}

function isFoundation(member) {
    const mat = materialOf(member);
    return !!(mat.isFoundation && !mat.isPile);
}

function isBrace(member) {
    const mat = materialOf(member);
    return !!(mat.isStrut || mat.isTensionOnly);
}

function riseOf(member) {
    return Math.abs((member.nodeB.y ?? 0) - (member.nodeA.y ?? 0));
}

function runOf(member) {
    const dx = (member.nodeB.x ?? 0) - (member.nodeA.x ?? 0);
    const dz = (member.nodeB.z ?? 0) - (member.nodeA.z ?? 0);
    return Math.hypot(dx, dz);
}

function isRaisedFoundationBeam(member, surfaceY) {
    if (!isFoundation(member)) return false;
    const rise = riseOf(member);
    const run = runOf(member);
    if (!(run >= 0.8 && run > rise)) return false;
    const groundA = Number(surfaceY(member.nodeA.x)) || 0;
    const groundB = Number(surfaceY(member.nodeB.x)) || 0;
    const above = Math.max((member.nodeA.y ?? 0) - groundA, (member.nodeB.y ?? 0) - groundB);
    return above >= 0.8;
}

export function classifyFrame(members, surfaceY = () => 0) {
    let columns = 0;
    let beams = 0;
    for (const member of liveMembers(members)) {
        if (isPile(member) || isBrace(member)) continue;
        if (isFoundation(member)) {
            if (isRaisedFoundationBeam(member, surfaceY)) beams += 1;
            continue;
        }
        const rise = riseOf(member);
        const run = runOf(member);
        if (rise >= 0.8 && rise >= run) columns += 1;
        else if (run >= 0.8 && run > rise) beams += 1;
    }
    return { columns, beams };
}

export function measureFrame(members, surfaceY = () => 0) {
    let height = 0;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const member of liveMembers(members)) {
        for (const node of [member.nodeA, member.nodeB]) {
            const ground = Number(surfaceY(node.x)) || 0;
            height = Math.max(height, (node.y ?? 0) - ground);
            const z = node.z || 0;
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
        }
    }
    return {
        height: Math.max(0, height),
        depth: minZ < maxZ ? maxZ - minZ : 0
    };
}

function dragHint(tool) {
    if (tool === 'column') return 'Dra rakt upp och släpp. Pelaren ska stå nära lodlinjen.';
    if (tool === 'build') return 'Dra till nästa nod och släpp för att sätta balken.';
    if (tool === 'pile') return 'Dra nedåt från marken för att sätta pålen.';
    return 'Dra till nästa punkt och släpp för att koppla elementet.';
}

function missingMaterial(ordered, key) {
    return Array.isArray(ordered) && !ordered.includes(key);
}

function constraintAdvice(reason, input) {
    const columnMaterial = input.columnMaterial || 'column_wood';
    if (/pålning/i.test(reason)) {
        return {
            next: `${reason} Välj Påle och dra nedåt från marken.`,
            recommendTool: 'pile',
            recommendMaterial: input.pileMaterial || 'pile_driven'
        };
    }
    if (/djup/i.test(reason)) {
        return {
            next: `${reason} Flytta byggplanet med ⟨ ⟩ och res pelare i djupled.`,
            recommendTool: 'column',
            recommendMaterial: columnMaterial
        };
    }
    if (/högst/i.test(reason)) {
        return {
            next: `${reason} Välj Riv och ta bort de översta delarna.`,
            recommendTool: 'delete',
            recommendMaterial: null
        };
    }
    if (/mellan pelare/i.test(reason)) {
        if (columnBases(input.members).length < 2) {
            return {
                next: `${reason} Res en pelare till, minst så långt bort som kravet säger.`,
                recommendTool: 'column',
                recommendMaterial: columnMaterial
            };
        }
        return {
            next: `${reason} Välj Riv, ta bort en pelare som står för nära, och res den igen längre bort.`,
            recommendTool: 'delete',
            recommendMaterial: null
        };
    }
    if (/starkare stomme/i.test(reason)) {
        return {
            next: `${reason} Beställ och använd stål eller armerad betong.`,
            recommendTool: 'column',
            recommendMaterial: input.strongMaterial || 'column_steel'
        };
    }
    return {
        next: `${reason} Dra fler pelare uppåt och koppla dem med balkar.`,
        recommendTool: 'column',
        recommendMaterial: columnMaterial
    };
}

/**
 * @param {object} input
 * @returns {{ step: number, total: number, id: string, title: string, next: string, how: string[], ready: boolean, recommendTool: string|null, recommendMaterial: string|null }}
 */
export function buildGuide(input = {}) {
    const members = input.members || [];
    const frame = classifyFrame(members, input.surfaceY);
    const measured = measureFrame(members, input.surfaceY);
    const height = members.length ? measured.height : (Number(input.buildingHeight) || 0);
    const depth = members.length ? measured.depth : (Number(input.buildingDepth) || 0);
    const target = Number(input.targetHeight) || 0;
    const development = !!input.developmentMode;
    const ordered = input.orderedMaterials || [];
    const tool = input.activeTool || 'build';
    const dragging = !!input.dragging;
    const columnMaterial = input.columnMaterial || 'column_wood';
    const beamMaterial = input.beamMaterial || 'wood';
    const columnLabel = input.columnLabel || 'pelare';
    const beamLabel = input.beamLabel || 'balkar';

    let guide;
    if (development && ordered.length === 0) {
        guide = {
            step: 1,
            id: 'order',
            title: 'Beställ material',
            next: `Tryck på ett material märkt Beställ innan du bygger. Börja med ${columnLabel} och ${beamLabel}.`,
            recommendTool: null,
            recommendMaterial: columnMaterial
        };
    } else if (development && frame.columns === 0 && missingMaterial(ordered, columnMaterial)) {
        guide = {
            step: 1,
            id: 'order',
            title: 'Beställ pelare',
            next: 'Beställ pelarmaterialet i listen längst ned. Sedan kan du resa stommen.',
            recommendTool: null,
            recommendMaterial: columnMaterial
        };
    } else if (frame.columns === 0) {
        guide = {
            step: 2,
            id: 'column',
            title: 'Res en pelare',
            next: 'Välj Pelare. Tryck på en röd nod eller på marken, dra rakt upp och släpp. Då skapas noderna.',
            recommendTool: 'column',
            recommendMaterial: columnMaterial
        };
    } else if (frame.beams === 0) {
        guide = {
            step: 3,
            id: 'beam',
            title: 'Koppla en balk',
            next: 'Välj Balk. Dra från en nod till en annan nod och släpp. Balken får luta lite om marken lutar.',
            recommendTool: 'build',
            recommendMaterial: beamMaterial
        };
    } else {
        const constraint = development && input.plot && input.use
            ? checkDevelopmentConstraints(input.plot, input.use, { buildingHeight: height, buildingDepth: depth }, members)
            : { ok: true, reasons: [] };
        const short = target > 0 && height + 0.05 < target;
        if (short || !constraint.ok) {
            if (short) {
                guide = {
                    step: 4,
                    id: 'raise',
                    title: 'Res resten av stommen',
                    next: `Bygghöjden är ${height.toFixed(1)} m. Målet är ${target.toFixed(1)} m. Dra fler pelare uppåt och koppla dem med balkar.`,
                    recommendTool: 'column',
                    recommendMaterial: columnMaterial
                };
            } else {
                const advice = constraintAdvice(constraint.reasons[0], { ...input, columnMaterial });
                guide = {
                    step: 4,
                    id: 'raise',
                    title: 'Åtgärda kravet',
                    ...advice
                };
            }
        } else {
            guide = {
                step: 5,
                id: 'ready',
                title: 'Huset är redo att analyseras',
                next: 'Stommen når kraven. Välj Analys och tryck på en balk för att se krafterna, eller tryck Invig projektet.',
                recommendTool: 'inspect',
                recommendMaterial: null
            };
        }
    }

    if (dragging && guide.id !== 'order') {
        guide = { ...guide, next: dragHint(tool), ready: false };
        if (guide.id === 'ready') {
            guide = {
                ...guide,
                id: 'raise',
                step: 4,
                title: 'Släpp för att koppla',
                recommendTool: tool === 'inspect' ? 'inspect' : tool,
                recommendMaterial: null
            };
        }
    }

    return {
        ...guide,
        total: 5,
        how: HOW_TO,
        ready: guide.id === 'ready'
    };
}
