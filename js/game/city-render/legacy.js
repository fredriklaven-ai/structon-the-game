/**
 * Kopplar den nuvarande staden i city-view.js till den kartoberoende renderingen.
 */

import { CITY_PLOTS } from '../city.js';
import { CityRenderer } from './index.js';
import { MeshBuilder } from './batch.js';
import { createLegacyMap } from './legacy-map.js';
import { buildLandmarkDetails } from './landmarks.js';
import { addSiteFence, addSiteSign } from './props.js';

// På smala skärmar får knapparna en egen rad ovanför körpanelen.
export function controlsHost() {
    const panel = document.querySelector('#drive-hud > div');
    if (!panel) return null;
    const host = document.createElement('div');
    host.className = 'drive-gfx';
    const css = document.createElement('style');
    css.textContent = `@media (max-width:600px){
#drive-hud > .drive-gfx{position:absolute;left:0;right:0;bottom:100%;margin-bottom:6px;pointer-events:none}
#drive-hud > .drive-gfx .city-gfx-controls{margin:0}
#drive-hud > .drive-gfx .btn{background:var(--bg-panel)}
body.plot-map-open #drive-hud > .drive-gfx{display:none}}`;
    host.appendChild(css);
    const narrow = window.matchMedia('(max-width:600px)');
    const place = () => (narrow.matches ? panel.parentElement : panel).appendChild(host);
    narrow.addEventListener('change', place);
    place();
    return host;
}

export class LegacyCityRenderer extends CityRenderer {
    constructor(scene, camera, renderer) {
        super(scene, camera, renderer, { mirrored: true, controls: controlsHost() });
        this.plotLooks = {};
    }

    build() {
        const map = createLegacyMap();
        super.build(map);
        this.world.add(buildLandmarkDetails(this.library, map));
        return this.world;
    }

    makeCar() {
        return super.makeCar();
    }

    dressPlots(groups, looks) {
        for (const [id, group] of Object.entries(groups)) {
            if (this.plotLooks[id] === looks[id]) continue;
            this.plotLooks[id] = looks[id];
            this.dressPlot(group, CITY_PLOTS[id], looks[id] !== 'open');
            this.dress(group);
        }
    }

    /** Byter den enfärgade skylten och planket mot Structons byggskylt och stängsel. */
    dressPlot(group, site, finished) {
        const city = site.site === 'demolished';
        const set = new MeshBuilder();
        const drop = (n) => { group.remove(n); n.geometry.dispose(); n.material.dispose(); };
        const signZ = city ? 3.4 : 8.4;
        for (const n of [...group.children]) {
            const p = n.geometry?.parameters;
            if (!p) continue;
            if (Math.abs(n.position.z - signZ) < 0.01 && (p.width === 3.2 || p.radiusTop === 0.07)) drop(n);
            else if (city && p.height === 1.35) drop(n);
        }
        if (city && !finished) addSiteFence(set, { x0: -3.15, x1: 3.15, z0: -2.9, z1: 2.9 }, 0.05, 1.9);
        addSiteSign(set, { x: 0, z: city ? 3.5 : signZ, nx: 0, nz: 1 }, city ? 2.6 : 3.2, 1.4);
        const mesh = set.mesh(this.library.city, { name: 'site' });
        mesh.matrixAutoUpdate = true;
        group.add(mesh);
    }
}
