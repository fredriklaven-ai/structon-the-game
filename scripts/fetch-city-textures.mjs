/**
 * Hämtar och förbereder stadens PBR-texturer från Poly Haven (CC0).
 * Körs bara när texturerna ska bytas. Kräver ffmpeg i PATH.
 *
 *   node scripts/fetch-city-textures.mjs
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'img', 'city');

// name: filnamn i spelet. id: Poly Haven-id. size: färgkartans storlek.
// gray: gör färgkartan grå med given medelljushet så att den kan tonas i spelet.
const TEXTURES = [
    { name: 'asphalt', id: 'asphalt_02', size: 1024 },
    { name: 'pavement', id: 'concrete_pavement', size: 1024, gray: 0.72 },
    { name: 'cobble', id: 'cobblestone_square', size: 512, gray: 0.62 },
    { name: 'granite', id: 'granite_tile_03', size: 512, gray: 0.7 },
    { name: 'brick', id: 'brick_wall_006', size: 1024 },
    { name: 'plaster', id: 'painted_plaster_wall', size: 512, gray: 0.86 },
    { name: 'concrete', id: 'concrete_wall_008', size: 512, gray: 0.8 },
    { name: 'stone', id: 'granite_wall', size: 512, gray: 0.7 },
    { name: 'rooftile', id: 'roof_09', size: 512, gray: 0.7 },
    { name: 'roofmetal', id: 'box_profile_metal_sheet', size: 512, gray: 0.7 },
    { name: 'grass', id: 'leafy_grass', size: 1024 },
    { name: 'gravel', id: 'gravel_floor_02', size: 512 }
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'structon-tex-'));
fs.mkdirSync(outDir, { recursive: true });

async function download(url, file) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

function ffmpeg(args, input) {
    return execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { input, maxBuffer: 64 * 1024 * 1024 });
}

function decode(file, size) {
    return ffmpeg(['-i', file, '-vf', `scale=${size}:${size}:flags=lanczos`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
}

function encode(raw, size, file, quality) {
    ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${size}x${size}`, '-i', '-', '-q:v', String(quality), '-pix_fmt', 'yuvj444p', file], raw);
}

const rows = [];
for (const tex of TEXTURES) {
    const info = await (await fetch(`https://api.polyhaven.com/info/${tex.id}`)).json();
    const files = await (await fetch(`https://api.polyhaven.com/files/${tex.id}`)).json();
    const get = async (key) => {
        const file = path.join(tmp, `${tex.id}-${key}.jpg`);
        await download(files[key]['1k'].jpg.url, file);
        return file;
    };

    const color = decode(await get('Diffuse'), tex.size);
    if (tex.gray) {
        let sum = 0;
        const count = color.length / 3;
        for (let i = 0; i < color.length; i += 3) sum += (color[i] + color[i + 1] + color[i + 2]) / 3;
        const gain = (tex.gray * 255) / (sum / count);
        for (let i = 0; i < color.length; i += 3) {
            const v = Math.min(255, ((color[i] + color[i + 1] + color[i + 2]) / 3) * gain);
            color[i] = color[i + 1] = color[i + 2] = v;
        }
    }
    encode(color, tex.size, path.join(outDir, `${tex.name}-color.jpg`), 5);
    const small = tex.size >= 1024 ? 1024 : 512;
    encode(decode(await get('nor_gl'), small), small, path.join(outDir, `${tex.name}-normal.jpg`), 6);
    const arm = decode(await get('arm'), 512);
    // Alla ytor är dielektriska. Blå kanal (metall) nollas.
    for (let i = 2; i < arm.length; i += 3) arm[i] = 0;
    encode(arm, 512, path.join(outDir, `${tex.name}-arm.jpg`), 6);

    rows.push(`| ${tex.name} | [${info.name}](https://polyhaven.com/a/${tex.id}) | ${Object.keys(info.authors).join(', ')} | CC0 1.0 |`);
    console.log('OK', tex.name);
}

fs.writeFileSync(path.join(outDir, 'LICENSES.md'), `# Licenser för stadens texturer

Texturerna i den här mappen kommer från [Poly Haven](https://polyhaven.com) och är släppta under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (se [Poly Havens licens](https://polyhaven.com/license)).
De har skalats om och i vissa fall gjorts gråskaliga av \`scripts/fetch-city-textures.mjs\`.

| Fil | Original | Upphovsperson | Licens |
| --- | --- | --- | --- |
${rows.join('\n')}

All övrig grafik i staden (himmel, moln, löv, skyltar, vägmarkeringar, byggnader och bilar)
genereras av spelets egen kod i \`js/game/city-render/\`.
`);
fs.rmSync(tmp, { recursive: true, force: true });
