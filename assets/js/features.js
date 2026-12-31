// Finds and matches visual features (oriented FAST corners + rotated binary
// descriptors). The same code indexes the photographs at build time (Node) and
// reads camera frames on the phone, so both sides always agree.

export const WORDS = 8; // 256-bit descriptors
const EDGE = 19, BINS = 32, LEVELS = 6, STEP = 1.25;

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 256 point pairs, pre-rotated for each orientation bin
const PATTERN = (() => {
  const r = random(7), pts = [];
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()) * 6.2;
  while (pts.length < 512) {
    const x = gauss(), y = gauss();
    if (Math.hypot(x, y) <= 15) pts.push([x, y]);
  }
  return Array.from({ length: BINS }, (_, b) => {
    const a = (b / BINS) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), o = new Int8Array(1024);
    pts.forEach(([x, y], i) => { o[2 * i] = Math.round(c * x - s * y); o[2 * i + 1] = Math.round(s * x + c * y); });
    return o;
  });
})();
const CIRCLE = [[0, -3], [1, -3], [2, -2], [3, -1], [3, 0], [3, 1], [2, 2], [1, 3], [0, 3], [-1, 3], [-2, 2], [-3, 1], [-3, 0], [-3, -1], [-2, -2], [-1, -3]];

function shrink(src, w, h, W, H) {
  const out = new Uint8Array(W * H), fx = w / W, fy = h / H;
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1.001, Math.max(0, (y + .5) * fy - .5)), y0 = sy | 0, dy = sy - y0;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1.001, Math.max(0, (x + .5) * fx - .5)), x0 = sx | 0, dx = sx - x0, i = y0 * w + x0;
      out[y * W + x] = (src[i] * (1 - dx) + src[i + 1] * dx) * (1 - dy) + (src[i + w] * (1 - dx) + src[i + w + 1] * dx) * dy + .5;
    }
  }
  return out;
}

function blur(src, w, h) {
  const t = new Uint16Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 2, i = y * w + 2; x < w - 2; x++, i++)
    t[i] = src[i - 2] + src[i + 2] + 4 * (src[i - 1] + src[i + 1]) + 6 * src[i];
  for (let y = 2; y < h - 2; y++) for (let x = 2, i = y * w + 2; x < w - 2; x++, i++)
    out[i] = (t[i - 2 * w] + t[i + 2 * w] + 4 * (t[i - w] + t[i + w]) + 6 * t[i]) >> 8;
  return out;
}

function corners(g, w, h, inset) {
  const T = 8, off = CIRCLE.map(([x, y]) => y * w + x), score = new Uint16Array(w * h);
  const mx = Math.max(EDGE, Math.round(w * inset)), my = Math.max(EDGE, Math.round(h * inset)), found = [];
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
    const i = y * w + x, c = g[i], hi = c + T, lo = c - T;
    const n = g[i + off[0]], s = g[i + off[8]], e = g[i + off[4]], v = g[i + off[12]];
    if ((n > hi) + (s > hi) + (e > hi) + (v > hi) < 2 && (n < lo) + (s < lo) + (e < lo) + (v < lo) < 2) continue;
    let run = 0, sum = 0, best = 0, sign = 0;
    for (let k = 0; k < 25; k++) {
      const p = g[i + off[k & 15]], d = p > hi ? 1 : p < lo ? -1 : 0;
      if (d && d === sign) { run++; sum += Math.abs(p - c) - T; } else { sign = d; run = d ? 1 : 0; sum = d ? Math.abs(p - c) - T : 0; }
      if (run >= 9 && sum > best) best = sum;
    }
    if (best) score[i] = best + 1;
  }
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
    const i = y * w + x, s = score[i];
    if (s && s >= score[i - 1] && s > score[i + 1] && s >= score[i - w] && s > score[i + w] &&
      s >= score[i - w - 1] && s > score[i - w + 1] && s >= score[i + w - 1] && s > score[i + w + 1]) found.push([x, y, s]);
  }
  return found;
}

// Strongest corners, taken evenly from across the picture
function spread(list, w, h, want) {
  const G = 7, cells = Array.from({ length: G * G }, () => []);
  for (const p of list) cells[(p[1] * G / h | 0) * G + (p[0] * G / w | 0)].push(p);
  for (const c of cells) c.sort((a, b) => b[2] - a[2]);
  const out = [];
  for (let k = 0; out.length < want; k++) {
    const row = cells.filter(c => c[k]).map(c => c[k]);
    if (!row.length) break;
    row.sort((a, b) => b[2] - a[2]);
    out.push(...row.slice(0, want - out.length));
  }
  return out;
}

/** gray: Uint8Array. Returns { n, w, h, xy (in input pixels), turn (orientation), desc }. */
export function extract(gray, w, h, { count = 300, inset = 0 } = {}) {
  const xy = [], turn = [], desc = [];
  let area = 0;
  for (let l = 0; l < LEVELS; l++) area += STEP ** (-2 * l);
  let g = gray, W = w, H = h;
  for (let l = 0; l < LEVELS; l++) {
    if (l) {
      const nw = Math.round(w / STEP ** l), nh = Math.round(h / STEP ** l);
      if (Math.min(nw, nh) < 2 * EDGE + 20) break;
      g = shrink(g, W, H, nw, nh); W = nw; H = nh;
    }
    const b = blur(g, W, H);
    for (const [x, y] of spread(corners(g, W, H, inset), W, H, Math.round(count * STEP ** (-2 * l) / area))) {
      const at = y * W + x;
      let mx = 0, my = 0;
      for (let v = -15; v <= 15; v++) {
        const r = Math.sqrt(225 - v * v) | 0;
        for (let u = -r; u <= r; u++) { const p = b[at + v * W + u]; mx += u * p; my += v * p; }
      }
      const bin = (Math.round(Math.atan2(my, mx) / (2 * Math.PI) * BINS) + BINS) % BINS, o = PATTERN[bin];
      turn.push(bin);
      for (let k = 0, q = 0; k < WORDS; k++) {
        let bits = 0;
        for (let j = 0; j < 32; j++, q += 4)
          bits = (bits << 1) | (b[at + o[q + 1] * W + o[q]] < b[at + o[q + 3] * W + o[q + 2]] ? 1 : 0);
        desc.push(bits >>> 0);
      }
      xy.push((x + .5) * w / W, (y + .5) * h / H);
    }
  }
  return { n: turn.length, w, h, xy: Float32Array.from(xy), turn: Uint8Array.from(turn), desc: Uint32Array.from(desc) };
}

const pop = v => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };

// ---- index file: [json length][json, padded][descriptors][xy as Uint16][orientations] ----
export function pack(items) {
  const head = new TextEncoder().encode(JSON.stringify(items.map(({ image, f }) => [image, f.n, f.w, f.h])));
  const len = Math.ceil(head.length / 4) * 4, n = items.reduce((s, i) => s + i.f.n, 0);
  const out = new Uint8Array(4 + len + n * (WORDS * 4 + 5)).fill(32);
  new DataView(out.buffer).setUint32(0, len, true);
  out.set(head, 4);
  let p = 4 + len;
  const add = a => { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), p); p += a.byteLength; };
  for (const { f } of items) add(f.desc);
  for (const { f } of items) add(Uint16Array.from(f.xy, Math.round));
  for (const { f } of items) add(f.turn);
  return out;
}

export function unpack(buf) {
  const len = new DataView(buf).getUint32(0, true);
  const photos = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))).map(([image, n, w, h]) => ({ image, n, w, h }));
  const n = photos.reduce((s, p) => s + p.n, 0), owner = new Uint16Array(n), at = 4 + len, xy = at + n * WORDS * 4;
  let j = 0;
  photos.forEach((p, k) => { owner.fill(k, j, j += p.n); });
  return { photos, owner, n, desc: new Uint32Array(buf, at, n * WORDS), xy: new Uint16Array(buf, xy, n * 2), turn: new Uint8Array(buf, xy + n * 4, n) };
}

// ---- nearest neighbours: WebAssembly SIMD where available, plain JavaScript otherwise ----
export async function searcher(index, wasm) {
  try {
    const memory = new WebAssembly.Memory({ initial: Math.ceil((index.desc.byteLength + 262144) / 65536) });
    const { instance } = await WebAssembly.instantiate(wasm, { env: { memory } });
    const Q = 1024, D = Q + 1500 * 32, C = D + index.desc.byteLength, O = C + index.photos.length * 4, words = new Uint32Array(memory.buffer);
    words.set(index.desc, D / 4);
    words.set(index.photos.map(p => p.n), C / 4);
    return f => {
      words.set(f.desc, Q / 4);
      instance.exports.nearest(Q, f.n, D, C, index.photos.length, O);
      return new Int32Array(memory.buffer, O, f.n * 3);
    };
  } catch { return f => search(index, f); }
}

function search({ desc: D, owner, n }, q) {
  const out = new Int32Array(q.n * 3);
  for (let i = 0; i < q.n; i++) {
    const [a, b, c, d, e, f, g, h] = q.desc.subarray(i * 8, i * 8 + 8);
    let d1 = 72, j1 = -1, d2 = 72;
    for (let j = 0, p = 0; j < n; j++, p += 8) {
      let s = pop(a ^ D[p]) + pop(b ^ D[p + 1]) + pop(c ^ D[p + 2]);
      if (s > 38) continue;
      s += pop(d ^ D[p + 3]) + pop(e ^ D[p + 4]) + pop(f ^ D[p + 5]) + pop(g ^ D[p + 6]) + pop(h ^ D[p + 7]);
      if (s < d1) { if (j1 >= 0 && owner[j] !== owner[j1]) d2 = d1; d1 = s; j1 = j; }
      else if (s < d2 && owner[j] !== owner[j1]) d2 = s;
    }
    out.set([j1, d1, d2], i * 3);
  }
  return out;
}

/**
 * The photograph at the centre of the frame, or null: { image, score }.
 * score is how many features agree on one view of that photograph.
 */
export function identify(index, q, nearest) {
  const near = nearest(q), pairs = new Map();
  for (let i = 0; i < q.n; i++) {
    const j = near[3 * i], d1 = near[3 * i + 1];
    if (j < 0 || d1 > MAX_DISTANCE || d1 > RATIO * near[3 * i + 2]) continue;
    const k = index.owner[j];
    if (!pairs.has(k)) pairs.set(k, []);
    pairs.get(k).push([q.xy[2 * i], q.xy[2 * i + 1], index.xy[2 * j], index.xy[2 * j + 1], (q.turn[i] - index.turn[j] + BINS) % BINS]);
  }
  let best = null;
  for (const [k, all] of pairs) {
    const m = sameTurn(all);
    if (m.length < 4) continue;
    const { image, w, h } = index.photos[k], v = view(m, q.w / 2, q.h / 2);
    // Prints hang side by side, so others are often in the frame too
    if (!v || v.x < -.04 * w || v.x > 1.04 * w || v.y < -.04 * h || v.y > 1.04 * h) continue;
    if (!best || v.score > best.score) best = { image, score: v.score };
  }
  return best;
}
const MAX_DISTANCE = 72, RATIO = .92;

// True matches are all rotated by about the same amount
function sameTurn(m) {
  let best = [];
  for (let b = 0; b < BINS; b++) {
    const s = m.filter(p => { const d = Math.abs(p[4] - b); return Math.min(d, BINS - d) <= 2; });
    if (s.length > best.length) best = s;
  }
  return best;
}

// The affine view most matches agree on, and where the frame's centre falls in the photograph
function view(m, cx, cy) {
  const n = m.length, r = random(n), TOL = 11 * 11;
  let best = null;
  for (let t = 0; t < 600; t++) {
    const A = m[r() * n | 0], B = m[r() * n | 0], C = m[r() * n | 0];
    const x1 = B[0] - A[0], y1 = B[1] - A[1], x2 = C[0] - A[0], y2 = C[1] - A[1], det = x1 * y2 - x2 * y1;
    if (Math.abs(det) < 600) continue;
    const u1 = B[2] - A[2], v1 = B[3] - A[3], u2 = C[2] - A[2], v2 = C[3] - A[3];
    const a = (u1 * y2 - u2 * y1) / det, b = (u2 * x1 - u1 * x2) / det, c = (v1 * y2 - v2 * y1) / det, d = (v2 * x1 - v1 * x2) / det;
    // Reject mirrored, extreme or strongly skewed views
    const area = a * d - b * c, size = a * a + b * b + c * c + d * d;
    if (area < .1 || area > 14 || size > 2.8 * area) continue;
    const fit = p => {
      const X = p[0] - A[0], Y = p[1] - A[1], ex = a * X + b * Y + A[2] - p[2], ey = c * X + d * Y + A[3] - p[3];
      return ex * ex + ey * ey < TOL;
    };
    let hits = 0;
    for (const p of m) if (fit(p)) hits++;
    if (hits < 4 || (best && hits <= best.score)) continue;
    // Count each spot once, however many scales it was seen at
    const score = new Set(m.filter(fit).map(p => (p[2] >> 3) * 1000 + (p[3] >> 3))).size;
    if (!best || score > best.score) best = { score, x: a * (cx - A[0]) + b * (cy - A[1]) + A[2], y: c * (cx - A[0]) + d * (cy - A[1]) + A[3] };
  }
  return best;
}
