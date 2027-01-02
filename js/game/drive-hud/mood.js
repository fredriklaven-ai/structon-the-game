/**
 * Låter berättelsens ljusläge styra staden. Ren logik.
 */

import { isMood } from '../city-render/moods.js';

export const MOOD_FADE = 2;

/**
 * Kopplar story_mood till gfx.setMood. Ett ljusläge i adressen (?mood=) gäller före berättelsen.
 * Returnerar en funktion som ställer in det sparade läget direkt.
 */
export function linkMood(events, getGfx, search = '') {
    if (isMood(new URLSearchParams(search).get('mood'))) return () => {};
    events.on('story_mood', ({ mood }) => {
        if (isMood(mood)) getGfx()?.setMood(mood, MOOD_FADE);
    });
    return (mood) => {
        const gfx = getGfx();
        if (gfx && isMood(mood) && gfx.mood !== mood) gfx.setMood(mood, 0);
    };
}
