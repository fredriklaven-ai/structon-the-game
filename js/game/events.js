/**
 * Enkel händelsebuss mellan spelet och de system som lyssnar på det.
 * Lyssnare på '*' får alla händelser.
 */
export function createEventBus() {
    const listeners = new Map();
    return {
        on(type, handler) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(handler);
            return () => listeners.get(type)?.delete(handler);
        },
        emit(type, payload = {}) {
            const event = { ...payload, type };
            for (const key of [type, '*']) {
                for (const handler of [...(listeners.get(key) || [])]) {
                    try {
                        handler(event);
                    } catch (err) {
                        console.error(`Lyssnare för ${type} misslyckades:`, err);
                    }
                }
            }
            return event;
        }
    };
}

export const gameEvents = createEventBus();
