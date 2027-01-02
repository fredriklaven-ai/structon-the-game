/**
 * Det som kör-HUD:en och den nya kartan lägger till i berättelsen.
 */

import { findRoute, hasArrived } from '../navigation.js';
import { NEW_CITY } from '../new-city/adapter.js';
import { createVehicle } from '../new-city/vehicle.js';
import { linkMood } from './mood.js';
import { DrivePacer, LONG_DRIVE_SCENES, upcomingDrive } from './pacing.js';
import { driveSeconds, faceRoute, locateOnNewMap } from './places.js';

/** Tillägg till uppdragsmotorns inställningar. */
export function storyOptions(game, events) {
    const restore = linkMood(events, () => game.cityView?.gfx, globalThis.location?.search || '');
    // Det sparade läget gäller direkt. Senare byten tonar över.
    restore(game.company.story?.mood);
    return NEW_CITY ? { locate: locateOnNewMap, pacing: new DrivePacer(driveSeconds) } : { skipScenes: LONG_DRIVE_SCENES };
}

/**
 * Vänder en parkerad bil mot nästa körmål när bilden ändå klipps,
 * efter en scen eller när spelaren sätter sig i bilen.
 */
export function prepareDeparture(game, engine) {
    const car = game.company.car;
    if (!NEW_CITY || !car || game.gameState !== 'drive' || engine.blocking) return false;
    if (game.navigation && !game.navigation.story) return false;
    const next = upcomingDrive(engine);
    const goal = next && engine.location(next.locationId);
    if (!goal || hasArrived(car, goal)) return false;
    const pose = faceRoute(car, findRoute({ x: car.x, z: car.z }, goal));
    if (!pose) return false;
    game.company.car = createVehicle(pose);
    game.cityView?.rig?.reset?.();
    return true;
}

export const talkHeld = (engine) => !!engine.pacing?.holds(engine);
