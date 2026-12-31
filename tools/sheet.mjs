// Reads the exhibition sheet: one row per photograph, in hanging order.
export const COLUMNS = ['file_id', 'english_description', 'malayalam_description'];

function parse(text) {
  const rows = [[]];
  for (const [, end, quoted, plain] of text.replace(/\r\n?/g, '\n').matchAll(/(^|,|\n)(?:"((?:[^"]|"")*)"|([^,\n]*))/g)) {
    if (end === '\n') rows.push([]);
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
  }
  return rows;
}

/** Returns [{ row, id, en, ml }]; throws an error listing every row that needs attention. */
export function read(csv) {
  const [head, ...rows] = parse(csv), at = COLUMNS.map(c => head.findIndex(h => h.trim() === c));
  const missing = COLUMNS.filter((_, i) => at[i] < 0);
  if (missing.length) throw Error(`The sheet has no column named: ${missing.join(', ')}`);
  const photos = [], bad = [];
  rows.forEach((cells, i) => {
    const [link, en, ml] = at.map(c => (cells[c] ?? '').trim());
    if (!link && !en && !ml) return;
    const m = link.match(/\/d\/([\w-]+)|[?&]id=([\w-]+)/);
    if (m) photos.push({ row: i + 2, id: m[1] ?? m[2], en, ml }); else bad.push(i + 2);
  });
  if (bad.length) throw Error(`No Google Drive link in file_id on row ${bad.join(', ')}`);
  if (!photos.length) throw Error('The sheet has no photographs');
  return photos;
}
