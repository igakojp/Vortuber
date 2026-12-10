// Control window: camera + mic -> tracking -> avatar preview, and sends the
// pose (numbers only) to the local server for the OBS page.

import { loadSettings, saveSettings } from './settings.js';
import { Stage } from './stage.js';
import { Tracker, MicLevel, backgroundSafeTicker } from './tracking.js';
import { solve, solveNeutral, Smoother, compactPose, emptyPose } from './solver.js';

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const setStatus = (msg, bad = false) => { statusEl.textContent = msg; statusEl.classList.toggle('bad', bad); };

const settings = await loadSettings();
const stage = new Stage($('avatarCanvas'), { transparent: true }); // shows what OBS will see
const tracker = new Tracker($('video'));
const mic = new MicLevel();
const smoother = new Smoother();
let rigMap = null;
let pose = emptyPose();
let lastRaw = null;
let lastTick = performance.now();
let posting = false;

$('obsUrl').textContent = `${location.origin}/obs`;
$('copyObs').onclick = async () => {
  try { await navigator.clipboard.writeText(`${location.origin}/obs`); $('copyObs').textContent = 'Copied'; }
  catch { $('copyObs').textContent = 'Select and copy'; }
  setTimeout(() => { $('copyObs').textContent = 'Copy'; }, 1500);
};

// ---------------------------------------------------------------- settings UI

function bindSettings() {
  const checks = ['mirror', 'wrists', 'fullBody', 'idle', 'showLandmarks'];
  const ranges = ['smoothing', 'micGain', 'micThreshold'];
  const selects = ['mouthSource', 'cameraPreset', 'panicMode', 'faceMode'];
  for (const k of checks) {
    $(k).checked = settings[k];
    $(k).onchange = () => { settings[k] = $(k).checked; if (k === 'mirror') smoother.reset(); changed(); };
  }
  for (const k of ranges) {
    const show = () => { $(k + 'Out').textContent = Number(settings[k]).toFixed(2); };
    $(k).value = settings[k]; show();
    $(k).oninput = () => { settings[k] = parseFloat($(k).value); show(); changed(); };
  }
  for (const k of selects) {
    $(k).value = settings[k];
    $(k).onchange = () => { settings[k] = $(k).value; if (k === 'faceMode') stage.avatar?.applyLook(settings); changed(); };
  }
  $('trackingFps').value = String(settings.trackingFps);
  $('trackingFps').onchange = () => { settings.trackingFps = parseInt($('trackingFps').value, 10); ticker.setFps(settings.trackingFps); changed(); };
  $('userId').value = settings.userId;
  $('userId').oninput = () => { settings.userId = $('userId').value.replace(/\D/g, '').slice(0, 20); $('userId').value = settings.userId; changed(); };
  for (const [id, key] of [['cSkin', 'skin'], ['cShirt', 'shirt'], ['cPants', 'pants']]) {
    $(id).value = settings.colors[key];
    $(id).oninput = () => { settings.colors[key] = $(id).value; stage.avatar?.applyLook(settings); changed(); };
  }
  $('avatarModel').onchange = async () => { settings.avatarModel = $('avatarModel').value; changed(0); await applyAvatar(); };
  $('loadOutfit').onclick = loadOutfit;
  $('clearOutfit').onclick = async () => { settings.outfit = null; changed(0); await applyAvatar(); showOutfit(); };
  $('userId').onkeydown = (e) => { if (e.key === 'Enter') loadOutfit(); };
  $('panic').onclick = togglePanic;
  $('calibrate').onclick = calibrate;
  $('resetCal').onclick = () => { settings.calibration = null; smoother.reset(); changed(0); setStatus('Calibration reset'); };
}

function changed(delay) { saveSettings(settings, delay); }

function togglePanic() {
  settings.panic = settings.panic === 'off' ? settings.panicMode : 'off';
  const on = settings.panic !== 'off';
  $('panic').classList.toggle('active', on);
  $('panic').textContent = on ? 'Resume' : 'Panic';
  $('panicBadge').hidden = !on;
  $('panicBadge').textContent = settings.panic === 'hide' ? 'Avatar hidden on stream' : 'Avatar frozen on stream';
  changed(0);
}

const TYPE_NAMES = { shirt: 'Shirt', pant: 'Pants', face: 'Face', hat: 'Hat', hair: 'Hair',
  face_accessory: 'Face accessory', back_accessory: 'Back accessory' };

function showOutfit(note) {
  const list = $('outfitItems');
  list.replaceChildren();
  const o = settings.outfit;
  if (!o) { $('outfitStatus').textContent = note || 'No outfit loaded. Type your user ID and press Load outfit.'; return; }
  for (const it of o.items) {
    const li = document.createElement('li');
    const name = document.createElement('span'); name.textContent = it.name || `Item ${it.id}`;
    const type = document.createElement('span'); type.textContent = `${TYPE_NAMES[it.type] || it.type} #${it.id}`;
    li.append(name, type);
    list.append(li);
  }
  $('outfitStatus').textContent = note || `Outfit (${o.body_type} body, ${o.items.length} items).`;
}

async function loadOutfit() {
  const id = settings.userId;
  if (!id) { showOutfit('Type your user ID first.'); return; }
  $('loadOutfit').disabled = true;
  showOutfit('Loading outfit...');
  try {
    const res = await (await fetch(`/api/vortex/outfit/${encodeURIComponent(id)}`)).json();
    if (!res.ok) { showOutfit(`Could not load the outfit: ${res.error}`); return; }
    settings.outfit = res.outfit;
    // Use the matching body model if it is in the avatars folder.
    const model = `${res.outfit.body_type}.glb`;
    if ([...$('avatarModel').options].some((o) => o.value === model)) {
      settings.avatarModel = model;
      $('avatarModel').value = model;
    }
    changed(0);
    await applyAvatar();
    showOutfit(res.cached ? `Offline: showing the saved copy of this outfit (${res.error}).` : undefined);
  } catch (err) {
    showOutfit(`Could not load the outfit: ${err.message}`);
  } finally {
    $('loadOutfit').disabled = false;
  }
}

async function applyAvatar() {
  const msg = await stage.setAvatar(settings, rigMap);
  $('colorRow').hidden = settings.avatarModel !== 'builtin' || Boolean(settings.outfit?.body_colors?.length);
  $('avatarReport').textContent = msg || '';
}

async function loadAvatarList() {
  let models = [];
  try {
    const res = await (await fetch('/api/avatars')).json();
    models = res.models || [];
    rigMap = res.rigMap;
  } catch { /* server offline */ }
  const sel = $('avatarModel');
  sel.innerHTML = '';
  sel.append(new Option('Built-in block avatar', 'builtin'));
  for (const m of models) sel.append(new Option(m, m));
  if (![...sel.options].some((o) => o.value === settings.avatarModel)) settings.avatarModel = 'builtin';
  sel.value = settings.avatarModel;
}

async function calibrate() {
  const btn = $('calibrate');
  btn.disabled = true;
  for (let i = 3; i > 0; i--) { setStatus(`Calibrating in ${i}... sit normally and look at the screen`); await sleep(1000); }
  const neutral = lastRaw ? solveNeutral(lastRaw, settings.mirror) : {};
  btn.disabled = false;
  if (!neutral.head && !neutral.torso) { setStatus('Calibration failed: no face or body seen', true); return; }
  settings.calibration = { ...(settings.calibration || {}), ...neutral };
  smoother.reset();
  changed(0);
  setStatus(`Calibrated (${[neutral.head && 'face', neutral.torso && 'body'].filter(Boolean).join(' and ')})`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- tracking loop

let busyUntil = 0;
function tick() {
  const now = performance.now();
  // On a slow PC ticks pile up while tracking runs; skip the stale ones so the
  // window stays responsive instead of falling further and further behind.
  if (now < busyUntil) return;
  const dt = Math.min(0.2, (now - lastTick) / 1000);
  lastTick = now;
  let raw = null;
  try { raw = tracker.detect(now); } catch (err) { console.error(err); }
  const micLevel = mic.read(settings.micGain, settings.micThreshold);
  $('mMic').style.width = `${Math.round(micLevel * 100)}%`;

  if (raw) {
    lastRaw = raw;
    const solved = solve(raw, settings);
    // Mouth: camera, mic or both (the louder of the two).
    const cam = solved.face.mouth;
    solved.face.mouth = settings.mouthSource === 'mic' ? micLevel
      : settings.mouthSource === 'camera' ? cam : Math.max(cam, micLevel);
    pose = smoother.update(solved, settings.smoothing, dt);
    $('mFace').classList.toggle('on', solved.tracked.face);
    $('mBody').classList.toggle('on', solved.tracked.body);
    if (settings.showLandmarks) drawLandmarks(raw); else clearOverlay();
  } else if (!tracker.ready) {
    pose.face.mouth = settings.mouthSource !== 'camera' ? micLevel : 0;
  }
  sendPose();
  const end = performance.now();
  busyUntil = end + Math.max(0, (end - now) - 1000 / settings.trackingFps) * 0.5;
}

function sendPose() {
  if (posting) return; // never queue up frames
  posting = true;
  fetch('/api/pose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...compactPose(pose), at: Date.now() }),
  }).catch(() => {}).finally(() => { posting = false; });
}

// ---------------------------------------------------------------- drawing

const overlay = $('overlay');
const octx = overlay.getContext('2d');
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [15, 19], [16, 20]];

function clearOverlay() { octx.clearRect(0, 0, overlay.width, overlay.height); }

function drawLandmarks(raw) {
  const w = overlay.width = overlay.clientWidth * devicePixelRatio;
  const h = overlay.height = overlay.clientHeight * devicePixelRatio;
  octx.clearRect(0, 0, w, h);
  const mirror = settings.mirror;
  const X = (x) => (mirror ? 1 - x : x) * w;
  const body = raw.pose?.landmarks?.[0];
  if (body) {
    octx.strokeStyle = '#4fd1ff'; octx.lineWidth = 3 * devicePixelRatio;
    for (const [a, b] of BONES) {
      if ((body[a].visibility ?? 1) < 0.5 || (body[b].visibility ?? 1) < 0.5) continue;
      octx.beginPath(); octx.moveTo(X(body[a].x), body[a].y * h); octx.lineTo(X(body[b].x), body[b].y * h); octx.stroke();
    }
  }
  const face = raw.face?.faceLandmarks?.[0];
  if (face) {
    octx.fillStyle = '#ffd34f';
    for (let i = 0; i < face.length; i += 4) octx.fillRect(X(face[i].x) - 1, face[i].y * h - 1, 2, 2);
  }
}

let lastFrame = performance.now();
function renderLoop(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  $('video').classList.toggle('mirrored', settings.mirror);
  stage.render(pose, settings, dt);
  requestAnimationFrame(renderLoop);
}

// ---------------------------------------------------------------- start

bindSettings();
showOutfit();
await loadAvatarList();
await applyAvatar();
if (settings.panic !== 'off') { const mode = settings.panic; settings.panic = 'off'; settings.panicMode = mode; togglePanic(); }
requestAnimationFrame(renderLoop);
const ticker = backgroundSafeTicker(settings.trackingFps, tick);

document.addEventListener('click', () => mic.ctx?.resume?.(), { once: true });

(async () => {
  setStatus('Asking for camera access...');
  try {
    await tracker.startCamera();
  } catch (err) {
    console.error(err);
    setStatus('No camera: allow camera access and reload (idle animation still runs)', true);
  }
  try {
    await mic.start();
  } catch (err) {
    console.warn('No microphone', err);
  }
  if (!tracker.video.srcObject) return;
  try {
    await tracker.loadModels(setStatus);
    setStatus(`Tracking (${tracker.delegate}). Add ${location.origin}/obs to OBS as a Browser Source.`);
  } catch (err) {
    console.error(err);
    setStatus('Tracking models failed to load. Restart VorTuber with an internet connection once.', true);
  }
})();
