/** Den nya kartans land och etiketter på tomtkartan. */

import { LAND } from '../new-city/map.js';

export const NEW_LABEL_SHIFT = {
    flygstraket: { dx: -30, dy: 20 },
    tegelkanten: { dx: -34, dy: -12 },
    citylaget: { dx: -28, dy: 20 },
    hamnlaget: { dx: -50, dy: -12 },
    solbacken: { dx: 10, dy: 4 },
    karrtomten: { dx: 10, dy: 4 }
};

export function drawNewLand(ctx, project) {
    for (const l of LAND.slice(0, 7)) {
        const a = project(l.x0, l.z1), b = project(l.x1, l.z0);
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
}
