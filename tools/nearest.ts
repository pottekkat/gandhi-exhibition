// AssemblyScript, compiled to WebAssembly by index-photos.mjs.
// For each camera feature: the closest feature in the index, its distance, and
// the closest distance found in any other photograph.
export function nearest(q: usize, qn: i32, d: usize, counts: usize, photos: i32, out: usize): void {
  for (let i = 0; i < qn; i++, q += 32, out += 12) {
    const a = v128.load(q), b = v128.load(q, 16);
    let d1 = 256, d2 = 256, j1 = -1, p = d, j = 0;
    for (let k = 0; k < photos; k++) {
      const end = j + load<i32>(counts + (<usize>k << 2));
      let m = 256, mj = -1;
      for (; j < end; j++, p += 32) {
        const bits = i8x16.add(i8x16.popcnt(v128.xor(a, v128.load(p))), i8x16.popcnt(v128.xor(b, v128.load(p, 16))));
        const s = i32x4.extadd_pairwise_i16x8_u(i16x8.extadd_pairwise_i8x16_u(bits));
        const t = i32x4.add(s, v128.shuffle<i32>(s, s, 2, 3, 0, 1));
        const n = i32x4.extract_lane(t, 0) + i32x4.extract_lane(t, 1);
        if (n < m) { m = n; mj = j; }
      }
      if (m < d1) { d2 = d1; d1 = m; j1 = mj; } else if (m < d2) d2 = m;
    }
    store<i32>(out, j1); store<i32>(out, d1, 4); store<i32>(out, d2, 8);
  }
}
