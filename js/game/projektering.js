/**
 * Projektering: byggherren väljer komponenter och ger uppdraget
 * till projekteringsgruppen. Gruppen reser stommen. Lastprovet avgör
 * om huset är redo.
 */

import { MATERIALS } from '../engine/materials.js';
import { PhysicsEngine } from '../engine/physics.js';
import { EnvironmentEngine } from '../engine/environment.js';
import { TerrainEngine } from '../engine/terrain.js';
import { FLOOR_HEIGHT, checkDevelopmentConstraints, materialsForProject } from './development.js';

const loadCache = new Map();

export function frameChoices(use) {
    const materials = use?.materials || [];
    const choices = [];
    if (materials.includes('column_wood') && materials.includes('wood')) {
        choices.push({ id: 'wood', label: 'Trästomme', column: 'column_wood', beam: 'wood', strut: materials.includes('strut_wood') ? 'strut_wood' : null });
    }
    if (materials.includes('column_rc') && (materials.includes('concrete_reinforced') || materials.includes('steel'))) {
        choices.push({
            id: 'concrete',
            label: 'Betongstomme',
            column: 'column_rc',
            beam: materials.includes('concrete_reinforced') ? 'concrete_reinforced' : 'steel',
            strut: materials.includes('strut_steel') ? 'strut_steel' : (materials.includes('strut_wood') ? 'strut_wood' : null)
        });
    }
    if (materials.includes('column_steel') && materials.includes('steel')) {
        choices.push({ id: 'steel', label: 'Stålstomme', column: 'column_steel', beam: 'steel', strut: materials.includes('strut_steel') ? 'strut_steel' : null });
    }
    return choices;
}

export function strutChoices(use) {
    const materials = use?.materials || [];
    const choices = [{ id: 'none', label: 'Inga strävor' }];
    if (materials.includes('strut_wood')) choices.push({ id: 'strut_wood', label: 'Trästrävor' });
    if (materials.includes('strut_steel')) choices.push({ id: 'strut_steel', label: 'Stålsträvor' });
    return choices;
}

export function defaultDesign(plot, use) {
    const frames = frameChoices(use);
    const preferred = use?.strongStructure
        ? (frames.find((item) => item.id === 'steel') || frames.find((item) => item.id === 'concrete') || frames[0])
        : (frames[0] || null);
    const maxFloors = Math.max(1, Math.min(plot?.maxFloors || use?.minFloors || 2, Math.floor(((plot?.maxHeight || 99) + 0.05) / FLOOR_HEIGHT)));
    const floors = Math.min(maxFloors, Math.max(use?.minFloors || 2, 1));
    const spacing = Math.max(use?.minColumnSpacing || 3, 4);
    const depth = Math.max(use?.minDepth || 3.5, 4);
    const struts = strutChoices(use).find((item) => item.id !== 'none')?.id || 'none';
    return {
        frame: preferred?.id || 'wood',
        floors,
        spacing,
        depth,
        floorBeams: true,
        struts,
        piles: !!plot?.needsPiles
    };
}

export function frameSpec(use, frameId) {
    return frameChoices(use).find((item) => item.id === frameId) || frameChoices(use)[0] || null;
}

export function designMaterials(plot, use, design) {
    const spec = frameSpec(use, design?.frame);
    const keys = ['concrete_cast'];
    if (spec?.column) keys.push(spec.column);
    if (spec?.beam) keys.push(spec.beam);
    if (design?.struts && design.struts !== 'none') keys.push(design.struts);
    if (design?.piles || plot?.needsPiles) {
        const piles = materialsForProject(plot, use).filter((key) => MATERIALS[key]?.isPile);
        const pile = piles.find((key) => MATERIALS[key]?.isEndBearing) || piles[0];
        if (pile) keys.push(pile);
    }
    return [...new Set(keys)];
}

export function designProblems(plot, use, design) {
    const problems = [];
    if (!design) return ['Välj komponenter innan projekteringsgruppen får uppdraget.'];
    const spec = frameChoices(use).find((item) => item.id === design.frame) || null;
    if (!spec) problems.push('Välj en stomme som ingår i användningen.');
    if (use?.strongStructure && design.frame === 'wood') {
        problems.push(`${use.name} kräver starkare stomme i stål eller armerad betong.`);
    }
    const floors = Number(design.floors) || 0;
    if (floors < (use?.minFloors || 1)) problems.push(`${use.name} kräver minst ${use.minFloors} våningar.`);
    if (plot && floors > plot.maxFloors) problems.push(`Bygglovet tillåter högst ${plot.maxFloors} våningar.`);
    if (plot && floors * FLOOR_HEIGHT > plot.maxHeight + 0.05) problems.push(`Bygglovet tillåter högst ${plot.maxHeight} m.`);
    if ((Number(design.spacing) || 0) + 0.05 < (use?.minColumnSpacing || 0)) {
        problems.push(`${use.name} kräver minst ${use.minColumnSpacing} m mellan pelare.`);
    }
    if ((Number(design.depth) || 0) + 0.05 < (use?.minDepth || 0)) {
        problems.push(`${use.name} kräver minst ${use.minDepth} m djup.`);
    }
    if (plot?.needsPiles && !design.piles) problems.push(`${plot.name} kräver pålning genom den svaga marken.`);
    return problems;
}

function nodeKey(x, floor, z) {
    return `${x}|${floor}|${z}`;
}

export function erectDesignedFrame(physics, design, plot, use) {
    const spec = frameSpec(use, design.frame);
    if (!physics || !spec) return { ok: false, reason: 'Stommen saknas.' };
    const terrain = physics.terrain;
    const floors = Math.max(1, Math.round(Number(design.floors) || use.minFloors || 2));
    const spacing = Number(design.spacing) || use.minColumnSpacing || 4;
    const depth = Number(design.depth) || use.minDepth || 4;
    const xs = [-spacing / 2, spacing / 2];
    const zs = [0, depth];
    const nodes = new Map();
    const surfaceY = (x) => (terrain ? terrain.surfaceY(x) : 0);
    const soilAt = (x) => (terrain ? terrain.surfaceSoilId(x) : 'moraine');

    for (const x of xs) {
        for (const z of zs) {
            const ground = surfaceY(x);
            for (let floor = 0; floor <= floors; floor++) {
                const soil = floor === 0 ? soilAt(x) : null;
                const node = physics.addNode(x, ground + floor * FLOOR_HEIGHT, false, soil, z);
                if (floor === 0) node.isGroundAnchor = true;
                nodes.set(nodeKey(x, floor, z), node);
            }
        }
    }

    const nodeAt = (x, floor, z) => nodes.get(nodeKey(x, floor, z));
    const place = (a, b, material) => {
        const member = physics.addMember(a, b, material);
        return member && !member.error ? member : null;
    };

    const pileKeys = materialsForProject(plot, use).filter((key) => MATERIALS[key]?.isPile);
    const pileKey = pileKeys.find((key) => MATERIALS[key]?.isEndBearing) || pileKeys[0] || 'pile_driven';
    for (const x of xs) {
        for (const z of zs) {
            for (let floor = 0; floor < floors; floor++) {
                place(nodeAt(x, floor, z), nodeAt(x, floor + 1, z), spec.column);
            }
            if (design.piles || plot?.needsPiles) {
                const head = nodeAt(x, 0, z);
                const tipY = (terrain ? terrain.bedrockY(x) : -3) - 0.4;
                const tip = physics.addNode(x, tipY, false, 'bedrock', z);
                place(head, tip, pileKey);
            }
        }
    }

    const beamFloors = design.floorBeams
        ? Array.from({ length: floors + 1 }, (_, floor) => floor)
        : [0, floors];
    for (const floor of beamFloors) {
        const material = floor === 0 ? 'concrete_cast' : spec.beam;
        for (const z of zs) place(nodeAt(xs[0], floor, z), nodeAt(xs[1], floor, z), material);
        for (const x of xs) place(nodeAt(x, floor, zs[0]), nodeAt(x, floor, zs[1]), material);
    }

    if (design.struts && design.struts !== 'none') {
        for (let floor = 0; floor < floors; floor++) {
            for (const z of zs) {
                place(nodeAt(xs[0], floor, z), nodeAt(xs[1], floor + 1, z), design.struts);
                place(nodeAt(xs[1], floor, z), nodeAt(xs[0], floor + 1, z), design.struts);
            }
            for (const x of xs) {
                place(nodeAt(x, floor, zs[0]), nodeAt(x, floor + 1, zs[1]), design.struts);
                place(nodeAt(x, floor, zs[1]), nodeAt(x, floor + 1, zs[0]), design.struts);
            }
        }
    }

    physics.calculateStats();
    return { ok: true, floors, height: floors * FLOOR_HEIGHT };
}

const GUIDE_LOAD_LIMIT = 20;

function memberSignature(members, scenario, ground, maxStressAllowed) {
    const parts = (members || []).filter((member) => member && !member.isBroken && member.nodeA && member.nodeB).map((member) => {
        const a = member.nodeA;
        const b = member.nodeB;
        const ax = a.initialX ?? a.x;
        const ay = a.initialY ?? a.y;
        const az = a.initialZ ?? a.z ?? 0;
        const bx = b.initialX ?? b.x;
        const by = b.initialY ?? b.y;
        const bz = b.initialZ ?? b.z ?? 0;
        return `${member.materialKey || ''}:${ax},${ay},${az}:${bx},${by},${bz}`;
    }).sort();
    return `${scenario?.name || ''}|${scenario?.wind || 0}|${scenario?.earthquake || 0}|${scenario?.landslide ? 1 : 0}|${scenario?.duration || 0}|${maxStressAllowed}|${ground?.seed || 0}|${parts.join(';')}`;
}

export function assessLoad(members, scenario, ground, maxStressAllowed = 0.9) {
    if (!scenario) return { ok: true, broken: 0, stress: 0, skipped: true };
    const requested = Number(scenario.duration) || 8;
    if (requested > GUIDE_LOAD_LIMIT) {
        return { ok: false, broken: 0, stress: 0, skipped: true, unbounded: true };
    }
    const stressLimit = Number(maxStressAllowed) || 0.9;
    const key = memberSignature(members, scenario, ground, stressLimit);
    if (loadCache.has(key)) return loadCache.get(key);

    const physics = new PhysicsEngine();
    const terrain = ground ? new TerrainEngine(ground) : null;
    physics.terrain = terrain;
    const nodeMap = new Map();
    const copyNode = (node) => {
        if (nodeMap.has(node)) return nodeMap.get(node);
        const copy = physics.addNode(
            node.initialX ?? node.x,
            node.initialY ?? node.y,
            !!(node.initialFixed ?? node.fixed),
            node.soilType || null,
            node.initialZ ?? node.z ?? 0
        );
        const held = !!node.pileHeadHeld && node.pileHeadPrev;
        copy.pileTipBearing = !!node.pileTipBearing;
        if (held) {
            copy.fixed = !!node.pileHeadPrev.fixed;
            copy.initialFixed = !!node.pileHeadPrev.initialFixed;
            copy.isBedrockPinned = !!node.pileHeadPrev.isBedrockPinned;
            copy.initialBedrockPinned = copy.isBedrockPinned;
            copy.isGroundAnchor = !!node.pileHeadPrev.isGroundAnchor;
        } else {
            copy.isBedrockPinned = !!node.initialBedrockPinned || !!node.isBedrockPinned;
            copy.initialBedrockPinned = copy.isBedrockPinned;
            copy.isGroundAnchor = !!node.isGroundAnchor;
        }
        nodeMap.set(node, copy);
        return copy;
    };

    for (const member of members || []) {
        if (!member || member.isBroken || !member.nodeA || !member.nodeB) continue;
        const material = member.materialKey || member.material?.id || 'wood';
        physics.addMember(copyNode(member.nodeA), copyNode(member.nodeB), material);
    }

    physics.foundGroundContactNodes();
    const env = new EnvironmentEngine();
    env.terrain = terrain;
    env.setDisasterLevels({
        wind: scenario.wind || 0,
        rain: scenario.rain || 0,
        earthquake: scenario.earthquake || 0,
        landslide: !!scenario.landslide
    });
    const duration = Math.min(requested, GUIDE_LOAD_LIMIT);
    for (let t = 0; t < duration; t += 0.05) {
        physics.step(0.05, env);
        env.update(0.05);
    }
    const result = {
        ok: (physics.stats.brokenMembersCount || 0) === 0 && (physics.stats.maxStressRatio || 0) <= stressLimit,
        broken: physics.stats.brokenMembersCount || 0,
        stress: physics.stats.maxStressRatio || 0,
        height: physics.stats.buildingHeight || 0
    };
    if (loadCache.size > 24) loadCache.clear();
    loadCache.set(key, result);
    return result;
}

export function structureHasFloorBeams(members, surfaceY = () => 0, floors = 2) {
    const needed = [];
    for (let floor = 1; floor < floors; floor++) needed.push(floor * FLOOR_HEIGHT);
    if (!needed.length) return true;
    const found = new Set();
    for (const member of members || []) {
        if (!member || member.isBroken || !member.nodeA || !member.nodeB) continue;
        const mat = member.material || MATERIALS[member.materialKey] || {};
        if (mat.isStrut || mat.isPile || mat.isTensionOnly) continue;
        const rise = Math.abs((member.nodeB.y ?? 0) - (member.nodeA.y ?? 0));
        const run = Math.hypot((member.nodeB.x ?? 0) - (member.nodeA.x ?? 0), (member.nodeB.z ?? 0) - (member.nodeA.z ?? 0));
        if (!(run >= 0.8 && run > rise)) continue;
        const height = (((member.nodeA.y ?? 0) + (member.nodeB.y ?? 0)) / 2) - (Number(surfaceY(member.nodeA.x)) || 0);
        for (const level of needed) {
            if (Math.abs(height - level) <= 0.55) found.add(level);
        }
    }
    return needed.every((level) => found.has(level));
}

export function structureHasStruts(members) {
    let alongX = 0;
    let alongZ = 0;
    for (const member of members || []) {
        if (!member || member.isBroken || !member.nodeA || !member.nodeB) continue;
        const mat = member.material || MATERIALS[member.materialKey] || {};
        const key = String(member.materialKey || '');
        if (!(mat.isStrut || key.startsWith('strut'))) continue;
        const rise = Math.abs((member.nodeB.y ?? 0) - (member.nodeA.y ?? 0));
        const dx = Math.abs((member.nodeB.x ?? 0) - (member.nodeA.x ?? 0));
        const dz = Math.abs((member.nodeB.z ?? 0) - (member.nodeA.z ?? 0));
        if (rise < 0.8) continue;
        if (dx >= 0.8 && dx >= dz) alongX += 1;
        if (dz >= 0.8 && dz > dx) alongZ += 1;
    }
    return alongX > 0 && alongZ > 0;
}

export function projectConstraints(plot, use, members, surfaceY) {
    let height = 0;
    for (const member of members || []) {
        if (!member || member.isBroken) continue;
        for (const node of [member.nodeA, member.nodeB]) {
            if (!node) continue;
            height = Math.max(height, (node.y ?? 0) - (Number(surfaceY?.(node.x)) || 0));
        }
    }
    return checkDevelopmentConstraints(plot, use, { buildingHeight: height }, members);
}
