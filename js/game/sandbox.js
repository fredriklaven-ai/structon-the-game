/**
 * Sandlådans live-laster. Byggläget stegar fysik när någon katastrof är på,
 * utan att lämna 'build' så spelaren fortfarande kan rita stomme.
 */

export function disastersAreLive({ wind = 0, rain = 0, earthquake = 0, landslide = false } = {}) {
    return wind > 0 || rain > 0 || earthquake > 0 || !!landslide;
}

export function physicsRunsInState(gameState, sandboxLive, dragging = false) {
    if (gameState === 'test' || gameState === 'simulate') return true;
    return gameState === 'build' && !!sandboxLive && !dragging;
}

/** Live-reglagen styr lasterna bara i byggläge, inte under lastprov. */
export function liveDisastersApplyIn(gameState) {
    return gameState === 'build';
}

/** Undo sparar ritningen, inte den svajande live-stommen. */
export function historyNodeRecord(node) {
    return {
        x: node.initialX ?? node.x,
        y: node.initialY ?? node.y,
        z: (node.initialZ ?? node.z) || 0,
        fixed: !!(node.initialFixed ?? node.fixed),
        soilType: node.soilType,
        id: node.id,
        isBedrockPinned: !!(node.initialBedrockPinned ?? node.isBedrockPinned),
        isGroundAnchor: !!node.isGroundAnchor,
        pileHeadHeld: !!node.pileHeadHeld,
        pileHeadPrev: node.pileHeadPrev || null
    };
}

/** Live-grundlagda noder får raderas; ursprungliga fasta upplag inte. */
export function nodeLockedForDelete(node) {
    return !!node?.initialFixed;
}

/**
 * Ritningens balkar: brutna live-element räknas, men en ersatt spännvidd
 * sparas bara en gång (den hela balken vinner).
 */
export function historyMemberRecords(nodes, members) {
    const bySpan = new Map();
    for (const member of members || []) {
        const a = nodes.indexOf(member.nodeA);
        const b = nodes.indexOf(member.nodeB);
        if (a < 0 || b < 0) continue;
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const key = `${lo}|${hi}`;
        const prev = bySpan.get(key);
        const intact = !member.isBroken;
        if (!prev || intact) {
            bySpan.set(key, {
                nodeAIdx: a,
                nodeBIdx: b,
                materialKey: member.materialKey,
                broken: !intact
            });
        }
    }
    return [...bySpan.values()].map(({ nodeAIdx, nodeBIdx, materialKey }) => ({
        nodeAIdx,
        nodeBIdx,
        materialKey
    }));
}
