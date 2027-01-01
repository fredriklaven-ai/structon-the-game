/**
 * STRUCTON THE GAME - 3D-koordinater och byggherrestrategi
 * Noder och element lever i x, y och z. Byggplanet kan flyttas i djupled.
 */

export const BUILDING_DEPTH = 7.2;
export const SITE_HALF_DEPTH = 18;
export const CONSTRUCTION_PLANE_Z = 0;

/** Fysikens (x, y, z) → Three.js (x, y, z). */
export function physicsToWorld(x, y, z = CONSTRUCTION_PLANE_Z) {
    return { x, y, z };
}

/** Träff i 3D-scenen → fysikens koordinater. */
export function worldToPhysics(wx, wy, wz = CONSTRUCTION_PLANE_Z) {
    return { x: wx, y: wy, z: wz };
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
        target: { x: 0, y: 1.4, z: 0 }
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

/** Mesh-id för en nod i den riktiga 3D-stommen. */
export function nodeMeshIds(nodeId) {
    return [nodeId];
}

/**
 * En stomträff får bara vinna om den syns framför mark/fasad.
 * Djup i z begränsar inte träffen – noder bakom byggplanet ska gå att välja.
 */
export function visibleStructureHit({
    meshDistance,
    occluderDistance = Infinity,
    drawnOnTop = false
} = {}) {
    if (!Number.isFinite(meshDistance)) return false;
    if (!drawnOnTop && Number.isFinite(occluderDistance) && meshDistance > occluderDistance + 0.03) {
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

/**
 * Markklick ska landa under pekaren på den synliga ytan.
 * Djupet styrs av byggplanet. Skärningsytor under markytan får användas
 * för pålspetsar; ett klick på markytan ska inte följa strålen ned i marken.
 */
export function groundBuildPoint({
    terrainX,
    terrainY,
    surfaceY,
    buildZ,
    planeY = null,
    allowBelow = false
} = {}) {
    const x = Number(terrainX);
    const hitY = Number(terrainY);
    const surface = Number(surfaceY);
    const z = clampBuildZ(buildZ);
    if (!Number.isFinite(x) || !Number.isFinite(hitY) || !Number.isFinite(surface)) return null;
    const plane = Number(planeY);
    if (allowBelow && Number.isFinite(plane) && plane < surface - 0.15) {
        return { x, y: plane, z };
    }
    const cutaway = hitY < surface - 0.08;
    return { x, y: cutaway ? hitY : surface, z };
}

export function clampBuildZ(z, halfDepth = SITE_HALF_DEPTH) {
    const n = Number(z);
    if (!Number.isFinite(n)) return 0;
    return Math.max(-halfDepth, Math.min(halfDepth, n));
}
