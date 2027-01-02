/**
 * Sandlådans live-laster. Byggläget stegar fysik när någon katastrof är på,
 * utan att lämna 'build' så spelaren fortfarande kan rita stomme.
 */

export function disastersAreLive({ wind = 0, rain = 0, earthquake = 0, landslide = false } = {}) {
    return wind > 0 || rain > 0 || earthquake > 0 || !!landslide;
}

export function physicsRunsInState(gameState, sandboxLive) {
    return gameState === 'test' || gameState === 'simulate' || (gameState === 'build' && !!sandboxLive);
}
