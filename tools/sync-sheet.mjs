// Brings the site up to date with the exhibition's Google Sheet: downloads any
// new photographs, then saves the tab as assets/photos.csv. If anything is wrong,
// the site's current data is left as it was.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { read } from './sheet.mjs';

const root = new URL('../', import.meta.url), at = path => new URL(path, root);
const { sheet } = JSON.parse(await readFile(at('package.json'), 'utf8')).config;
const [, key] = sheet.match(/\/d\/([\w-]+)/) ?? [], [, gid] = sheet.match(/[#&?]gid=(\d+)/) ?? [];

async function sync() {
  if (!key || !gid) throw Error('config.sheet in package.json must be the address of a tab, ending in gid=…');
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${key}/export?format=csv&gid=${gid}`);
  if (!res.ok || !res.headers.get('content-type')?.startsWith('text/csv')) throw Error('Cannot read the sheet. Share it as "Anyone with the link", and check the tab still exists.');
  const csv = await res.text(), photos = read(csv);

  const have = new Set((await readdir(at('assets/photos/'))).map(f => f.replace(/\.jpg$/, '')));
  const rows = new Map(photos.map(p => [p.id, p.row])), queue = [...rows].filter(([id]) => !have.has(id)), added = queue.length, failed = [];
  const download = async (id, tries = 3) => {
    const r = await fetch(`https://drive.google.com/thumbnail?id=${id}&sz=w2000`).catch(() => null);
    const type = r?.ok && r.headers.get('content-type');
    if (type && type.startsWith('image/')) {
      const image = Buffer.from(await r.arrayBuffer());
      return writeFile(at(`assets/photos/${id}.jpg`), type === 'image/jpeg' ? image : await sharp(image).flatten({ background: '#fff' }).jpeg({ quality: 90 }).toBuffer());
    }
    if (tries > 1) { await new Promise(t => setTimeout(t, 1500)); return download(id, tries - 1); }
    failed.push(rows.get(id));
  };
  await Promise.all(Array.from({ length: 6 }, async () => { for (let q; (q = queue.shift());) await download(q[0]); }));
  if (failed.length) throw Error(`Could not download the photograph on row ${failed.sort((a, b) => a - b).join(', ')}. Check it is still in Google Drive and shared as "Anyone with the link".`);

  await writeFile(at('assets/photos.csv'), csv);
  console.log(`${photos.length} photographs in the sheet, ${added} new`);
  const list = (label, bad) => { if (bad.length) console.log(`${label}: row ${bad.map(p => p.row).join(', ')}`); };
  list('No English caption', photos.filter(p => !p.en));
  list('No Malayalam caption', photos.filter(p => !p.ml));
  const unused = [...have].filter(id => !id.startsWith('.') && !rows.has(id)).length;
  if (unused) console.log(`${unused} photographs in assets/photos are not in this sheet`);
}
sync().catch(e => { console.error(`Nothing was changed on the site. ${e.message}`); process.exit(1); });
