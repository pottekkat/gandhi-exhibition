// The camera scanner: opens the camera, recognises the photograph in the
// square, and shows its caption. Everything happens on the phone.
const $ = s => document.querySelector(s);
const main = $('.scanner'), video = $('video'), aim = $('.aim'), status = $('.status'), sheet = $('.sheet'), problem = $('.problem'), file = $('input[type=file]');
const SIZE = 480, HOME = $('.close').href;
const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });

const HINTS = [
  [0, 'Fit one photograph in the square'],
  [5, 'Move closer, so it fills the square'],
  [10, 'If there is glare, step a little to one side'],
  [16, 'Hold still for a moment'],
  [22, 'Not finding it? Look in All photographs'],
];

// ---- recognition ----
let worker, ready, captions, seq = 0;
const waiting = new Map();

function load() {
  worker?.terminate();
  waiting.clear();
  worker = new Worker(main.dataset.worker);
  const engine = new Promise((resolve, reject) => {
    worker.onerror = reject;
    worker.onmessage = ({ data }) => {
      if (data.ready) resolve();
      else if (data.failed) reject(Error('index'));
      else { waiting.get(data.id)?.(data.image); waiting.delete(data.id); }
    };
  });
  const absolute = url => new URL(url, location).href;
  worker.postMessage({ index: absolute(main.dataset.index), wasm: absolute(main.dataset.wasm) });
  const text = fetch(main.dataset.captions).then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(c => { captions = c; });
  ready = Promise.all([engine, text]);
  ready.catch(() => {}); // reported where it is awaited
}

function recognise(source, sx, sy, sw, sh, still = false) {
  const k = SIZE / Math.min(sw, sh), w = Math.round(sw * k), h = Math.round(sh * k), id = ++seq;
  canvas.width = w; canvas.height = h;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data.buffer;
  return new Promise(resolve => { waiting.set(id, resolve); worker.postMessage({ rgba, w, h, id, still }, [rgba]); });
}

// ---- screens ----
const show = state => { main.dataset.state = state; };
const say = text => { if (status.textContent !== text) status.textContent = text; };

function fail(title, text) {
  stop();
  problem.querySelector('h2').textContent = title;
  problem.querySelector('p').textContent = text;
  show('problem');
}

// The open caption lives in the address, so the phone's Back button closes it
function render() {
  const id = location.hash.slice(1);
  const [image, photo] = Object.entries(captions ?? {}).find(([, p]) => p.id === id) ?? [];
  if (!photo) {
    sheet.hidden = true;
    if (main.dataset.state === 'result') stream ? scan() : begin();
    return;
  }
  shown = image;
  const img = sheet.querySelector('img');
  img.removeAttribute('src');
  img.width = photo.w; img.height = photo.h; img.src = photo.src;
  sheet.querySelector('.en').textContent = photo.en;
  sheet.querySelector('.ml').textContent = photo.ml;
  sheet.querySelector('.ml').hidden = !photo.ml;
  sheet.hidden = false;
  sheet.querySelector('.body').scrollTop = 0;
  show('result');
  say('');
  video.pause();
  sheet.focus({ preventScroll: true });
}

function found(image) {
  navigator.vibrate?.(40);
  history.pushState({ sheet: true }, '', '#' + captions[image].id);
  render();
}

function again() {
  if (sheet.hidden) return; // a second tap must not go back twice
  sheet.hidden = true;
  if (history.state?.sheet) return history.back();
  history.replaceState(null, '', location.pathname);
  render();
}

// ---- camera ----
let stream = null, opening = false, loop = 0, shown = null;

async function begin() {
  if (stream || opening) return;
  opening = true;
  show('scanning');
  say('Opening the camera');
  const asking = setTimeout(() => say('Allow the camera to continue'), 1200);
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(Error(), { name: 'Unsupported' });
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    clearTimeout(asking);
    opening = false;
    if (document.hidden || main.dataset.state !== 'scanning') { s.getTracks().forEach(t => t.stop()); return; }
    stream = s;
    s.getVideoTracks()[0].addEventListener('ended', () => { if (stream === s) { stop(); if (main.dataset.state === 'scanning') fail('The camera stopped', 'Another app may be using it.'); } });
    video.srcObject = s;
    scan();
  } catch (e) {
    clearTimeout(asking);
    opening = false;
    if (e.name === 'NotAllowedError') fail('The camera is blocked', 'Allow camera access for this site in your browser settings, then try again.');
    else if (e.name === 'Unsupported') fail('This browser cannot open the camera here', 'Open this page in Safari or Chrome, or take a picture.');
    else fail('The camera did not open', 'Another app may be using it. Close it and try again.');
  }
}

function stop() {
  loop++;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  video.srcObject = null;
}

// The part of the video that lies behind the square, plus a small margin
function square() {
  const v = video.getBoundingClientRect(), a = aim.getBoundingClientRect(), W = video.videoWidth, H = video.videoHeight;
  const k = Math.max(v.width / W, v.height / H), side = Math.min(W, H, a.width * 1.1 / k);
  const x = W / 2 + (a.left + a.width / 2 - v.left - v.width / 2) / k, y = H / 2 + (a.top + a.height / 2 - v.top - v.height / 2) / k;
  return [Math.max(0, Math.min(W - side, x - side / 2)), Math.max(0, Math.min(H - side, y - side / 2)), side, side];
}

const pause = ms => new Promise(r => setTimeout(r, ms));

async function scan() {
  const me = ++loop;
  show('scanning');
  video.play().catch(() => {});
  let slow = setTimeout(() => { if (me === loop) say('Getting ready'); }, 300);
  try { await ready; } catch {
    if (me === loop) fail('The scanner did not load', 'Check your connection and try again.');
    return;
  } finally { clearTimeout(slow); }
  if (me !== loop) return;

  let since = performance.now(), away = 0;
  while (me === loop && main.dataset.state === 'scanning') {
    if (video.readyState < 2 || !video.videoWidth) { await pause(60); continue; }
    const image = await recognise(video, ...square());
    if (me !== loop || main.dataset.state !== 'scanning') return;
    // Do not reopen the caption just closed until the camera has moved off it
    if (shown) {
      away = image === shown ? 0 : away + 1;
      if (away >= 3 || (image && image !== shown)) { shown = null; since = performance.now(); }
    }
    if (image && !shown) return found(image);
    const s = (performance.now() - since) / 1000;
    say(shown ? 'Point at another photograph' : HINTS.findLast(h => s >= h[0])[1]);
    await pause(60);
  }
}

// ---- a single picture, for when live video is not possible ----
file.addEventListener('change', async () => {
  const f = file.files[0];
  file.value = '';
  if (!f) return;
  const [h, p] = [problem.querySelector('h2'), problem.querySelector('p')];
  h.textContent = 'Looking'; p.textContent = '';
  try {
    await ready.catch(() => { load(); return ready; }); // try again if it did not load
    const img = await createImageBitmap(f), w = img.width, H = img.height;
    for (const c of [1, .7, .5]) {
      const image = await recognise(img, w * (1 - c) / 2, H * (1 - c) / 2, w * c, H * c, true);
      if (image) return found(image);
    }
    h.textContent = 'No match'; p.textContent = 'Take the picture closer, with one photograph filling the screen and no glare.';
  } catch { h.textContent = 'That did not work'; p.textContent = 'Check your connection, then take another picture.'; }
});

// ---- start ----
$('#start').addEventListener('click', begin);
$('#retry').addEventListener('click', () => { ready.catch(load).then(begin); });
$('#again').addEventListener('click', again);
$('.dismiss').addEventListener('click', again);
main.addEventListener('click', e => { if (!sheet.hidden && !e.target.closest('.sheet, .close')) again(); }); // tap beside the caption
addEventListener('popstate', render);
addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) again(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
  else if (main.dataset.state === 'scanning') begin();
});
addEventListener('pagehide', stop);
addEventListener('pageshow', e => { if (e.persisted && main.dataset.state === 'scanning') begin(); });

load();
(async () => {
  if (location.hash) { await ready.catch(() => {}); render(); if (!sheet.hidden) return; }
  // Skip the introduction for people who tapped the camera button on this site
  const granted = await navigator.permissions?.query({ name: 'camera' }).then(p => p.state === 'granted', () => false);
  if (granted || (document.referrer && document.referrer.startsWith(HOME))) begin();
})();
