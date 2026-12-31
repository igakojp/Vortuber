// VorTuber control page: pick an avatar and a camera, track the body, and drive the preview + OBS overlays.
import { createStage, searchUsers } from './avatar.js';
import { createTracker, SKELETON, HAND_LINES } from './tracker.js';
import { createLink } from './link.js';
import { startVoice } from './voice.js';

const $ = (id) => document.getElementById(id);
const STORE = 'vortuber:settings';
const defaults = {
  userId: 1, cameraId: '', mirror: true, model: 'auto', trackHands: true, trackFace: true,
  reach: 1, depth: 1, follow: 0.6, bodyMove: 1, legs: true, smoothing: 0.4, twist: false,
  framing: 'full', zoom: 1, lift: 0,
  micId: '', micThreshold: 0.45, talkFace: 354, autoStart: false, tab: 'setup',
};
const S = { ...defaults, ...readStore() };
if (!S.v2) { S.model = 'heavy'; S.v2 = true; } // upgrade older saved settings to the best model
if (!S.v4) { if (S.model === 'heavy') S.model = 'auto'; S.v4 = true; } // Automatic starts at the best one
if (!S.v3) { S.twist = false; S.v3 = true; } // arms follow the arm line now, so the wrist twist starts off
function readStore() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } }
function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {} }

const stage = createStage($('stage'), { transparent: true, maxFps: 30 });
const link = createLink(() => {});
link.onStatus((ok) => {
  $('linkStatus').textContent = ok ? 'Connected' : 'VorTuber is not running';
  $('linkStatus').classList.toggle('ok', ok);
  if (ok) sendConfig();
});

const viewOf = () => ({ framing: S.framing, zoom: S.zoom, lift: S.lift, smoothing: S.smoothing * 0.6 });
function sendConfig() { link.send({ type: 'config', userId: S.userId, view: viewOf(), talkFace: S.talkFace }); }
function applyView() { stage.setView(viewOf()); sendConfig(); }

// ---------- Avatar ----------
async function loadUser(id, name) {
  $('userMsg').classList.remove('bad');
  $('userMsg').textContent = 'Loading avatar…';
  try {
    await stage.loadUser(id);
    if (Number(id) !== S.userId || name) S.userName = name || '';
    S.userId = Number(id);
    save();
    sendConfig();
    $('userMsg').textContent = `Showing ${name ? `${name} (#${id})` : `user #${id}`}.`;
  } catch (e) {
    $('userMsg').classList.add('bad');
    $('userMsg').textContent = `Couldn't load that avatar: ${e.message}`;
  }
}

let searchRun = 0;
async function findUser() {
  const run = ++searchRun;
  const q = $('userQuery').value.trim();
  const list = $('userResults');
  list.replaceChildren();
  if (!q) return;
  const found = await searchUsers(q).catch(() => []);
  if (run !== searchRun) return; // something else was typed meanwhile
  const choose = (id, name) => { searchRun++; list.replaceChildren(); $('userQuery').value = ''; loadUser(id, name); };
  const rows = found.slice(0, 20).map((u) => ({ id: u.id, name: u.username || '(no name)', real: u.username }));
  if (/^\d+$/.test(q)) rows.unshift({ id: Number(q), name: 'Use this ID' });
  $('userMsg').classList.remove('bad');
  if (!rows.length) $('userMsg').textContent = `No player called "${q}".`;
  list.replaceChildren(...rows.map((u) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    const id = document.createElement('span');
    id.textContent = `#${u.id}`;
    b.append(u.name, id);
    b.onclick = () => choose(u.id, u.real);
    li.append(b);
    return li;
  }));
}
let searchTimer = 0;
$('userQuery').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(findUser, 300); });
$('userQuery').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  clearTimeout(searchTimer);
  await findUser();
  $('userResults').querySelector('button')?.focus();
});

// ---------- Tabs ----------
const TABS = ['setup', 'voice', 'move', 'view'];
function showTab(name) {
  S.tab = TABS.includes(name) ? name : 'setup';
  save();
  for (const t of TABS) {
    $(`tab-${t}`).setAttribute('aria-selected', String(t === S.tab));
    $(`tab-${t}`).tabIndex = t === S.tab ? 0 : -1;
    $(`page-${t}`).hidden = t !== S.tab;
  }
}
TABS.forEach((t, i) => {
  $(`tab-${t}`).onclick = () => showTab(t);
  $(`tab-${t}`).addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(i + step + TABS.length) % TABS.length];
    showTab(next);
    $(`tab-${next}`).focus();
  });
});
showTab(S.tab);
// ---------- Settings controls ----------
function bindRange(id, fmt, after) {
  const el = $(id);
  const out = $(`${id}Out`);
  el.value = S[id];
  const show = () => { out.textContent = fmt(Number(el.value)); };
  show();
  el.addEventListener('input', () => { S[id] = Number(el.value); show(); save(); after && after(); });
}
const pct = (v) => `${Math.round(v * 100)}%`;
bindRange('reach', pct, pushTracker);
bindRange('depth', pct, pushTracker);
bindRange('follow', pct, pushTracker);
bindRange('bodyMove', pct, pushTracker);
bindRange('smoothing', pct, () => { pushTracker(); applyView(); });
bindRange('zoom', (v) => `${v.toFixed(2)}×`, applyView);
bindRange('lift', (v) => v.toFixed(1), applyView);

for (const id of ['mirror', 'twist', 'legs']) {
  $(id).checked = S[id];
  $(id).addEventListener('change', () => { S[id] = $(id).checked; save(); pushTracker(); syncMirror(); });
}
function syncFraming() { for (const b of $('framing').children) b.setAttribute('aria-pressed', String(b.value === S.framing)); }
for (const b of $('framing').children) b.onclick = () => { S.framing = b.value; save(); syncFraming(); applyView(); };
syncFraming();
$('autoStart').checked = S.autoStart;
$('autoStart').addEventListener('change', () => { S.autoStart = $('autoStart').checked; save(); });

// "Reset" buttons put their settings back and let each control's own handler do the rest.
for (const b of document.querySelectorAll('[data-reset]')) {
  b.onclick = () => {
    for (const id of b.dataset.reset.split(' ')) {
      if (S[id] === defaults[id]) continue;
      if (id === 'framing') { S.framing = defaults.framing; syncFraming(); applyView(); continue; }
      const el = $(id);
      if (el.type === 'checkbox') el.checked = defaults[id]; else el.value = defaults[id];
      el.dispatchEvent(new Event(el.type === 'range' ? 'input' : 'change'));
    }
  };
}
$('model').value = S.model;
$('model').addEventListener('change', () => { S.model = $('model').value; save(); if (stream) startCamera(); });
for (const id of ['trackHands', 'trackFace']) {
  $(id).checked = S[id];
  $(id).addEventListener('change', () => { S[id] = $(id).checked; save(); if (stream) startCamera(); });
}
const obsUrl = `${location.origin}/overlay.html`;
$('obsUrl').value = obsUrl;
$('copyUrl').onclick = async () => {
  try { await navigator.clipboard.writeText(obsUrl); $('copyUrl').textContent = 'Copied'; }
  catch { $('obsUrl').select(); document.execCommand('copy'); $('copyUrl').textContent = 'Copied'; }
  setTimeout(() => { $('copyUrl').textContent = 'Copy'; }, 1500);
};

function syncMirror() { document.querySelector('.cam').classList.toggle('mirrored', S.mirror); }
syncMirror();

// The camera picture only shows while this button is held. Tracking works either way.
const peek = $('peek');
const showPicture = (on) => document.querySelector('.cam').classList.toggle('showing', on);
peek.addEventListener('pointerdown', (e) => { if (e.button === 0) { peek.setPointerCapture(e.pointerId); showPicture(true); } });
peek.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); showPicture(true); } });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'keyup', 'blur']) peek.addEventListener(ev, () => showPicture(false));
peek.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('blur', () => showPicture(false));
document.addEventListener('visibilitychange', () => showPicture(false));

// ---------- Camera + tracking ----------
let tracker = null;
let trackerModel = null;
let stream = null;
let running = false;
let camRun = 0; // goes up on every start and stop, so an older start can tell it was replaced
function showCamera(state) {
  $('camToggle').setAttribute('aria-pressed', String(state !== 'Off'));
  $('camState').textContent = state;
  document.querySelector('.cam').hidden = state === 'Off';
}
const video = $('video');

async function listCameras() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const sel = $('cameraSelect');
  sel.innerHTML = '';
  if (!devices.length) { sel.innerHTML = '<option value="">No cameras found</option>'; return; }
  devices.forEach((d, i) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    const same = devices.slice(0, i).filter((x) => x.label === d.label).length;
    o.textContent = d.label ? d.label + (same ? ` (${same + 1})` : '') : `Camera ${i + 1}`;
    sel.append(o);
  });
  if (devices.some((d) => d.deviceId === S.cameraId)) sel.value = S.cameraId;
}
$('cameraSelect').addEventListener('change', () => {
  S.cameraId = $('cameraSelect').value;
  save();
  if (stream) startCamera();
});

function stopCamera() {
  camRun++;
  showPicture(false);
  running = false;
  showCamera('Off');
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  stage.setPose(null);
  link.send({ type: 'pose', pose: null });
  $('fps').textContent = '';
  const ctx = $('overlay').getContext('2d');
  ctx.clearRect(0, 0, $('overlay').width, $('overlay').height);
}

// Some webcams fail to start at 720p, or need a moment after another app lets go of them, so try twice.
async function openCamera(run) {
  const deviceId = S.cameraId ? { exact: S.cameraId } : undefined;
  const open = (width, height) => navigator.mediaDevices.getUserMedia({
    video: { deviceId, width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30 } }, audio: false,
  });
  try {
    return await open(1280, 720);
  } catch (e) {
    if (run !== camRun || !['AbortError', 'NotReadableError'].includes(e.name)) throw e;
    $('camMsg').textContent = 'The webcam is slow to start. Trying again…';
    await new Promise((r) => setTimeout(r, 1000));
    if (run !== camRun) throw e;
    const s = await open(640, 480);
    if (run === camRun) $('camMsg').textContent = '';
    return s;
  }
}
const CAMERA_ERRORS = {
  NotAllowedError: 'Camera access was blocked. Allow it from the icon in the address bar.',
  NotReadableError: 'That webcam is busy. Close other apps that use it, or pick another one in Setup.',
  AbortError: "That webcam isn't sending a picture. Pick another one in Setup, or unplug it and plug it back in.",
  OverconstrainedError: "That webcam isn't plugged in. Pick another one in Setup.",
  NotFoundError: 'No webcam found.',
};

async function startCamera() {
  stopCamera();
  const run = camRun;
  showCamera('Starting…');
  $('camMsg').classList.remove('bad');
  $('camMsg').textContent = '';
  try {
    const s = await openCamera(run);
    if (run !== camRun) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s;
    video.srcObject = stream;
    await video.play();
    const id = stream.getVideoTracks()[0]?.getSettings().deviceId;
    await listCameras();
    if (run !== camRun) return;
    if (id) { S.cameraId = id; $('cameraSelect').value = id; save(); }
  } catch (e) {
    if (run !== camRun) return;
    stopCamera();
    $('camMsg').classList.add('bad');
    $('camMsg').textContent = CAMERA_ERRORS[e.name] || `Camera error: ${e.message || e.name}`;
    return;
  }
  const want = `${S.model}|${S.trackHands}|${S.trackFace}`;
  if (!tracker || trackerModel !== want) {
    try {
      const made = await createTracker({
        quality: S.model, hands: S.trackHands, face: S.trackFace,
        onStatus: (m) => { if (m && run === camRun) $('camMsg').textContent = `${m} The first time takes a little longer.`; },
      });
      if (run !== camRun) { made.close(); return; }
      if (tracker) tracker.close();
      tracker = made;
      trackerModel = want;
    } catch (e) {
      if (run !== camRun) return;
      stopCamera();
      $('camMsg').classList.add('bad');
      $('camMsg').textContent = `Couldn't load tracking: ${e.message}. The first start needs internet to download the models.`;
      return;
    }
  }
  pushTracker();
  $('camMsg').textContent = '';
  showCamera('On');
  running = true;
  watchFrames();
}

function pushTracker() {
  if (!tracker) return;
  Object.assign(tracker.settings, { mirror: S.mirror, reach: S.reach, depth: S.depth, follow: S.follow, body: S.bodyMove, legs: S.legs, twist: S.twist, smoothing: S.smoothing });
}

// Track the newest webcam picture as soon as the last one is done, instead of waiting for the next.
let newFrame = false;
let shown = 0; // pictures the webcam has sent so far
let shownAt = 0;
function watchFrames() {
  const run = camRun;
  const wait = (video.requestVideoFrameCallback || window.requestAnimationFrame).bind(video.requestVideoFrameCallback ? video : window);
  frames = 0;
  fpsAt = performance.now();
  shownAt = 0;
  (function next(_, info) {
    if (!running || run !== camRun) return;
    if (info) { shown = info.presentedFrames; if (!shownAt) shownAt = shown; }
    newFrame = true;
    tick();
    wait(next);
  })();
}

let frames = 0;
let fpsAt = performance.now();
let lastSent = 0;
async function tick() {
  if (!running || !newFrame || !tracker.ready()) return;
  newFrame = false;
  const run = camRun;
  const r = await tracker.detect(video);
  if (run !== camRun || !running) return; // stopped meanwhile
  const pose = r ? r.pose : null;
  stage.setPose(pose);
  const now = performance.now();
  if (now - lastSent > 30) {
    lastSent = now;
    link.send({ type: 'pose', pose: pose && { body: pose.body, head: pose.head, arms: pose.arms, crossed: pose.crossed, legs: pose.legs } });
  }
  drawSkeleton(r);
  frames++;
  if (now - fpsAt > 1000) {
    const fps = Math.round((frames * 1000) / (now - fpsAt));
    // When it's slow, say whether the webcam or the PC is holding it back.
    const sent = Math.round(((shown - shownAt) * 1000) / (now - fpsAt));
    shownAt = shown;
    let hint = '';
    if (!r) hint = 'step into view';
    else if (fps < 20 && sent < 20) hint = `webcam only sends ${sent} fps, add light`;
    else if (fps < 15) hint = S.model === 'auto' || S.model === 'lite' ? 'PC is busy' : 'PC is busy, set quality to Automatic';
    else if (r.pose.raw.cutOff) hint = 'move back, shoulders are cut off';
    $('fps').textContent = `${fps} fps${hint && ` · ${hint}`}`;
    frames = 0;
    fpsAt = now;
  }
  tick();
}

function drawSkeleton(r) {
  const c = $('overlay');
  if (c.width !== video.videoWidth) { c.width = video.videoWidth || 640; c.height = video.videoHeight || 480; }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (!r) return;
  const lm = r.landmarks;
  const X = (p) => (S.mirror ? 1 - p.x : p.x) * c.width;
  const Y = (p) => p.y * c.height;
  ctx.lineWidth = Math.max(2, c.width / 220);
  ctx.strokeStyle = '#a77cf0';
  for (const [a, b] of SKELETON) {
    if ((lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4) continue;
    ctx.beginPath(); ctx.moveTo(X(lm[a]), Y(lm[a])); ctx.lineTo(X(lm[b]), Y(lm[b])); ctx.stroke();
  }
  ctx.fillStyle = '#3ccf8e';
  for (const i of [15, 16]) {
    if ((lm[i].visibility ?? 1) < 0.5) continue;
    ctx.beginPath(); ctx.arc(X(lm[i]), Y(lm[i]), ctx.lineWidth * 2.5, 0, Math.PI * 2); ctx.fill();
  }
  // hands
  ctx.strokeStyle = '#3ccf8e';
  ctx.lineWidth = Math.max(1.5, c.width / 400);
  for (const h of r.hands || []) {
    for (const [a, b] of HAND_LINES) { ctx.beginPath(); ctx.moveTo(X(h[a]), Y(h[a])); ctx.lineTo(X(h[b]), Y(h[b])); ctx.stroke(); }
  }
  // face points (every 4th, to keep it light)
  if (r.face) {
    ctx.fillStyle = 'rgba(255, 210, 90, 0.8)';
    for (let i = 0; i < r.face.length; i += 4) ctx.fillRect(X(r.face[i]) - 1, Y(r.face[i]) - 1, 2, 2);
  }
}

$('camToggle').onclick = () => { if ($('camToggle').getAttribute('aria-pressed') === 'true') { stopCamera(); $('camMsg').textContent = ''; } else startCamera(); };

// Counts down first, so there is time to sit back and look at the camera.
$('calibrate').onclick = async () => {
  const run = camRun;
  const box = $('count');
  const say = async (text, ms) => { box.textContent = text; await new Promise((r) => setTimeout(r, ms)); };
  $('calibrate').disabled = true;
  box.hidden = false;
  for (const n of [3, 2, 1]) if (run === camRun) await say(`Look at the camera, arms down… ${n}`, 1000);
  if (run === camRun) await say(running && tracker.calibrate() ? 'Done!' : "Can't see you. Step into view and try again.", 1500);
  box.hidden = true;
  $('calibrate').disabled = false;
};
$('resetCal').onclick = () => { if (tracker) tracker.resetCalibration(); };
// ---------- Voice: swap the face while speaking ----------
let voice = null;
let voiceRun = 0;

function setTalking(on) {
  stage.setTalking(on);
  link.send({ type: 'talk', on });
  $('talkPill').textContent = !voice ? 'Off' : on ? 'Talking' : 'On';
  $('micToggle').setAttribute('aria-pressed', String(!!voice));
  $('micToggle').classList.toggle('talking', on);
}

function showThreshold() { $('micMark').style.left = pct(S.micThreshold); }
bindRange('micThreshold', pct, () => { showThreshold(); if (voice) voice.setThreshold(S.micThreshold); });
showThreshold();

async function listMics() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId);
  const sel = $('micSelect');
  sel.innerHTML = '<option value="">Default microphone</option>';
  devices.filter((d) => d.deviceId !== 'default').forEach((d, i) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    o.textContent = d.label || `Microphone ${i + 1}`;
    sel.append(o);
  });
  if ([...sel.options].some((o) => o.value === S.micId)) sel.value = S.micId;
}

function stopMic() {
  voiceRun++;
  if (voice) voice.stop();
  voice = null;
  $('micLevel').style.width = '0';
  setTalking(false);
}

async function startMic() {
  stopMic();
  const run = voiceRun;
  const msg = $('micMsg');
  msg.classList.remove('bad');
  msg.textContent = '';
  $('talkPill').textContent = 'Starting…';
  try {
    const v = await startVoice({
      deviceId: S.micId,
      threshold: S.micThreshold,
      onLevel: (l) => { if (run === voiceRun) $('micLevel').style.width = pct(l); },
      onTalk: (on) => { if (run === voiceRun) setTalking(on); },
      onEnd: () => {
        if (run !== voiceRun) return;
        stopMic();
        msg.classList.add('bad');
        msg.textContent = 'The microphone was disconnected.';
      },
    });
    if (run !== voiceRun) { v.stop(); return; } // stopped or restarted while starting
    voice = v;
    setTalking(false);
    msg.textContent = '';
    await listMics();
  } catch (e) {
    if (run !== voiceRun) return;
    stopMic();
    msg.classList.add('bad');
    msg.textContent = e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it from the icon in the address bar.'
      : e.name === 'OverconstrainedError' || e.name === 'NotFoundError' ? 'That microphone was not found. Pick another one.'
      : `Microphone error: ${e.message || e.name}`;
  }
}
$('micToggle').onclick = () => { $('micMsg').textContent = ''; if (voice) stopMic(); else startMic(); };
$('micSelect').addEventListener('change', () => { S.micId = $('micSelect').value; save(); if (voice) startMic(); });

async function loadFaces() {
  const grid = $('faceGrid');
  try {
    const res = await fetch('/faces.json');
    if (res.status === 404) throw new Error('Restart VorTuber to load the face list.');
    if (!res.ok) throw new Error(await res.text());
    const list = [{ id: null, name: "Don't change" }, ...await res.json()];
    const mark = () => {
      for (const b of grid.children) b.setAttribute('aria-pressed', String(b.dataset.id === String(S.talkFace)));
      $('talkFaceName').textContent = list.find((f) => f.id === S.talkFace)?.name || '';
    };
    grid.replaceChildren(...list.map((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.title = f.name;
      b.dataset.id = String(f.id);
      if (f.id == null) b.textContent = 'Off';
      else {
        const img = new Image();
        img.loading = 'lazy';
        img.alt = f.name;
        img.src = `/vortex/api/clothing/image/${f.id}?r=2`;
        b.append(img);
      }
      b.onclick = () => { S.talkFace = f.id; save(); stage.setTalkFace(f.id); sendConfig(); mark(); };
      return b;
    }));
    mark();
  } catch (e) { grid.textContent = e.message; }
}

// ---------- Start ----------
stage.setTalkFace(S.talkFace);
loadFaces();
if (navigator.mediaDevices?.enumerateDevices) listMics().catch(() => {});
if (S.autoStart) startCamera().finally(startMic);
applyView();
loadUser(S.userId, S.userName);
if (navigator.mediaDevices?.enumerateDevices) listCameras().catch(() => {});

// ?demo=1 moves the avatar without a camera (for checking the overlay).
if (new URLSearchParams(location.search).get('demo')) {
  const t0 = performance.now();
  (function demo() {
    const t = (performance.now() - t0) / 1000;
    const wave = Math.sin(t * 4);
    const pose = {
      body: { x: Math.sin(t * 0.5) * 0.3, roll: Math.sin(t) * 0.08, yaw: Math.sin(t * 0.7) * 0.2, y: Math.sin(t * 2) * 0.03, pitch: Math.sin(t * 0.8) * 0.2 },
      head: { yaw: Math.sin(t * 0.9) * 0.4, pitch: Math.sin(t * 1.3) * 0.2, roll: Math.sin(t * 1.1) * 0.15 },
      arms: [
        { on: true, rel: [-1, 0.9, 0.2], d: [-0.2 + wave * 0.5, 1, 0], s: [0, 0, 1] },
        { on: true, rel: [1.5 + Math.sin(t * 2) * 0.5, -0.3, 0.6], d: [0.8, 0.3, 0.3], s: [0, 1, 0] },
      ],
    };
    stage.setPose(pose);
    link.send({ type: 'pose', pose });
    setTimeout(demo, 33);
  })();
}
