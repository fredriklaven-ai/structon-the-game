/**
 * Byggvägledning: nästa steg, hur noder, balkar och pelare sätts,
 * och när huset är redo att analyseras. Ändrar inte byggreglerna.
 */

import { checkDevelopmentConstraints, columnBases } from './development.js';
import { assessLoad, designProblems, structureHasFloorBeams, structureHasStruts } from './projektering.js';

const HOW_TO = [
    'Nod: dra en pelare eller balk. Noderna skapas i ändarna och snäpper till närmaste meter. Ett tryck utan drag lämnar ingen nod.',
    'Pelare: välj Pelare och dra rakt upp från en nod.',
    'Balk: välj Balk och dra sidledes mellan två noder.',
    'Analys: när kraven är nådda, välj Analys eller Invig projektet.'
];

const PROJECT_HOW = [
    'Komponenter: beskriv huset, eller välj stomme, våningar, pelaravstånd och djup.',
    'Bjälklag: låt våningarna få bjälklag, inte bara ett tak.',
    'Strävor: välj strävor så huset tar vind och skalv.',
    'Projekteringsgruppen reser huset. Invig när lastprovet klaras.'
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
    if (tool === 'strut') return 'Dra snett mellan två noder och släpp för att sätta strävan.';
    return 'Dra till nästa punkt och släpp för att koppla elementet.';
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
    const tool = input.activeTool || 'build';
    const dragging = !!input.dragging;
    const beamMaterial = input.beamMaterial || 'wood';
    const columnMaterial = input.columnMaterial || 'column_wood';
    const floorsNeeded = Number(input.minFloors) || input.use?.minFloors || 0;

    let guide;
    if (development) {
        guide = projectGuide(input, { members, height, depth, target, floorsNeeded });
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
        } else if (floorsNeeded >= 2 && !structureHasFloorBeams(members, input.surfaceY, floorsNeeded)) {
            guide = {
                step: 5,
                id: 'floors',
                title: 'Lägg bjälklag',
                next: 'Stommen når höjden, men våningarna saknar bjälklag. Välj Balk och dra bjälklag mellan pelarna på varje våning.',
                recommendTool: 'build',
                recommendMaterial: beamMaterial
            };
        } else if (!structureHasStruts(members)) {
            guide = {
                step: 6,
                id: 'struts',
                title: 'Sätt strävor',
                next: 'Huset saknar strävor. Välj Sträva och dra snett i båda riktningarna så stommen tar vind och skalv.',
                recommendTool: 'strut',
                recommendMaterial: input.strutMaterial || 'strut_wood'
            };
        } else {
            const load = input.dragging ? { ok: false, skipped: true } : assessLoad(members, input.testScenario, input.ground, input.maxStressAllowed);
            if (input.testScenario && load.unbounded) {
                guide = {
                    step: 6,
                    id: 'load',
                    title: 'Starta lastprovet själv',
                    next: 'Sandlådans lastprov är öppet och körs inte i vägledningen. Starta testet själv när stommen är klar.',
                    recommendTool: 'inspect',
                    recommendMaterial: null
                };
            } else if (input.testScenario && !load.ok) {
                guide = {
                    step: 6,
                    id: 'load',
                    title: 'Stommen håller inte lasten',
                    next: load.skipped
                        ? 'Släpp elementet innan lastprovet.'
                        : `Lastprovet klaras inte. ${load.broken} element brister. Förstärk med fler strävor eller en starkare stomme.`,
                    recommendTool: 'strut',
                    recommendMaterial: input.strutMaterial || 'strut_wood'
                };
            } else {
                guide = {
                    step: 7,
                    id: 'ready',
                    title: 'Huset är redo att analyseras',
                    next: 'Stommen klarar lastprovet. Välj Analys och tryck på en balk för att se krafterna, eller tryck Invig projektet.',
                    recommendTool: 'inspect',
                    recommendMaterial: null
                };
            }
        }
    }

    if (dragging && guide.id !== 'order' && guide.id !== 'choose' && guide.id !== 'assign') {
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
        total: development ? 5 : 7,
        how: development ? PROJECT_HOW : HOW_TO,
        ready: guide.id === 'ready'
    };
}

function projectGuide(input, frame) {
    const plot = input.plot;
    const use = input.use;
    const design = input.design;
    const problems = designProblems(plot, use, design);
    if (!design || problems.length) {
        const floorAsk = design && problems.some((reason) => /våning/i.test(reason));
        return {
            step: 1,
            id: 'choose',
            title: floorAsk ? 'Välj våningar' : 'Välj komponenter',
            next: problems[0] || 'Beskriv huset eller välj komponenter. Ge sedan uppdraget till projekteringsgruppen.',
            recommendTool: null,
            recommendMaterial: null
        };
    }
    if (!design.floorBeams) {
        return {
            step: 2,
            id: 'floors',
            title: 'Välj bjälklag',
            next: 'Huset saknar bjälklag. Välj bjälklag i projekteringen och ge projekteringsgruppen ett nytt uppdrag.',
            recommendTool: null,
            recommendMaterial: null
        };
    }
    if (!design.struts || design.struts === 'none') {
        return {
            step: 3,
            id: 'struts',
            title: 'Välj strävor',
            next: 'Huset saknar strävor. Välj strävor i projekteringen så stommen tar vind och skalv.',
            recommendTool: null,
            recommendMaterial: null
        };
    }
    if (!input.designed || !(input.members || []).length) {
        return {
            step: 4,
            id: 'assign',
            title: 'Ge uppdraget till projekteringsgruppen',
            next: 'Komponenterna är valda. Tryck Ge uppdrag så reser projekteringsgruppen huset. Du drar inte varje balk själv.',
            recommendTool: null,
            recommendMaterial: null
        };
    }
    const surfaceY = input.surfaceY || (() => 0);
    if (!structureHasFloorBeams(input.members, surfaceY, design.floors)) {
        return {
            step: 2,
            id: 'floors',
            title: 'Välj bjälklag',
            next: 'Den resta stommen saknar bjälklag. Välj bjälklag och ge projekteringsgruppen ett nytt uppdrag.',
            recommendTool: null,
            recommendMaterial: null
        };
    }
    if (!structureHasStruts(input.members)) {
        return {
            step: 3,
            id: 'struts',
            title: 'Välj strävor',
            next: 'Den resta stommen saknar strävor. Välj strävor och ge projekteringsgruppen ett nytt uppdrag.',
            recommendTool: null,
            recommendMaterial: null
        };
    }
    const constraint = plot && use
        ? checkDevelopmentConstraints(plot, use, { buildingHeight: frame.height, buildingDepth: frame.depth }, input.members)
        : { ok: true, reasons: [] };
    if (!constraint.ok) {
        return {
            step: 4,
            id: 'assign',
            title: 'Ändra projekteringen',
            next: `${constraint.reasons[0]} Ändra komponenterna och ge projekteringsgruppen ett nytt uppdrag.`,
            recommendTool: null,
            recommendMaterial: null
        };
    }
    const load = input.dragging ? { ok: false, skipped: true } : assessLoad(input.members, input.testScenario || plot?.testScenario, input.ground || plot?.ground, input.maxStressAllowed ?? 0.9);
    if (load.unbounded) {
        return {
            step: 4,
            id: 'load',
            title: 'Starta lastprovet själv',
            next: 'Lastprovet är öppet och körs inte i vägledningen. Starta testet själv när stommen är klar.',
            recommendTool: 'inspect',
            recommendMaterial: null
        };
    }
    if (!load.ok) {
        return {
            step: 4,
            id: 'load',
            title: 'Stommen håller inte lasten',
            next: load.skipped
                ? 'Vänta tills projekteringsgruppen har rest huset.'
                : `Lastprovet klaras inte. ${load.broken} element brister. Välj en starkare stomme eller strävor och ge projekteringsgruppen ett nytt uppdrag.`,
            recommendTool: null,
            recommendMaterial: null
        };
    }
    return {
        step: 5,
        id: 'ready',
        title: 'Huset är redo att invigas',
        next: 'Projekteringsgruppen har rest en stomme som klarar lastprovet. Välj Analys eller tryck Invig projektet.',
        recommendTool: 'inspect',
        recommendMaterial: null
    };
}
