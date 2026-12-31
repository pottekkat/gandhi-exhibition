// Builds the index the camera scanner uses to recognise photographs.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { read } from './sheet.mjs';
import { extract, pack } from '../assets/js/features.js';

const dir = new URL('../assets/photos/', import.meta.url), out = new URL('../assets/scan/', import.meta.url);
const count = Number(process.env.FEATURES) || 300;
const sheet = read(await readFile(new URL('../assets/photos.csv', import.meta.url), 'utf8'));
const files = [...new Set(sheet.map(p => `${p.id}.jpg`))].sort();
const items = [];
for (let i = 0; i < files.length; i += 8)
  items.push(...await Promise.all(files.slice(i, i + 8).map(async image => {
    const { data, info } = await sharp(fileURLToPath(new URL(image, dir))).rotate().resize(400, 400, { fit: 'inside' }).grayscale().raw().toBuffer({ resolveWithObject: true });
    // The inset leaves out the picture frames, which look alike
    return { image, f: extract(new Uint8Array(data), info.width, info.height, { count, inset: .07 }) };
  })));
await mkdir(out, { recursive: true });
const bytes = pack(items);
await writeFile(new URL('photos.bin', out), bytes);
console.log(`Indexed ${items.length} photographs (${(bytes.length / 1e6).toFixed(1)} MB)`);
const few = items.filter(i => i.f.n < 120).map(i => `${i.image} (${i.f.n})`);
if (few.length) console.log('Few features, may be hard to recognise:', few.join(', '));

const here = name => fileURLToPath(new URL(name, import.meta.url));
execFileSync(process.execPath, [here('../node_modules/assemblyscript/bin/asc.js'), here('nearest.ts'), '-o', here('../assets/scan/nearest.wasm'),
  '-O3', '--runtime', 'stub', '--importMemory', '--enable', 'simd'], { stdio: 'inherit' });
