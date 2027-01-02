/**
 * Extra tangenter och krockljud i den nya staden.
 */

import { driveEnv } from './vehicle.js';

const driving = () => window.structon?.gameState === 'drive' && !window.structon.isPaused;

/** Kopplar tangenter som bara gäller medan staden körs. */
export function bindDriveKeys(handlers, isActive = driving) {
    window.addEventListener('keydown', (e) => {
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !isActive()) return;
        if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        const fn = handlers[e.key?.toLowerCase()];
        if (fn) { e.preventDefault(); fn(); }
    });
}

/** Dov duns genom spelets ljudmotor, så att ljud av gäller även här. */
export function playThud(strength) {
    const audio = window.structon?.audio;
    const ctx = audio?.ctx;
    if (!ctx || audio.isMuted || !audio.masterGain) return;
    const t = ctx.currentTime, k = Math.min(1, strength / 12);
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    gain.gain.setValueAtTime(0.15 + 0.5 * k, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain).connect(audio.masterGain);
    osc.start(t);
    osc.stop(t + 0.32);
}

export function createImpactSound(onHit) {
    let seen = driveEnv.impacts, last = 0;
    return (now) => {
        if (driveEnv.impacts === seen) return;
        seen = driveEnv.impacts;
        if (now - last < 0.3) return;
        last = now;
        playThud(driveEnv.impact);
        onHit?.(driveEnv.impact);
    };
}
