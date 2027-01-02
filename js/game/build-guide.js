/**
 * Byggvägledning: nästa steg, hur noder, balkar och pelare sätts,
 * och när huset är redo att analyseras. Ändrar inte byggreglerna.
 */

import { checkDevelopmentConstraints } from './development.js';

const HOW_TO = [
    'Nod: tryck på planet. Punkten snäpper till närmaste meter.',
    'Pelare: välj Pelare och dra rakt upp från en nod.',
    'Balk: välj Balk och dra sidledes mellan två noder.',
    'Analys: när kraven är nådda, välj Analys eller Invig projektet.'
];

function liveMembers(members) {
    return (members || []).filter((member) => member && !member.isBroken && member.nodeA && member.nodeB);
}

function riseOf(member) {
    return Math.abs((member.nodeB.y ?? 0) - (member.nodeA.y ?? 0));
}

function runOf(member) {
    const dx = (member.nodeB.x ?? 0) - (member.nodeA.x ?? 0);
    const dz = (member.nodeB.z ?? 0) - (member.nodeA.z ?? 0);
    return Math.hypot(dx, dz);
}

export function classifyFrame(members) {
    let columns = 0;
    let beams = 0;
    for (const member of liveMembers(members)) {
        const rise = riseOf(member);
        const run = runOf(member);
        if (rise >= 0.8 && rise >= run) columns += 1;
        else if (run >= 0.8 && rise < 0.8) beams += 1;
    }
    return { columns, beams };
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

/**
 * @param {object} input
 * @returns {{ step: number, total: number, id: string, title: string, next: string, how: string[], ready: boolean, recommendTool: string|null, recommendMaterial: string|null }}
 */
export function buildGuide(input = {}) {
    const members = input.members || [];
    const frame = classifyFrame(members);
    const height = Number(input.buildingHeight) || 0;
    const target = Number(input.targetHeight) || 0;
    const development = !!input.developmentMode;
    const ordered = input.orderedMaterials || [];
    const tool = input.activeTool || 'build';
    const dragging = !!input.dragging;

    let guide;
    if (development && ordered.length === 0) {
        guide = {
            step: 1,
            id: 'order',
            title: 'Beställ material',
            next: 'Tryck på ett material märkt Beställ innan du bygger. Börja med träpelare och trä.',
            recommendTool: null,
            recommendMaterial: 'column_wood'
        };
    } else if (development && frame.columns === 0 && missingMaterial(ordered, input.columnMaterial || 'column_wood')) {
        guide = {
            step: 1,
            id: 'order',
            title: 'Beställ pelare',
            next: 'Beställ pelarmaterialet i listen längst ned. Sedan kan du resa stommen.',
            recommendTool: null,
            recommendMaterial: input.columnMaterial || 'column_wood'
        };
    } else if (frame.columns === 0) {
        guide = {
            step: 2,
            id: 'column',
            title: 'Res en pelare',
            next: 'Välj Pelare. Tryck på en röd nod eller på marken, dra rakt upp och släpp. Då skapas noderna.',
            recommendTool: 'column',
            recommendMaterial: input.columnMaterial || 'column_wood'
        };
    } else if (frame.beams === 0) {
        guide = {
            step: 3,
            id: 'beam',
            title: 'Koppla en balk',
            next: 'Välj Balk. Dra från en nod till en annan nod på samma höjd och släpp.',
            recommendTool: 'build',
            recommendMaterial: input.beamMaterial || 'wood'
        };
    } else {
        const constraint = development && input.plot && input.use
            ? checkDevelopmentConstraints(input.plot, input.use, { buildingHeight: height, buildingDepth: input.buildingDepth }, members)
            : { ok: true, reasons: [] };
        const short = target > 0 && height + 0.05 < target;
        if (short || !constraint.ok) {
            const reason = short
                ? `Bygghöjden är ${height.toFixed(1)} m. Målet är ${target.toFixed(1)} m.`
                : constraint.reasons[0];
            const needsDepth = !short && /djup/i.test(reason || '');
            guide = {
                step: 4,
                id: 'raise',
                title: 'Res resten av stommen',
                next: needsDepth
                    ? `${reason} Flytta byggplanet med ⟨ ⟩ och res pelare i djupled.`
                    : `${reason} Dra fler pelare uppåt och koppla dem med balkar.`,
                recommendTool: short || needsDepth ? 'column' : 'build',
                recommendMaterial: short || needsDepth ? (input.columnMaterial || 'column_wood') : (input.beamMaterial || 'wood')
            };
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
        guide = { ...guide, next: dragHint(tool) };
    }

    return {
        ...guide,
        total: 5,
        how: HOW_TO,
        ready: guide.id === 'ready'
    };
}
