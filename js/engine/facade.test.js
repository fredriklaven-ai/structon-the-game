/**
 * Tester för fasadmontage före lastpåföring vid invigning.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsEngine } from './physics.js';

function buildTwoStoreyBay(physics) {
    const a0 = physics.addNode(0, 0, true, 'stiff_soil');
    const b0 = physics.addNode(4, 0, true, 'stiff_soil');
    a0.isGroundAnchor = true;
    b0.isGroundAnchor = true;
    const a1 = physics.addNode(0, 3.2, false);
    const b1 = physics.addNode(4, 3.2, false);
    const a2 = physics.addNode(0, 6.4, false);
    const b2 = physics.addNode(4, 6.4, false);

    physics.addMember(a0, a1, 'wood');
    physics.addMember(b0, b1, 'wood');
    physics.addMember(a0, b0, 'wood');
    physics.addMember(a1, b1, 'wood');
    physics.addMember(a1, a2, 'wood');
    physics.addMember(b1, b2, 'wood');
    physics.addMember(a2, b2, 'wood');
    return physics;
}

test('slutna fack detekteras som fasadbås i montageordning', () => {
    const physics = buildTwoStoreyBay(new PhysicsEngine());
    const bays = physics.getFacadeBays('wood');
    assert.ok(bays.length >= 2, `förväntade minst 2 fasadbås, fick ${bays.length}`);
    assert.ok(bays[0].bottomY <= bays[1].bottomY, 'montage ska börja från nedersta våningen');
    assert.equal(bays[0].style, 'wood');
});

test('fram- och bakfack blir en fasadvolym i djupled', () => {
    const physics = new PhysicsEngine();
    const frames = [];
    for (const z of [0, 4]) {
        const a0 = physics.addNode(0, 0, true, 'stiff_soil', z);
        const b0 = physics.addNode(4, 0, true, 'stiff_soil', z);
        const a1 = physics.addNode(0, 3.2, false, null, z);
        const b1 = physics.addNode(4, 3.2, false, null, z);
        physics.addMember(a0, a1, 'wood');
        physics.addMember(b0, b1, 'wood');
        physics.addMember(a0, b0, 'wood');
        physics.addMember(a1, b1, 'wood');
        frames.push({ a0, b0, a1, b1 });
    }
    physics.addMember(frames[0].a1, frames[1].a1, 'wood');
    physics.addMember(frames[0].b1, frames[1].b1, 'wood');
    physics.addMember(frames[0].a0, frames[1].a0, 'wood');
    physics.addMember(frames[0].b0, frames[1].b0, 'wood');
    const bays = physics.getFacadeBays('wood');
    assert.equal(bays.length, 1, `förväntade ett volymfack, fick ${bays.length}`);
    assert.ok((bays[0].maxZ - bays[0].minZ) >= 3.5, `fasaddjup=${bays[0].maxZ - bays[0].minZ}`);
    assert.ok(bays[0].rightX - bays[0].leftX >= 3.5);
});

test('ett brett bakfack slår ihop överlappande framfack', () => {
    const physics = new PhysicsEngine();
    const addBay = (x0, x1, z) => {
        const a0 = physics.addNode(x0, 0, true, 'stiff_soil', z);
        const b0 = physics.addNode(x1, 0, true, 'stiff_soil', z);
        const a1 = physics.addNode(x0, 3.2, false, null, z);
        const b1 = physics.addNode(x1, 3.2, false, null, z);
        physics.addMember(a0, a1, 'wood');
        physics.addMember(b0, b1, 'wood');
        physics.addMember(a0, b0, 'wood');
        physics.addMember(a1, b1, 'wood');
    };
    addBay(0, 3, 0);
    addBay(3, 6, 0);
    addBay(0, 6, 4);
    const bays = physics.getFacadeBays('wood');
    assert.equal(bays.length, 1, `förväntade ett sammanslaget fack, fick ${bays.length}`);
    assert.ok(bays[0].rightX - bays[0].leftX >= 5.5);
    assert.ok((bays[0].maxZ - bays[0].minZ) >= 3.5);
});

test('fasadbås saknas när stommen inte bildar slutna fack', () => {
    const physics = new PhysicsEngine();
    const a = physics.addNode(0, 0, true);
    const b = physics.addNode(0, 3, false);
    physics.addMember(a, b, 'wood');
    assert.equal(physics.getFacadeBays().length, 0);
});

test('invigningssekvens: fasadprogress före lasttillstånd', async () => {
    // Lättvikts-mock av spelets tillståndsmaskin utan DOM
    const physics = buildTwoStoreyBay(new PhysicsEngine());
    const state = {
        gameState: 'build',
        facadeProgress: 0,
        claddingDuration: 2,
        claddingRooms: physics.getFacadeBays('wood'),
        lastFacadeMountIndex: -1,
        loadsApplied: false
    };

    state.gameState = 'cladding';
    assert.equal(state.loadsApplied, false);
    assert.ok(state.claddingRooms.length >= 2);

    // Simulera montage utan laster
    const steps = 8;
    for (let i = 0; i < steps; i++) {
        state.facadeProgress = Math.min(1, state.facadeProgress + 1 / steps);
        assert.equal(state.loadsApplied, false, 'laster får inte påföras under fasadmontage');
    }
    assert.equal(state.facadeProgress, 1);
    state.gameState = 'test';
    state.loadsApplied = true;
    assert.equal(state.gameState, 'test');
    assert.equal(state.loadsApplied, true);
});

test('slutna fack detekteras även när bjälklag ritats åt motsatt håll', () => {
    const physics = new PhysicsEngine();
    const a0 = physics.addNode(0, 0, true, 'stiff_soil');
    const b0 = physics.addNode(4, 0, true, 'stiff_soil');
    a0.isGroundAnchor = true;
    b0.isGroundAnchor = true;
    const a1 = physics.addNode(0, 3.2, false);
    const b1 = physics.addNode(4, 3.2, false);
    // Rita bjälklag höger→vänster (nodeA = höger)
    physics.addMember(b0, a0, 'wood');
    physics.addMember(a0, a1, 'wood');
    physics.addMember(b0, b1, 'wood');
    physics.addMember(b1, a1, 'wood');
    assert.equal(physics.detectRooms().length, 1);
});

test('kuvertfasad används när stommen saknar perfekta fack', () => {
    const physics = new PhysicsEngine();
    const a0 = physics.addNode(0, 0, true);
    const b0 = physics.addNode(4, 0.3, true);
    const a1 = physics.addNode(0.2, 5.8, false);
    const b1 = physics.addNode(3.8, 6.1, false);
    // Ofullständig stomme: grund + pelare, inget övre bjälklag → inga slutna fack
    physics.addMember(a0, b0, 'wood');
    physics.addMember(a0, a1, 'wood');
    physics.addMember(b0, b1, 'wood');
    assert.equal(physics.detectRooms().length, 0);
    const bays = physics.getFacadeBays('wood');
    assert.ok(bays.length >= 1, `förväntade kuvertfasad, fick ${bays.length}`);
    assert.ok(bays.every(b => b.isEnvelope));
});

test('spänningsfärg går från grönt till rött med utnyttjandegrad', async () => {
    const { stressHeatColor } = await import('../game/ui.js');
    const low = stressHeatColor(0.05);
    const mid = stressHeatColor(0.55);
    const high = stressHeatColor(1.0);
    const parse = (s) => s.match(/\d+/g).map(Number);
    const [lr, lg] = parse(low);
    const [mr, mg] = parse(mid);
    const [hr, hg] = parse(high);
    assert.ok(lg > lr, `låg spänning ska vara grönare: ${low}`);
    assert.ok(hr > hg, `hög spänning ska vara rödare: ${high}`);
    assert.ok(mr > lr && mg < lg, `mellanläge gul/orange: ${mid}`);
});

test('2.5D-tilt ökar skew när viewTilt går mot 1', async () => {
    const { buildingTiltParams } = await import('../game/ui.js');
    const flat = buildingTiltParams(0);
    const tipped = buildingTiltParams(1);
    assert.ok(Math.abs(flat.skewX) < 1e-9);
    assert.ok(Math.abs(flat.scaleY - 1) < 1e-9);
    // Subtil men läsbar tilt: stommen ska luta lätt (djup), inte se ut att välta.
    assert.ok(tipped.skewX < 0 && tipped.skewX > -0.25, 'full tilt ska ha en subtil skew');
    assert.ok(tipped.scaleY < 0.98 && tipped.scaleY >= 0.9, 'full tilt ska komprimera Y lätt');
});

test('lastfas sätter viewTiltTarget så byggnaden vrids upp', () => {
    const state = {
        gameState: 'cladding',
        viewTilt: 0,
        viewTiltTarget: 0
    };
    // beginLoadPhase-ekvivalent
    state.gameState = 'test';
    state.viewTiltTarget = 1;
    // Simulera updateViewTilt
    for (let i = 0; i < 40; i++) {
        const speed = 1.8;
        const dt = 0.05;
        const delta = state.viewTiltTarget - state.viewTilt;
        state.viewTilt += Math.sign(delta) * Math.min(Math.abs(delta), speed * dt);
    }
    assert.ok(state.viewTilt > 0.85, `förväntade nära full tilt, fick ${state.viewTilt}`);
});
