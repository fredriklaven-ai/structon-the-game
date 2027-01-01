/**
 * STRUCTON THE GAME - 3D-koordinater och byggherrestrategi
 * Fysiken förblir 2D (x horisontellt, y uppåt). Vyn extruderar samma
 * stomme i djupled så konstruktionen syns som en volym.
 */

export const BUILDING_DEPTH = 7.2;
export const SITE_HALF_DEPTH = 18;
export const CONSTRUCTION_PLANE_Z = 0;

/** Fysikens (x, y) → Three.js (x, y, z). */
export function physicsToWorld(x, y, z = CONSTRUCTION_PLANE_Z) {
    return { x, y, z };
}

/** Träff på konstruktionsplanet → fysikens 2D-koordinater. */
export function worldToPhysics(wx, wy) {
    return { x: wx, y: wy };
}

export function memberThicknessMeters(material) {
    const px = material?.thickness || 12;
    let t = Math.max(0.12, px / 100);
    if (material?.isColumn) t *= 1.15;
    if (material?.isPile) t *= 1.1;
    if (material?.isStrut || material?.isTensionOnly) t *= 0.72;
    return t;
}

export function facadeDepth() {
    return BUILDING_DEPTH;
}

/**
 * Byggherrens uppdrag: budget, höjd, mark och lastfall.
 * Ren funktion så kampanjreglerna kan testas utan WebGL.
 */
export function byggherreBrief(level) {
    if (!level) {
        return {
            role: 'Byggherre',
            project: 'Inget uppdrag',
            goal: '',
            budget: 0,
            targetHeight: 0,
            scenario: ''
        };
    }
    const height = level.targetHeight || 0;
    const budget = level.budget || 0;
    const scenario = level.testScenario?.name || '';
    const goal = height > 0
        ? `Leverera ${height} m bygghöjd inom ${budget.toLocaleString('sv-SE')} kr`
        : 'Fritt bygge – håll konstruktionen stabil under valda laster';
    return {
        role: 'Byggherre',
        project: level.name || 'Byggprojekt',
        subtitle: level.subtitle || '',
        goal,
        budget,
        targetHeight: height,
        scenario,
        soil: level.ground?.soilType || 'moraine'
    };
}

/** Kamerans standardläge: 3/4-vy mot tomten. */
export function defaultCameraRig(targetHeight = 6.5) {
    const h = Math.max(6.5, targetHeight || 6.5);
    return {
        yaw: 0.62,
        pitch: 0.58,
        distance: 32 + h * 0.9,
        target: { x: 0, y: 1.4, z: BUILDING_DEPTH * 0.45 }
    };
}

export function clampPitch(pitch) {
    return Math.max(0.08, Math.min(1.25, pitch));
}

export function clampDistance(distance) {
    return Math.max(8, Math.min(220, distance));
}

/** Avstånd så både tomtens bredd och konstruktionens höjd ryms i översikten. */
export function overviewDistance(spanX, spanY, fovDeg = 48) {
    const fov = Math.max(10, fovDeg) * Math.PI / 180;
    const distY = (Math.max(spanY, 12) * 0.78) / Math.tan(fov / 2);
    const distX = Math.max(spanX, 28) * 0.72;
    return clampDistance(Math.max(distX, distY));
}

/** Para geologiska lager efter typ, inte efter listindex. */
export function pairCutawayLayers(layersA = [], layersB = []) {
    const pairs = [];
    for (const layerA of layersA) {
        const layerB = layersB.find(layer => layer.type === layerA.type);
        if (layerB) pairs.push([layerA, layerB]);
    }
    return pairs;
}

/** Exakta mesh-id för en nod: fram, bak och tvärbalk. */
export function nodeMeshIds(nodeId) {
    return [nodeId, `${nodeId}:back`, `${nodeId}:span`];
}

/**
 * En stomträff får bara vinna om den syns framför mark/fasad
 * och inte ligger bakom konstruktionsplanet.
 */
export function visibleStructureHit({
    meshDistance,
    planeDistance = Infinity,
    occluderDistance = Infinity,
    drawnOnTop = false
} = {}) {
    if (!Number.isFinite(meshDistance)) return false;
    if (!drawnOnTop && Number.isFinite(occluderDistance) && meshDistance > occluderDistance + 0.03) {
        return false;
    }
    if (Number.isFinite(planeDistance) && meshDistance > planeDistance + 0.4) {
        return false;
    }
    return true;
}

/**
 * Bara helt begravda delar, eller pålar, ritas genom marken.
 * En pelare som reser sig från fundamentet ska djuptestas som vanligt.
 */
export function memberShowsThroughTerrain(aY, bY, surfaceA, surfaceB, isPile = false) {
    const buriedA = aY < surfaceA - 0.05;
    const buriedB = bY < surfaceB - 0.05;
    if (buriedA && buriedB) return true;
    return !!isPile && (buriedA || buriedB);
}
