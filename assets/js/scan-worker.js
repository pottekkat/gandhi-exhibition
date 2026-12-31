// Recognises photographs off the main thread, so the camera view stays smooth.
import { extract, unpack, searcher, identify } from './features.js';

const SURE = 8;   // enough agreement in a single frame
const LIKELY = 4; // needs the next frame to agree as well
let ready, last = { image: null, sum: 0 };

onmessage = async ({ data }) => {
  if (data.index) {
    ready = Promise.all([data.index, data.wasm].map(url => fetch(url).then(r => { if (!r.ok) throw Error(r.status); return r.arrayBuffer(); })))
      .then(async ([bin, wasm]) => { const index = unpack(bin); return { index, nearest: await searcher(index, wasm) }; });
    ready.then(() => postMessage({ ready: true }), () => postMessage({ failed: true }));
    return;
  }
  const { index, nearest } = await ready, { rgba, w, h, id, still } = data;
  const px = new Uint8Array(rgba), gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
  const hit = identify(index, extract(gray, w, h, { count: 700 }), nearest);

  let image = null;
  if (!hit || hit.score < LIKELY) last = { image: null, sum: 0 };
  else {
    last = { image: hit.image, sum: hit.score + (last.image === hit.image && !still ? last.sum : 0) };
    if (hit.score >= SURE || last.sum >= SURE + 2) image = hit.image;
  }
  postMessage({ id, image });
};
