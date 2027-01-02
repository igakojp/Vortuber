// VorTuber control page: pick an avatar and a camera, track the body, and drive the preview + OBS overlays.
import { createStage, searchUsers, fetchOutfit, tidyOutfit } from './avatar.js';
import { drawKeyboard, keyName, EFFECT_USES, PADS } from './keyboard.js';
import { scanOf } from './shortcut.js';
import { drawMouse, mouseParts, MOUSE_TYPES } from './mouse.js';
import { createTracker, SKELETON, HAND_LINES } from './tracker.js';
import { createVr, SPOT_NAMES } from './vr.js';
import { startRecording } from './recorder.js';
import { createLink } from './link.js';
import { startVoice } from './voice.js';
import { createExpressions } from './expressions.js';
import { createFriends } from './friend.js';

const $ = (id) => document.getElementById(id);
const STORE = 'vortuber:settings';
const defaults = {
  userId: 1, cameraId: '', mirror: true, model: 'auto', trackArms: true,
  reach: 1, depth: 1, follow: 0.6, bodyMove: 1, legs: true, crouch: false, smoothing: 0.4, twist: false,
  framing: 'full', zoom: 1, lift: 0, across: 0,
  sitting: false, sitKeys: null, chair: 'gaming', chairColor: '#7c4dd6',
  keys: false, keySize: 1, keySide: 0, keyHeight: 0, keyHide: false, keyTurned: false,
  keyForm: 'full', keyPad: PADS[9].usual, keyPad7: PADS[7].usual, keyPad4: PADS[4].usual, keyPad2: PADS[2].usual, keyCounter: false, keyHype: false, gameMode: '', gameBack: null, keyLanguage: 'us', keyEffect: 'still', keyColor: '#ffffff', keyColor2: '#101828', keySpeed: 1, keyBright: 1, keyGlow: true,
  keyLights: true, keyMouseLights: true, keyMouseEffect: 'same',
  keyMouse: true, keyMouseArea: 'all', keyMouseLeft: false, keyMouseArm: 'type', keyStrip: false, keyCase: '#28292c', keyCaps: '#1d1e20', keySides: '#1d1e20', keyEnter: '#1d1e20',
  vr: false, vrTurn: false, vrSteps: true, vrTpose: true, vrRoles: {},
  mouseType: 'gaming', mouseSize: 1, mouseLong: 1, mouseWide: 1, mouseTall: 1,
  mouseSides: '2', mouseBoth: false, mouseTop: '0', mouseFront: '0', mouseNumbers: false, mouseHoles: false, mouseGrip: false, mouseCable: false,
  mouseMatch: true, mouseBody: '#1d1e20', mouseMain: '#1d1e20', mouseSide: '#2c2e31', mouseWheel: '#19191b', mouseBall: '#b3262b',
  mousePad: 'rect', mousePadSize: 1, mousePadDesign: 'plain', mousePadColor: '#1c1d1f', mousePadColor2: '#3a3d42', mousePadLight: false,
  mouseRing: true, mouseWheelLight: true, mouseLogo: false, mouseSideLight: false, mouseColor: '#ffffff', mouseColor2: '#101828', mouseSpeed: 1, mouseBright: 1,
  micId: '', micThreshold: 0.45, talkFace: 354, autoStart: false, tab: 'setup',
  obsSize: '0', recSize: '2160', recWide: 1080, recHigh: 1920, recVoice: true,
  glitchWild: 1, glitchKeys: null,
  friendSide: 'same', friendPlaced: false, friendGap: 1, friendSize: 1, friendLift: 0, friendTogether: true,
  groups: [], groupHidden: [], groupAuto: false, groupLast: '', groupWarned: 0,
};
const stored = readStore();
const S = { ...defaults, ...stored };
let myOutfit = null; // what your avatar wears
// The mouse used to share the keyboard's strip and light colors.
if (stored.mousePadLight === undefined) S.mousePadLight = S.keyStrip;
if (stored.mouseColor === undefined) Object.assign(S, { mouseColor: S.keyColor, mouseColor2: S.keyColor2, mouseSpeed: S.keySpeed, mouseBright: S.keyBright });
S.expressions = onlyVortex(S.expressions);
for (const keys of ['glitchKeys', 'sitKeys']) if (!S[keys]?.code || !Array.isArray(S[keys].mods)) S[keys] = null;
// Expressions use Vortex's faces, which are numbers.
function onlyVortex(list) {
  return (Array.isArray(list) ? list : []).filter((x) => x && Number.isInteger(x.face)).map((x) => ({ ...x, talk: Number.isInteger(x.talk) ? x.talk : null }));
}
if (stored.keyCaps && !stored.keySides) S.keySides = S.keyEnter = S.keyCaps; // all keys used to share one color
if (!S.v2) { S.model = 'heavy'; S.v2 = true; } // upgrade older saved settings to the best model
if (!S.v4) { if (S.model === 'heavy') S.model = 'auto'; S.v4 = true; } // Automatic starts at the best one
if (!S.v3) { S.twist = false; S.v3 = true; } // arms follow the arm line now, so the wrist twist starts off
delete S.trackHands; // became trackArms
delete S.trackFace;
delete S.idle; // the idle animations are gone
if (S.keyRainbow) S.keyEffect = 'rainbow'; // it used to be a tick box
delete S.keyRainbow;
if (S.keyEffect === 'off') { S.keyEffect = 'still'; S.keyLights = S.keyMouseLights = false; } // it used to be an effect
function readStore() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } }
function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {} }

const stage = createStage($('stage'), { transparent: true, maxFps: 30 });
let friends = null; // the other players' avatars
// The app says when its window is closed, hidden or minimized. Nothing is drawn here then, but tracking goes on.
let inSight = true;
function drawOrNot() { stage.setRunning(inSight || !!recorder); friends?.setAwake(inSight); }
window.setInSight = (on) => { inSight = on; drawOrNot(); };
const link = createLink((m) => {
  friends?.mine(m);
  if (m.type === 'key') stage.pressKey(m.code, m.down);
  else if (m.type === 'mouse' || m.type === 'click' || m.type === 'wheel') stage.useMouse(m);
  else if (m.type === 'keys') showKeys(m.state, m.message);
  else if (m.type === 'vr') showVr(m.state, m.message);
  else if (m.type === 'vrplace') moveVr(m.devices);
  else if (m.type === 'size') showObsSize([m.width, m.height]);
  else if (m.type === 'expression') { stage.setExpression(m.id); faces.show(m.id); }
  else if (m.type === 'glitch') { glitchAt = m.at; showGlitch(); }
  else if (m.type === 'sit') { if (m.on === null) link.send({ type: 'sit', to: S.sitting }); else { S.sitting = m.on; save(); showSit(); } } // null: VorTuber was just opened
});
// What goes to the pages in OBS about your avatar goes to your friends too.
const tell = link.send;
link.send = (m, must) => { tell(m, must); friends?.mine(m); };
link.onStatus((ok) => {
  $('linkStatus').textContent = ok ? 'Connected' : 'VorTuber is not running';
  $('linkStatus').classList.toggle('ok', ok);
  if (ok) { sendConfig(); askKeys(); askVr(); }
});

const viewOf = () => ({ framing: S.framing, zoom: S.zoom, lift: S.lift, across: S.across, smoothing: S.smoothing * 0.6, home: { framing: S.framing, zoom: S.zoom } });
const mouseEffect = () => (S.keyMouseEffect === 'same' ? S.keyEffect : S.keyMouseEffect);
// In VR the arms follow your hands while the keyboard is off, and use the keyboard and mouse while it's on.
// Starting VR turns it off once. It comes back when VR ends, unless you clicked the button meanwhile.
let vrLive = false;
let vrMet = false; // you wore the headset since VR started
let keysAway = false; // VR turned the keyboard off
const keysShown = () => S.keys && !keysAway;
const padId = () => ({ 7: 'keyPad7', 4: 'keyPad4', 2: 'keyPad2' }[S.keyForm] || 'keyPad'); // where the keys of a small one are kept
const keyboardOf = () => ({
  on: keysShown(), size: S.keySize, side: S.keySide, height: S.keyHeight, turned: S.keyTurned, form: S.keyForm, language: S.keyLanguage, pad: S[padId()], hidden: S.keyHide, counter: S.keyCounter, hype: S.keyHype,
  effect: S.keyLights ? S.keyEffect : 'off', mouseEffect: S.keyMouseLights ? mouseEffect() : 'off', color: S.keyColor, color2: S.keyColor2, speed: S.keySpeed, bright: S.keyBright, glow: S.keyGlow, strip: S.keyStrip,
  mouse: S.keyMouse, mouseArea: S.keyMouseArea, mouseLeft: S.keyMouseLeft, mouseArm: S.keyMouseArm,
  mouseBuild: { type: S.mouseType, size: S.mouseSize, long: S.mouseLong, wide: S.mouseWide, tall: S.mouseTall, sides: S.mouseSides, both: S.mouseBoth, top: S.mouseTop, front: S.mouseFront,
    holes: S.mouseHoles, grip: S.mouseGrip, cable: S.mouseCable, pad: S.mousePad, padSize: S.mousePadSize },
  mouseLook: { match: S.mouseMatch, body: S.mouseBody, main: S.mouseMain, side: S.mouseSide, wheel: S.mouseWheel, ball: S.mouseBall, design: S.mousePadDesign, pad: S.mousePadColor, pad2: S.mousePadColor2,
    ring: S.mouseRing, wheelLight: S.mouseWheelLight, logo: S.mouseLogo, sideLight: S.mouseSideLight, padLight: S.mousePadLight },
  mouseLight: S.keyMouseEffect === 'same' ? null : { color: S.mouseColor, color2: S.mouseColor2, speed: S.mouseSpeed, bright: S.mouseBright },
  mouseNumbers: S.mouseNumbers && !S.keyHide, // hidden keys are swapped for others
  caseColor: S.keyCase, keyColor: S.keyCaps, sideColor: S.keySides, enterColor: S.keyEnter,
});
function sendConfig() { clearTimeout(configLater); link.send({ type: 'config', userId: S.userId, outfit: myOutfit, view: viewOf(), talkFace: S.talkFace, expressions: expressionsOf(), keyboard: keyboardOf(), sharp: Number(S.obsSize), glitchWild: S.glitchWild, chair: chairOf() }, true); }
let configLater = 0;
const chairOf = () => ({ type: S.chair, color: S.chairColor });
const expressionsOf = () => S.expressions.map(({ id, face, talk }) => ({ id, face, talk }));
// While you drag the avatar or a slider, the pages in OBS only get where it is, and everything else once you stop.
let viewTimer = 0;
const sendView = () => { viewTimer = 0; tell({ type: 'view', view: viewOf() }, true); };
function applyView() {
  friends?.place(true);
  stage.setView(friends ? friends.myView(viewOf()) : viewOf());
  viewTimer ||= setTimeout(sendView, 16);
  clearTimeout(configLater);
  configLater = setTimeout(sendConfig, 250);
}
setInterval(sendView, 2000); // whatever went wrong, OBS shows the right place again

// ---------- Avatar ----------
let choosing = 0; // avatars that are being loaded
async function loadUser(id, name) {
  choosing++;
  $('userMsg').classList.remove('bad');
  $('userMsg').textContent = 'Loading avatar…';
  try {
    myOutfit = tidyOutfit(await stage.loadUser(id));
    if (Number(id) !== S.userId || name) S.userName = name || '';
    S.userId = Number(id);
    save();
    sendConfig();
    $('userMsg').textContent = `Showing ${name ? `${name} (#${id})` : `user #${id}`}.`;
  } catch (e) {
    $('userMsg').classList.add('bad');
    $('userMsg').textContent = `Couldn't load that avatar: ${e.message}`;
  }
  choosing--;
}
// Something else put on at Vortex shows up here, in OBS and at friends within a minute.
async function checkOutfit() {
  const id = S.userId;
  if (id == null || choosing) return;
  try {
    const outfit = tidyOutfit(await fetchOutfit(id));
    if (choosing || id !== S.userId || JSON.stringify(outfit) === JSON.stringify(myOutfit)) return;
    await stage.loadOutfit(outfit);
    if (choosing || id !== S.userId) return;
    myOutfit = outfit;
    sendConfig();
  } catch { /* the next time */ }
}
setInterval(checkOutfit, 60000);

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
const TABS = ['setup', 'voice', 'faces', 'move', 'vr', 'keys', 'mouse', 'friend', 'view'];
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
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length];
    showTab(next);
    $(`tab-${next}`).focus();
  });
});
showTab(S.tab);

// ---------- Settings controls ----------
const refresh = {}; // per setting: show its value on the page again
const apply = {}; // per setting: what to do when it changed
function bindRange(id, fmt, after) {
  const el = $(id);
  const out = $(`${id}Out`);
  refresh[id] = () => { el.value = S[id]; out.textContent = fmt(S[id]); };
  refresh[id]();
  apply[id] = after;
  el.addEventListener('input', () => { S[id] = Number(el.value); refresh[id](); save(); after(); });
}
function bindCheck(id, after) {
  refresh[id] = () => { $(id).checked = S[id]; };
  refresh[id]();
  apply[id] = after;
  $(id).addEventListener('change', () => { S[id] = $(id).checked; save(); after(); });
}
function bindValue(id, after) { // lists and colors
  refresh[id] = () => { $(id).value = S[id]; };
  refresh[id]();
  apply[id] = after;
  $(id).addEventListener('input', () => { S[id] = $(id).value; save(); after(); });
}
function bindChoice(id, after) {
  refresh[id] = () => { for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.value === S[id])); };
  refresh[id]();
  apply[id] = after;
  for (const b of $(id).children) b.onclick = () => { S[id] = b.value; refresh[id](); save(); after(); };
}
// Change several settings at once.
function change(values) {
  const todo = new Set();
  for (const id in values) {
    if (S[id] === values[id]) continue;
    S[id] = values[id];
    refresh[id]();
    todo.add(apply[id]);
  }
  save();
  for (const f of todo) f();
}
const pct = (v) => `${Math.round(v * 100)}%`;
bindRange('reach', pct, pushTracker);
bindRange('depth', pct, pushTracker);
bindRange('follow', pct, pushTracker);
bindRange('bodyMove', pct, pushTracker);
bindRange('smoothing', pct, () => { pushTracker(); applyView(); });
bindRange('zoom', (v) => `${v.toFixed(2)}×`, applyView);
bindRange('lift', (v) => v.toFixed(1), applyView);
bindRange('across', (v) => v.toFixed(1), applyView);

const pushMovement = () => { pushTracker(); syncMirror(); };
for (const id of ['mirror', 'twist', 'legs', 'crouch']) bindCheck(id, pushMovement);
bindChoice('framing', applyView);
bindCheck('autoStart', () => {});
const restartCamera = () => { if (stream) startCamera(); };
bindValue('model', restartCamera);
const syncArms = () => { $('armRows').hidden = !S.trackArms; $('trackArmsNote').hidden = S.trackArms; };
bindCheck('trackArms', () => { syncArms(); pushTracker(); });
syncArms();

// Scroll on the avatar to zoom, drag it to move it around.
const clampTo = (id, v) => { const { min, max } = $(id); return Math.round(Math.min(max, Math.max(min, v)) * 100) / 100; };
$('stage').addEventListener('wheel', (e) => { e.preventDefault(); change({ zoom: clampTo('zoom', S.zoom * Math.exp(-e.deltaY * 0.0008)) }); }, { passive: false });
let drag = null;
$('stage').addEventListener('pointerdown', (e) => { if (e.button === 0) { drag = { x: e.clientX, y: e.clientY, across: S.across, lift: S.lift }; $('stage').setPointerCapture(e.pointerId); } });
$('stage').addEventListener('pointermove', (e) => { if (drag) change({ across: clampTo('across', drag.across + (e.clientX - drag.x) * stage.perPixel()), lift: clampTo('lift', drag.lift + (e.clientY - drag.y) * stage.perPixel()) }); });
for (const ev of ['pointerup', 'pointercancel']) $('stage').addEventListener(ev, () => { drag = null; });

// ---------- Keyboard: the server reads the keys, only while this is on or a shortcut is set ----------
let recording = false; // a shortcut is being set, so none of them should go off
function askKeys() {
  const shortcuts = S.expressions.filter((x) => x.keys).map((x) => ({ id: x.id, mods: x.keys.mods, code: x.keys.code }));
  if (S.glitchKeys) shortcuts.push({ id: 'glitch', mods: S.glitchKeys.mods, code: S.glitchKeys.code });
  if (S.sitKeys) shortcuts.push({ id: 'sit', mods: S.sitKeys.mods, code: S.sitKeys.code });
  link.send({ type: 'keys', on: keysShown(), hide: S.keyHide, mouse: S.keyMouse, shortcuts, pause: recording });
}
function applyKeyboard() { refresh.keyPad(); pushTracker(); syncEffect(); syncThemes(); syncMouse(); stage.setKeyboard(keyboardOf()); sendConfig(); }
function showKeys(state, message = '') {
  const real = keysShown() ? state : 'off';
  $('keyToggle').setAttribute('aria-pressed', String(keysShown()));
  $('keyState').textContent = { on: 'On', starting: 'Starting…', error: 'Problem' }[real] || 'Off';
  $('keyMsg').classList.toggle('bad', real === 'error');
  $('keyMsg').textContent = real === 'error' ? message : '';
  $('keyOffNote').hidden = $('mouseOffNote').hidden = keysShown();
  if (state !== 'error' || keysShown()) return;
  if (S.expressions.some((x) => x.keys)) faces.say(`Shortcuts don't work. ${message}`, true);
  if (S.glitchKeys) glitch.say(`The shortcut doesn't work. ${message}`, true);
  if (S.sitKeys) sit.say(`The shortcut doesn't work. ${message}`, true);
}
function updateKeys() { showKeys(keysShown() ? 'starting' : 'off'); askKeys(); pushVr(); applyKeyboard(); }
$('keyToggle').onclick = () => { S.keys = !keysShown(); keysAway = false; save(); updateKeys(); };
$('keyOnHere').onclick = $('mouseOnHere').onclick = () => $('keyToggle').click();
showKeys(S.keys ? 'starting' : 'off');

// Ready-made looks: [name, effect or off, light, second light, light strip, case, letter keys, other keys, Esc and Enter].
const THEMES = [
  ['Classic', 'still', '#ffffff', '#101828', false, '#28292c', '#1d1e20', '#1d1e20', '#1d1e20'],
  ['Rainbow', 'wave', '#ffffff', '#101828', true, '#1c1d1f', '#17181a', '#17181a', '#17181a'],
  ['Snow', 'still', '#4d9bff', '#101828', false, '#e4e7eb', '#ffffff', '#d5dbe3', '#5b9df0'],
  ['Sakura', 'still', '#ff5c93', '#ffd0e0', false, '#f0bccb', '#fff3f6', '#ee9fb5', '#d4587a'],
  ['Retro', 'off', '#ffffff', '#101828', false, '#cfc6b1', '#ebe4d2', '#a8a08e', '#c4553b'],
  ['Ocean', 'blend', '#00e0ff', '#0a50ff', true, '#12202e', '#1a3042', '#12222f', '#1a9c92'],
  ['Lava', 'ripple', '#ff7a1a', '#7a1200', true, '#181111', '#1e1414', '#1e1414', '#a32a10'],
  ['Terminal', 'press', '#5dff8c', '#0b4a1c', false, '#111412', '#151a16', '#151a16', '#151a16'],
  ['Galaxy', 'twinkle', '#e0c4ff', '#4a18c8', true, '#17132a', '#1f1a38', '#2c2350', '#7446dc'],
  ['Honey', 'still', '#ffb52e', '#101828', false, '#232324', '#2a2a2c', '#e5a62a', '#e5a62a'],
  ['Campfire', 'fire', '#ffffff', '#101828', true, '#1b1512', '#211a16', '#2b1f18', '#8a3412'],
  ['Marshmallow', 'rainbow', '#ffffff', '#101828', false, '#1b1c1f', '#f4f4f4', '#f4f4f4', '#f4f4f4'],
  ['Party', 'confetti', '#ffffff', '#1a1030', true, '#1d1a24', '#262230', '#262230', '#3a2f52'],
];
const themeOf = ([, effect, keyColor, keyColor2, keyStrip, keyCase, keyCaps, keySides, keyEnter]) => ({
  keyLights: effect !== 'off', keyMouseLights: effect !== 'off', keyMouseEffect: 'same', keyEffect: effect === 'off' ? 'still' : effect, keyColor, keyColor2, keyStrip, mousePadLight: keyStrip, keyCase, keyCaps, keySides, keyEnter, keySpeed: 1, keyBright: 1, keyGlow: true });
function syncThemes() {
  THEMES.forEach((t, i) => {
    const look = themeOf(t);
    $('keyThemes').children[i].setAttribute('aria-pressed', String(Object.keys(look).every((id) => /^(keyMouse|mouse)/.test(id) || S[id] === look[id])));
  });
}
$('keyThemes').replaceChildren(...THEMES.map((t) => {
  const b = document.createElement('button');
  const look = themeOf(t);
  b.innerHTML = drawKeyboard({ form: '60', look: { effect: look.keyLights ? look.keyEffect : 'off', color: look.keyColor, color2: look.keyColor2, glow: true, caseColor: look.keyCase, keyColor: look.keyCaps, sideColor: look.keySides, enterColor: look.keyEnter } });
  b.append(t[0]);
  b.onclick = () => change(look);
  return b;
}));
for (const b of $('keyForm').children) b.insertAdjacentHTML('afterbegin', drawKeyboard({ form: b.value }));

// The keys of the small ones: click one, then press what should be there.
let padAt = -1;
function pickPad(i) {
  padAt = i;
  recording = i >= 0; // no shortcut goes off meanwhile
  askKeys();
  refresh.keyPad();
}
refresh.keyPad = refresh.keyPad7 = refresh.keyPad4 = refresh.keyPad2 = () => {
  const box = $('keyPad'), pad = PADS[S.keyForm];
  $('padBox').hidden = !pad;
  if (!pad) return;
  if (box.dataset.form !== S.keyForm) {
    box.dataset.form = S.keyForm;
    if (padAt >= 0) { padAt = -1; recording = false; askKeys(); }
    box.replaceChildren(...pad.usual.map((_, i) => {
      const b = document.createElement('button');
      b.onclick = () => pickPad(i === padAt ? -1 : i);
      return b;
    }));
  }
  [...box.children].forEach((b, i) => { b.textContent = i === padAt ? (pad.usual.length === 7 && i < 6 ? '…' : 'Press…') : keyName(S[padId()][i], S.keyLanguage); b.classList.toggle('waiting', i === padAt); });
};
apply.keyPad = apply.keyPad7 = apply.keyPad4 = apply.keyPad2 = applyKeyboard;
window.addEventListener('keydown', (e) => {
  if (padAt < 0) return;
  e.preventDefault();
  e.stopPropagation();
  const code = scanOf(e);
  if (!code) return;
  // A key that is already on it trades places.
  const pad = [...S[padId()]], was = pad.indexOf(code);
  if (was >= 0) pad[was] = pad[padAt];
  pad[padAt] = code;
  padAt = -1;
  change({ [padId()]: pad });
  setTimeout(() => { if (padAt < 0) pickPad(-1); }, 400); // once the key is up
}, true);
window.addEventListener('blur', () => { if (padAt >= 0) pickPad(-1); });
bindRange('keySize', pct, applyKeyboard);
bindRange('keySide', (v) => v.toFixed(1), applyKeyboard);
bindRange('keyHeight', (v) => v.toFixed(1), applyKeyboard);
bindRange('keySpeed', pct, applyKeyboard);
bindRange('keyBright', pct, applyKeyboard);
$('keyMouseEffect').append(...[...$('keyEffect').children].map((group) => group.cloneNode(true)));
for (const id of ['keyLanguage', 'keyMouseEffect', 'keyEffect', 'keyColor', 'keyColor2', 'keyCase', 'keyCaps', 'keySides', 'keyEnter']) bindValue(id, applyKeyboard);
for (const id of ['keyLights', 'keyMouseLights', 'keyGlow', 'keyStrip', 'keyTurned', 'keyCounter', 'keyHype']) bindCheck(id, applyKeyboard);
bindChoice('keyForm', applyKeyboard);
bindCheck('keyHide', () => { askKeys(); applyKeyboard(); });
bindCheck('keyMouse', () => { askKeys(); applyKeyboard(); });
bindCheck('keyMouseLeft', applyKeyboard);
bindValue('keyMouseArea', applyKeyboard);
bindValue('keyMouseArm', applyKeyboard);

// ---------- Mouse ----------
// Ready-made colors: [name, body, main buttons, side buttons, wheel, ball, pad, second color of the pad, its design].
const MOUSE_STYLES = [
  ['Black', '#1d1e20', '#1d1e20', '#2c2e31', '#19191b', '#b3262b', '#1c1d1f', '#3a3d42', 'plain'],
  ['White', '#eef0f2', '#ffffff', '#c9ced6', '#3a3d42', '#4d9bff', '#dfe3e8', '#b9c0ca', 'grid'],
  ['Pink', '#f5b5c8', '#fbd3de', '#e2789a', '#d4587a', '#fff3f6', '#fbe3ea', '#f0a9bf', 'dots'],
  ['Blue', '#1a3a5c', '#22507e', '#4d9bff', '#0f2236', '#00e0ff', '#12202e', '#1d4a70', 'waves'],
  ['Red', '#201314', '#a3161c', '#a3161c', '#0f0f10', '#ff3b3b', '#1a1112', '#7a1418', 'split'],
  ['Purple', '#2c2350', '#3b2f6b', '#8f63f0', '#17132a', '#c9a8ff', '#1f1a38', '#6a45c9', 'fade'],
  ['Yellow', '#232324', '#f2c230', '#f2c230', '#232324', '#f2c230', '#232324', '#f2c230', 'stripes'],
  ['Beige', '#d8cfb8', '#e4dcc8', '#a8a08e', '#8a8372', '#8a8372', '#6b7f8c', '#5b6e7a', 'plain'],
];
const styleOf = ([, mouseBody, mouseMain, mouseSide, mouseWheel, mouseBall, mousePadColor, mousePadColor2, mousePadDesign]) => ({ mouseMatch: false, mouseBody, mouseMain, mouseSide, mouseWheel, mouseBall, mousePadColor, mousePadColor2, mousePadDesign });
$('mouseType').replaceChildren(...MOUSE_TYPES.map(({ id, name }) => {
  const b = document.createElement('button');
  b.value = id;
  b.innerHTML = drawMouse(id);
  b.append(name);
  return b;
}));
$('mouseStyles').replaceChildren(...MOUSE_STYLES.map((t) => {
  const b = document.createElement('button');
  b.append(t[0]);
  b.onclick = () => change(styleOf(t));
  return b;
}));
const isBall = (type) => MOUSE_TYPES.some((t) => t.id === type && t.ball);
let typeBefore = S.mouseType;
bindChoice('mouseType', () => {
  const p = mouseParts(S.mouseType);
  // It starts with the buttons a real one has. A trackball doesn't need a pad.
  const pad = isBall(S.mouseType) ? 'none' : isBall(typeBefore) && S.mousePad === 'none' ? 'rect' : S.mousePad;
  typeBefore = S.mouseType;
  change({ mouseSides: p.sides, mouseBoth: p.both, mouseTop: p.top, mouseFront: p.front, mouseHoles: p.holes, mouseGrip: p.grip, mouseCable: p.cable, mouseSideLight: p.sideLight, mousePad: pad });
  applyKeyboard();
});
for (const id of ['mouseSize', 'mouseLong', 'mouseWide', 'mouseTall', 'mousePadSize', 'mouseSpeed', 'mouseBright']) bindRange(id, pct, applyKeyboard);
for (const id of ['mouseSides', 'mouseTop', 'mouseFront', 'mousePad', 'mousePadDesign', 'mouseBody', 'mouseMain', 'mouseSide', 'mouseWheel', 'mouseBall', 'mousePadColor', 'mousePadColor2', 'mouseColor', 'mouseColor2']) bindValue(id, applyKeyboard);
for (const id of ['mouseBoth', 'mouseNumbers', 'mouseHoles', 'mouseGrip', 'mouseCable', 'mouseMatch', 'mousePadLight', 'mouseRing', 'mouseWheelLight', 'mouseLogo', 'mouseSideLight']) bindCheck(id, applyKeyboard);
let drawn = '';
const TABLET_WORDS = { mouseBody: ['Body', 'Tablet'], mouseMain: ['Main buttons', 'Pen'], mouseSide: ['Other buttons', 'Buttons'], mousePadColor: ['Color', 'Drawing area'], mousePadColor2: ['Second color', 'Print'] };
function syncMouse() {
  const tablet = S.mouseType === 'tablet';
  for (const box of document.querySelectorAll('.realMouse')) box.hidden = tablet;
  for (const id in TABLET_WORDS) $(id).parentElement.lastChild.textContent = TABLET_WORDS[id][tablet ? 1 : 0];
  $('keyMouseRows').hidden = !S.keyMouse;
  $('keyMouseArmNote').hidden = S.keyMouseArm === 'type';
  if (drawn !== S.mouseType) {
    drawn = S.mouseType;
    MOUSE_STYLES.forEach((t, i) => {
      const b = $('mouseStyles').children[i];
      b.querySelector('svg')?.remove();
      b.insertAdjacentHTML('afterbegin', drawMouse(S.mouseType, { body: t[1], main: t[2], side: t[3], wheel: t[4], ball: t[5] }));
      b.querySelector('svg').style.background = t[6];
    });
  }
  MOUSE_STYLES.forEach((t, i) => { const look = styleOf(t); $('mouseStyles').children[i].setAttribute('aria-pressed', String(Object.keys(look).every((id) => S[id] === look[id]))); });
  const sides = Number(S.mouseSides);
  $('mouseBothRow').hidden = !sides;
  $('mouseNumbersRow').hidden = $('mouseNumbersNote').hidden = sides < 3;
  $('mouseNumbersNote').textContent = S.keyHide ? "This doesn't work while your keys are hidden." : 'For mice whose side buttons type 1, 2, 3 and so on. The number keys on your keyboard then press them too.';
  $('mouseColors').hidden = $('mousePadColors').hidden = S.mouseMatch;
  $('mouseBallRow').hidden = !isBall(S.mouseType);
  $('mousePadRows').hidden = S.mousePad === 'none' && !tablet;
  $('mousePadColor2Row').hidden = S.mousePadDesign === 'plain' && !tablet;
  const own = S.keyMouseEffect !== 'same', uses = own ? EFFECT_USES[S.keyMouseEffect] || '' : '';
  $('mouseLightRows').hidden = !S.keyMouseLights;
  $('mouseColorRow').hidden = !uses.includes('a');
  $('mouseColor2Row').hidden = !uses.includes('b');
  $('mouseSpeedRow').hidden = !uses.includes('s');
  $('mouseBrightRow').hidden = !own;
  $('mouseSideLightRow').hidden = !sides;
  $('mousePadLightRow').hidden = S.mousePad === 'none';
}
syncMouse();
// Only show the settings the picked effects use.
function syncEffect() {
  const onMouse = S.keyMouse && S.keyMouseLights && S.keyMouseEffect === 'same'; // the mouse shares them
  const uses = S.keyLights || onMouse ? EFFECT_USES[S.keyEffect] || '' : '';
  $('keyEffectRow').hidden = !S.keyLights && !onMouse;
  $('keyLightRows').hidden = !S.keyLights && !onMouse;
  $('keyColorRow').hidden = !uses.includes('a');
  $('keyColor2Row').hidden = !uses.includes('b');
  $('keySpeedRow').hidden = !uses.includes('s');
}

// ---------- Rhythm games: everything at once, and everything back when you turn it off ----------
const pink = '#ff66ab';
const GAMES = {
  osu: {
    keyForm: '2', keyMouse: true, mouseType: 'tablet', mouseSize: 1, keyMouseArea: 'one', keyEffect: 'press', keyColor: pink, keyColor2: '#35122a', keyStrip: true, keyCase: '#17141b', keyCaps: '#2a2430', keySides: '#2a2430', keyEnter: '#2a2430',
    mouseMatch: false, mouseBody: '#1b1820', mouseMain: pink, mouseSide: '#39313f', mousePadColor: '#121016', mousePadColor2: pink,
  },
  mania4: { keyForm: '4', keyMouse: false, keyEffect: 'confetti', keyColor: '#ffffff', keyColor2: '#1a1030', keyStrip: true, keyCase: '#17141b', keyCaps: '#2a2430', keySides: '#2a2430', keyEnter: '#2a2430' },
  mania7: { keyForm: '7', keyMouse: false, keyEffect: 'rainbow', keyColor: '#ffffff', keyColor2: '#101828', keyStrip: false, keyCase: '#1b1c1f', keyCaps: '#f4f4f4', keySides: '#f4f4f4', keyEnter: '#f4f4f4' },
};
for (const game of Object.values(GAMES)) Object.assign(game, { keyCounter: true, keyHype: true, keyLights: true, keyGlow: true, keySpeed: 1, keyBright: 1, keyMouseLights: true, keyMouseEffect: 'same' });
// Picking a mouse also changes its buttons, so those have to come back too.
const GAME_CHANGES = [...new Set([...Object.values(GAMES).flatMap((game) => Object.keys(game)), 'mouseSides', 'mouseBoth', 'mouseTop', 'mouseFront', 'mouseHoles', 'mouseGrip', 'mouseCable', 'mouseSideLight', 'mousePad'])];
refresh.gameBack = () => {};
apply.gameBack = applyKeyboard;
bindChoice('gameMode', applyKeyboard);
for (const b of $('gameMode').children) {
  b.onclick = () => {
    const mode = b.value;
    if (mode === S.gameMode) return;
    const back = (S.gameMode && S.gameBack) || Object.fromEntries(GAME_CHANGES.map((id) => [id, S[id]]));
    const values = { ...back, ...GAMES[mode], gameMode: mode, gameBack: mode ? back : null };
    change(values);
    change(values); // the mouse type put its own buttons on in between
    if (mode && !keysShown()) $('keyToggle').click();
  };
}

for (const b of document.querySelectorAll('[data-reset]')) {
  b.onclick = () => change(Object.fromEntries(b.dataset.reset.split(' ').map((id) => [id, defaults[id]])));
}
const obsUrl = `${location.origin}/overlay.html`;
$('obsUrl').value = obsUrl;
$('copyUrl').onclick = async () => {
  try { await navigator.clipboard.writeText(obsUrl); $('copyUrl').textContent = 'Copied'; }
  catch { $('obsUrl').select(); document.execCommand('copy'); $('copyUrl').textContent = 'Copied'; }
  setTimeout(() => { $('copyUrl').textContent = 'Copy'; }, 1500);
};

// ---------- Settings in a file, to keep them or move them to another PC ----------
// ---------- Resolution in OBS ----------
// The size of the source is set in OBS itself, so this says what to type there.
let inObs = null; // [width, height], once OBS shows the page
function showObsSize(size) {
  inObs = size || inObs;
  const high = Number(S.obsSize), wide = Math.round((high * 16) / 9);
  const now = inObs ? `In OBS the source is ${inObs[0]} × ${inObs[1]} now.` : '';
  $('obsSizeNote').textContent = !high ? now
    : inObs && inObs[1] >= high ? `${now} That's big enough.`
    : `${now} To zoom in and keep it sharp, double-click the source in OBS and set Width to ${wide} and Height to ${high}. Then right-click it and pick Transform, Fit to screen.`.trim();
}
bindValue('obsSize', () => { showObsSize(); sendConfig(); });
showObsSize();

const NOT_MOVED = ['cameraId', 'micId', 'tab']; // cameras and mics have another id there
$('saveFile').onclick = () => {
  const settings = Object.fromEntries(Object.entries(S).filter(([id]) => !NOT_MOVED.includes(id)));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ vortuber: 1, settings })], { type: 'application/json' }));
  a.download = 'VorTuber settings.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('loadFile').onclick = () => $('settingsFile').click();
$('settingsFile').addEventListener('change', async () => {
  const file = $('settingsFile').files[0];
  $('settingsFile').value = '';
  if (!file) return;
  try {
    const { vortuber, settings } = JSON.parse(await file.text());
    if (vortuber !== 1 || !settings || typeof settings !== 'object') throw new Error();
    for (const id of NOT_MOVED) delete settings[id];
    Object.assign(S, settings);
    save();
    location.reload();
  } catch { $('fileMsg').textContent = "That isn't a VorTuber settings file."; }
});

// ---------- Updates: the app says which version runs, and whether there is a newer one ----------
window.showUpdate = ({ state, version, app, soon }) => {
  $('updateText').textContent = soon ? 'Everyone needs the new version, so VorTuber restarts in a minute.' : 'A new version is ready.';
  $('updateMsg').hidden = state !== 'new';
  $('updateNow').hidden = state !== 'new';
  $('updateCheck').hidden = state === 'new';
  $('updateCheck').disabled = state === 'checking';
  $('versionMsg').textContent = `Version ${app} (${version}). ${{ checking: 'Looking for a newer one…', new: 'There is a newer one.', same: 'This is the newest one.', failed: "Couldn't reach GitHub to look for a newer one." }[state]}`;
};
// The app asks this before it updates by itself, and turns the same things on again afterwards.
const isOn = (id) => $(id).getAttribute('aria-pressed') === 'true';
window.whatIsOn = () => ({ camera: isOn('camToggle'), mic: isOn('micToggle'), vr: vrLive, recording: !!(recorder || recEnding), group: friends?.joined() || '' });
window.turnOnAgain = ({ camera, mic, group } = {}) => {
  if (camera && !isOn('camToggle')) $('camToggle').click();
  if (mic && !isOn('micToggle')) $('micToggle').click();
  if (group) friends.rejoin(group);
};
for (const id of ['updateNow', 'updateHere']) $(id).onclick = () => window.open('vortuber:update');
$('updateCheck').onclick = () => window.open('vortuber:check');

// What's new comes from updates.md: "## " starts a day, "- " is one change.
$('newsClose').onclick = () => $('news').close();
$('newsOpen').onclick = async () => {
  const add = (to, tag, text = '') => { const e = document.createElement(tag); e.textContent = text; to.append(e); return e; };
  const box = $('newsList');
  box.replaceChildren();
  try {
    const r = await fetch('/updates.md', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    let list;
    for (const line of (await r.text()).split(/\r?\n/)) {
      if (line.startsWith('## ')) { add(box, 'h3', line.slice(3)); list = add(box, 'ul'); }
      else if (line.startsWith('- ') && list) {
        const [, kind, text] = line.match(/^- (?:(\w+): )?(.*)$/);
        const item = add(list, 'li');
        if (kind) add(item, 'b', kind);
        item.append(text);
      }
    }
  } catch { box.replaceChildren(); add(box, 'p', "The list couldn't be loaded."); }
  if (!$('news').open) $('news').showModal();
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
  showCamBox();
}
// The box next to the avatar: the camera picture, and the button to calibrate, which VR uses too.
let calibrating = false;
const calibratesVr = () => S.vr && (vrLive || $('camState').textContent === 'Off');
function showCamBox() {
  const cam = $('camState').textContent !== 'Off';
  const box = document.querySelector('.cam');
  box.hidden = !cam && !S.vr;
  box.classList.toggle('small', !cam);
  box.querySelector('.picture').hidden = $('peek').hidden = !cam;
  $('resetCal').hidden = calibratesVr();
  $('calibrate').textContent = calibratesVr() ? 'Calibrate VR' : 'Calibrate';
  $('calibrate').title = calibratesVr() ? 'Stand up straight and look at where the viewers should be' : 'Look straight at the camera with your arms down';
  $('calibrate').disabled = calibrating;
  $('vrCalibrate').disabled = calibrating || !S.vr;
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
  if (!vrLive) { stage.setPose(null); link.send({ type: 'pose', pose: null }); }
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
// The app always allows them, so only the system can say no.
const MAC = /Mac/.test(navigator.platform), LINUX = /Linux/.test(navigator.platform);
const blocked = (what) => LINUX ? `Your system blocks the ${what}. Look for it in the privacy settings.` : `${MAC ? 'macOS' : 'Windows'} blocks the ${what}. Allow it in ${MAC ? 'System' : 'Windows'} Settings, under Privacy & ${MAC ? 'Security' : 'security'}, ${what === 'camera' ? 'Camera' : 'Microphone'}.`;
const CAMERA_ERRORS = {
  NotAllowedError: blocked('camera'),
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
  const want = S.model;
  if (!tracker || trackerModel !== want) {
    try {
      const made = await createTracker({
        quality: S.model,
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
  pushVr();
  if (!tracker) return;
  Object.assign(tracker.settings, { mirror: S.mirror, reach: S.reach, depth: S.depth, arms: S.trackArms, follow: S.follow, body: S.bodyMove, legs: S.legs, crouch: S.crouch && !keysShown() && !S.sitting, twist: S.twist, smoothing: S.smoothing });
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
  // A minimized window isn't told about new pictures, so look for them here when it has been quiet.
  let toldAt = performance.now();
  let place = 0;
  const look = setInterval(() => {
    if (!running || run !== camRun) return clearInterval(look);
    if (performance.now() - toldAt < 120 || video.currentTime === place) return;
    place = video.currentTime;
    shown++;
    newFrame = true;
    tick();
  }, 33);
  (function next(_, info) {
    if (!running || run !== camRun) return;
    toldAt = performance.now();
    if (info) { shown = info.presentedFrames; if (!shownAt) shownAt = shown; }
    newFrame = true;
    tick();
    wait(next);
  })();
}

let frames = 0;
let fpsAt = performance.now();
let lastSent = 0;
let triedAt = 0, seenAt = 0;
async function tick() {
  if (!running || !newFrame || !tracker.ready()) return;
  newFrame = false;
  if (performance.now() - seenAt > 3000 && performance.now() - triedAt < 110) return; // nobody is there: look now and then
  triedAt = performance.now();
  const run = camRun;
  const r = await tracker.detect(video);
  if (run !== camRun || !running) return; // stopped meanwhile
  const pose = r ? r.pose : null;
  if (!vrLive) stage.setPose(pose);
  const now = performance.now();
  if (pose) seenAt = now;
  if (!vrLive && now - lastSent > 14) {
    lastSent = now;
    link.send({ type: 'pose', pose: pose && { body: pose.body, head: pose.head, arms: pose.arms, legs: pose.legs } });
  }
  if (inSight) drawSkeleton(r);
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
  const arm = (i) => i >= 13 && i <= 22; // from the elbows to the fingers
  for (const [a, b] of SKELETON) {
    if (!S.trackArms && (arm(a) || arm(b))) continue;
    if ((lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4) continue;
    ctx.beginPath(); ctx.moveTo(X(lm[a]), Y(lm[a])); ctx.lineTo(X(lm[b]), Y(lm[b])); ctx.stroke();
  }
  ctx.fillStyle = '#3ccf8e';
  for (const i of S.trackArms ? [15, 16] : []) {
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

// ---------- VR: the headset, controllers and trackers move the avatar instead of the camera ----------
const vr = createVr();
let vrAt = 0; // when the last places came in
let vrState = 'off';
const VR_STATES = { starting: 'Starting…', none: 'No SteamVR', waiting: 'Waiting', page: 'Waiting', headset: 'No headset', error: 'Problem' };
let vrAddress = ''; // on a Mac and on Linux: what to open in the headset
const VR_NOTES = {
  get page() { return vrAddress ? `Connect your headset to the same Wi-Fi as this ${MAC ? 'Mac' : 'PC'}, open ${vrAddress} in its browser and click Start. It warns about the address the first time: click Advanced, then continue.` : `Connect this ${MAC ? 'Mac' : 'PC'} and your headset to the same Wi-Fi.`; },
  none: "SteamVR isn't installed on this PC. Get it for free on Steam, then connect your headset.",
  waiting: 'Start SteamVR and put your headset on.',
  headset: "SteamVR can't find your headset. Check that it's connected and turned on.",
};
function askVr() { link.send({ type: 'vr', on: S.vr }); }
function showVr(state, message = '') {
  const before = vrState;
  if (state === 'page') vrAddress = message;
  vrState = S.vr ? state : 'off';
  if (vrState !== 'on') setVrLive(false);
  if (['off', 'waiting', 'page', 'none'].includes(vrState)) { // VR ended, or didn't start yet
    const back = keysAway;
    vrMet = keysAway = false;
    if (back) updateKeys();
  }
  if (before === 'on' && vrState !== 'on') vr.forget();
  showVrState();
  $('vrMsg').classList.toggle('bad', vrState === 'error');
  $('vrMsg').textContent = vrState === 'error' ? message : VR_NOTES[vrState] || '';
}
function showVrState() {
  $('vrToggle').setAttribute('aria-pressed', String(S.vr));
  $('vrToggle').classList.toggle('live', vrLive);
  $('vrState').textContent = vrState === 'on' ? (vrLive ? 'On' : 'Headset is off') : VR_STATES[vrState] || 'Off';
  $('vrSeen').textContent = vrState !== 'on' ? 'VR is off. Turn it on under the avatar.' : vrLive ? `${vr.seen()}.` : 'Put your headset on.';
  showDevices();
  if (S.vr && vrState !== 'on') $('vrSeen').textContent = VR_NOTES[vrState] || VR_STATES[vrState] || '';
  showCamBox();
}
function setVrLive(on) {
  if (on === vrLive) return;
  vrLive = on;
  if (!on) { stage.setPose(null); link.send({ type: 'pose', pose: null }); } // the camera goes on from here if it's on
  if (on && !vrMet) {
    vrMet = true;
    if (S.keys) { keysAway = true; updateKeys(); }
  }
  showVrState();
}
function pushVr() { Object.assign(vr.settings, { mirror: S.mirror, reach: S.reach, depth: S.depth, arms: S.trackArms && !keysShown(), follow: S.follow, body: S.bodyMove, legs: S.legs, twist: S.twist, turn: S.vrTurn, steps: S.vrSteps, roles: S.vrRoles }); }
function moveVr(devices) {
  if (!S.vr) return;
  const now = performance.now();
  const pose = vr.solve(devices, now);
  vrAt = now;
  watchDevices(devices, now);
  setVrLive(!!pose);
  watchTpose();
  if (!pose) return;
  stage.setPose(pose);
  link.send({ type: 'pose', pose });
}
// Shows what is in use, and lets go when nothing comes in any more.
setInterval(() => { if (vrLive && performance.now() - vrAt > 1500) setVrLive(false); if (S.vr) showVrState(); }, 1000);
$('vrToggle').onclick = () => { S.vr = !S.vr; save(); pushVr(); showVr(S.vr ? 'starting' : 'off'); askVr(); };
for (const id of ['vrTurn', 'vrSteps', 'vrTpose']) bindCheck(id, pushVr);

// ---- Everything that is connected, with its battery and what it is worn on ----
let vrDevices = [];
let vrListAt = 0;
const moved = new Map(); // device number -> where it was, and when it last moved by itself
const batteryOf = (d) => (d.battery < 0 ? '' : `, ${d.battery}% battery`);
const STATE_WORDS = { ok: 'Tracked', lost: 'Out of sight', idle: 'Put down' };
function watchDevices(devices, now) {
  vrDevices = devices;
  // The one you wave around goes faster than the rest.
  const speeds = devices.map((d) => {
    const m = moved.get(d.id) || { p: d.p, t: now, at: -1e9 };
    if (now - m.t >= 100) { m.speed = Math.hypot(...d.p.map((v, i) => v - m.p[i])) / ((now - m.t) / 1000); m.p = d.p; m.t = now; }
    moved.set(d.id, m);
    return [m.speed || 0, m, d];
  }).filter(([, , d]) => d.ok !== false).sort((a, b) => b[0] - a[0]);
  if (speeds[0]?.[0] > 0.4 && speeds[0][0] > 1.6 * (speeds[1]?.[0] || 0)) speeds[0][1].at = now;
  if (S.tab !== 'vr' || now - vrListAt < 150) return;
  vrListAt = now;
  showDevices();
}
function deviceRow(d) {
  const row = document.createElement('li');
  row.className = 'person';
  const text = document.createElement('div');
  text.append(document.createElement('b'), document.createElement('span'));
  row.append(text);
  if (d.kind === 3 && d.serial) {
    const pick = document.createElement('select');
    pick.setAttribute('aria-label', 'What this tracker is on');
    pick.append(new Option('Automatic', ''), ...Object.entries(SPOT_NAMES).map(([id, name]) => new Option(name[0].toUpperCase() + name.slice(1), id)), new Option('Not used', 'none'));
    pick.onchange = () => {
      const roles = { ...S.vrRoles };
      delete roles[d.serial];
      for (const other in roles) if (roles[other] === pick.value && pick.value !== 'none') delete roles[other]; // one tracker for each place
      if (pick.value) roles[d.serial] = pick.value;
      change({ vrRoles: roles });
    };
    row.append(pick);
  }
  return row;
}
function showDevices() {
  const box = $('vrRoles'), list = S.vr && vrState === 'on' ? vr.list(vrDevices).sort((a, b) => a.kind - b.kind || a.hand - b.hand || a.id - b.id) : [];
  box.hidden = !list.length;
  $('vrRolesNote').hidden = !list.some((d) => d.kind === 3);
  const which = list.map((d) => `${d.id}:${d.kind}:${d.serial}`).join(' ');
  if (box.dataset.which !== which) { box.dataset.which = which; box.replaceChildren(...list.map(deviceRow)); }
  const now = performance.now();
  list.forEach((d, i) => {
    const row = box.children[i], [name, state] = row.firstChild.children, pick = row.querySelector('select');
    const spot = SPOT_NAMES[d.spot];
    const title = d.kind === 1 ? 'Headset' : d.kind === 2 ? `${['', 'Left ', 'Right '][d.hand] || ''}controller` : spot ? `Tracker on your ${spot}` : 'Tracker';
    const note = (S.vrRoles[d.serial] === 'none' ? 'Not used' : d.kind === 3 && !spot && d.state === 'ok' ? 'Stand up straight for a moment' : STATE_WORDS[d.state]) + batteryOf(d);
    const shown = title[0].toUpperCase() + title.slice(1);
    if (name.textContent !== shown) name.textContent = shown;
    if (state.textContent !== note) state.textContent = note;
    row.classList.toggle('bad', d.state === 'lost' || (d.battery >= 0 && d.battery <= 15));
    row.classList.toggle('moving', now - (moved.get(d.id)?.at ?? -1e9) < 500);
    if (pick && document.activeElement !== pick) pick.value = S.vrRoles[d.serial] || '';
  });
}
refresh.vrRoles = () => { if (!S.vrRoles || typeof S.vrRoles !== 'object') S.vrRoles = {}; showDevices(); };
apply.vrRoles = () => { pushVr(); vr.relearn(); };
$('tab-vr').addEventListener('click', showDevices);

// ---- Sounds, as you can't see this page with a headset on ----
let beeper = null;
function beep(...notes) {
  try {
    beeper ||= new AudioContext();
    beeper.resume();
    notes.forEach((hz, i) => {
      const at = beeper.currentTime + 0.02 + i * 0.11, tone = beeper.createOscillator(), loud = beeper.createGain();
      tone.frequency.value = hz;
      loud.gain.setValueAtTime(0, at);
      loud.gain.linearRampToValueAtTime(0.16, at + 0.01);
      loud.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      tone.connect(loud).connect(beeper.destination);
      tone.start(at);
      tone.stop(at + 0.25);
    });
  } catch { /* no speakers */ }
}

// ---- A T-pose, held for 3 seconds, calibrates too ----
let tposeTold = 0;
async function watchTpose() {
  const held = S.vrTpose && !calibrating ? vr.tpose() : 0;
  const box = $('count');
  const told = Math.min(3, Math.floor(held / 1000));
  if (told === tposeTold) return;
  const before = tposeTold;
  tposeTold = told;
  if (!told) { if (!calibrating && before) box.hidden = true; return; }
  box.hidden = false;
  if (told < 3) { box.textContent = 'Hold the T-pose…'; return beep(520); }
  if (!vr.useTpose()) return;
  calibrating = true;
  tposeTold = 0;
  showCamBox();
  box.textContent = 'Done!';
  beep(660, 880, 1320);
  await new Promise((r) => setTimeout(r, 1500));
  box.hidden = true;
  calibrating = false;
  showCamBox();
}
async function calibrateVr() {
  const box = $('count');
  calibrating = true;
  showCamBox();
  box.hidden = false;
  for (const n of [5, 4, 3, 2, 1]) { box.textContent = `Stand up straight and look ahead, arms down… ${n}`; beep(520); await new Promise((r) => setTimeout(r, 1000)); }
  const worked = vrLive && vr.calibrate();
  box.textContent = worked ? 'Done!' : "Can't find your headset. Put it on and try again.";
  beep(...(worked ? [660, 880, 1320] : [300, 220]));
  await new Promise((r) => setTimeout(r, 1500));
  box.hidden = true;
  calibrating = false;
  showCamBox();
}
$('vrCalibrate').onclick = calibrateVr;
refresh.vrRoles();
pushVr();
showVr(S.vr ? 'starting' : 'off');

// Counts down first, so there is time to sit back and look at the camera.
$('calibrate').onclick = async () => {
  if (calibratesVr()) return calibrateVr();
  const run = camRun;
  const box = $('count');
  const say = async (text, ms) => { box.textContent = text; await new Promise((r) => setTimeout(r, ms)); };
  calibrating = true;
  showCamBox();
  box.hidden = false;
  for (const n of [3, 2, 1]) if (run === camRun) await say(`Look at the camera, arms down… ${n}`, 1000);
  if (run === camRun) await say(running && tracker.calibrate() ? 'Done!' : "Can't see you. Step into view and try again.", 1500);
  box.hidden = true;
  calibrating = false;
  showCamBox();
};
$('resetCal').onclick = () => { if (tracker) tracker.resetCalibration(); };
// ---------- Voice: swap the face while speaking ----------
let voice = null;
let voiceRun = 0;
let micOn = false; // turned on, also while it isn't connected
let lostAt = 0; // since when the mic can't be used
let retryTimer = 0;
const RETRY_EVERY = 10000;
const RETRY_FOR = 120000;

function setTalking(on) {
  stage.setTalking(on);
  link.send({ type: 'talk', on });
  $('talkPill').textContent = !micOn ? 'Off' : !voice ? (lostAt ? 'Reconnecting…' : 'Starting…') : on ? 'Talking' : 'On';
  $('micToggle').setAttribute('aria-pressed', String(micOn));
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

function micMessage(text, bad = false) { $('micMsg').textContent = text; $('micMsg').classList.toggle('bad', bad); }

function dropVoice() {
  clearTimeout(retryTimer);
  voiceRun++;
  if (voice) voice.stop();
  voice = null;
  $('micLevel').style.width = '0';
  $('micToggle').style.setProperty('--level', 0);
  setTalking(false);
}

function stopMic() {
  micOn = false;
  lostAt = 0;
  dropVoice();
}

function startMic() {
  micOn = true;
  lostAt = 0;
  micMessage('');
  return connectMic();
}

async function connectMic() {
  dropVoice();
  const run = voiceRun;
  const starting = startVoice({
    deviceId: S.micId,
    threshold: S.micThreshold,
    onLevel: (l) => {
      if (run !== voiceRun) return;
      $('micLevel').style.width = pct(l);
      $('micToggle').style.setProperty('--level', Math.min(1, l));
    },
    onTalk: (on) => { if (run === voiceRun) setTalking(on); },
    onEnd: () => { if (run === voiceRun) micLost('The microphone was disconnected.'); },
  });
  starting.then((v) => { if (run !== voiceRun) v.stop(); }, () => {}); // stopped or tried again while starting
  try {
    const v = await Promise.race([starting, new Promise((_, no) => setTimeout(() => no(new Error("it doesn't answer")), 9000))]);
    if (run !== voiceRun) return;
    voice = v;
    lostAt = 0;
    setTalking(false);
    micMessage('');
    await listMics().catch(() => {});
  } catch (e) {
    if (run !== voiceRun) return;
    micLost(e.name === 'NotAllowedError' ? blocked('microphone')
      : e.name === 'OverconstrainedError' || e.name === 'NotFoundError' ? "That microphone isn't connected."
      : `Microphone error: ${e.message || e.name}.`);
  }
}

// Keeps trying for a while, and then turns the mic off.
function micLost(why) {
  lostAt ||= performance.now();
  dropVoice();
  if (performance.now() - lostAt >= RETRY_FOR) {
    stopMic();
    return micMessage(`${why} It didn't come back in 2 minutes, so the mic is off now.`, true);
  }
  micMessage(`${why} Trying again every 10 seconds.`, true);
  retryTimer = setTimeout(connectMic, RETRY_EVERY);
}
setInterval(() => { if (voice && !voice.alive()) micLost('The microphone stopped working.'); }, RETRY_EVERY);
// Something was plugged in: don't wait for the next try.
navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (micOn && lostAt) connectMic(); });
$('micToggle').onclick = () => { micMessage(''); if (micOn) stopMic(); else startMic(); };
$('micSelect').addEventListener('change', () => { S.micId = $('micSelect').value; save(); if (micOn) startMic(); });

// ---------- Recording: a video of the avatar with a transparent background ----------
let recorder = null;
let recEnding = null; // while the video is being finished
let recTimer = 0;
let recName = ''; // the last video
const MOST_DOTS = 3840 * 2160;
// The width and height of the video. The encoder wants steps of 4.
function recSizeOf() {
  if (S.recSize !== 'custom') return [Math.round((S.recSize * 16) / 9), Number(S.recSize)];
  let size = [S.recWide, S.recHigh].map((n) => Math.min(4096, Math.max(64, Number(n) || 64)));
  const much = Math.sqrt(MOST_DOTS / (size[0] * size[1]));
  if (much < 1) size = size.map((n) => n * much);
  return size.map((n) => Math.max(64, Math.floor(n / 4) * 4));
}
const recLabel = () => (S.recSize === 'custom' ? recSizeOf().join(' × ') : S.recSize === '2160' ? '4K' : `${S.recSize}p`);
function recSay(text, bad = false) {
  $('recText').textContent = text;
  $('recMsg').hidden = !text;
  $('recMsg').classList.toggle('bad', bad);
  $('recOpen').hidden = !recName || !!recorder;
}
function showRecorder() {
  const s = recorder ? Math.floor(recorder.clock() / 1000) : 0;
  $('recToggle').setAttribute('aria-pressed', String(!!recorder));
  $('recToggle').disabled = !!recEnding;
  $('recState').textContent = recEnding ? 'Saving…' : recorder ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : recLabel();
  for (const id of ['recSize', 'recWide', 'recHigh', 'recVoice']) $(id).disabled = !!(recorder || recEnding);
  $('recCustom').hidden = S.recSize !== 'custom';
  const size = recSizeOf();
  $('recSizeNote').textContent = S.recSize === 'custom' && (size[0] !== Number(S.recWide) || size[1] !== Number(S.recHigh)) ? `The video will be ${size.join(' × ')}.` : '';
}
function beginRecording() {
  recName = '';
  recSay('');
  let problem = '';
  try {
    recorder = startRecording({
      stage, canvas: $('stage'), size: recSizeOf(), voice: S.recVoice ? { deviceId: S.micId } : null,
      onProblem: (text, stopped) => { problem = text; if (stopped) endRecording(text); else recSay(text, true); },
    });
  } catch (e) {
    stage.capture(null);
    recSay(`Couldn't start recording: ${e.message}.`, true);
    return;
  }
  drawOrNot();
  clearInterval(recTimer);
  recTimer = setInterval(() => {
    showRecorder();
    if (recorder && !problem && recorder.clock() > 4000 && recorder.missed() > 0.15) { problem = 'slow'; recSay(`Your PC can't keep up with ${recLabel()}, so the video may stutter. Pick a smaller size in View.`, true); }
  }, 250);
  showRecorder();
}
function endRecording(problem = '') {
  if (!recorder) return recEnding;
  const run = recorder;
  recorder = null;
  clearInterval(recTimer);
  recEnding = run.stop().then((name) => {
    recName = name || '';
    recEnding = null;
    drawOrNot();
    recSay(problem || (name ? `Saved as ${name}.` : 'Nothing was recorded.'), !!problem || !name);
    showRecorder();
  });
  showRecorder();
  return recEnding;
}
window.endRecording = () => endRecording(); // the app waits for this before it closes
$('recToggle').onclick = () => { if (recorder) endRecording(); else if (!recEnding) beginRecording(); };
const showFolder = (name) => fetch('/record/show', { method: 'POST', body: name }).catch(() => {});
$('recOpen').onclick = () => showFolder(recName);
$('recFolder').onclick = () => showFolder('');
for (const id of ['recSize', 'recWide', 'recHigh']) bindValue(id, showRecorder);
bindCheck('recVoice', () => {});
showRecorder();
// ---------- Expressions ----------
let vortexFaces = null;
function getFaces() {
  vortexFaces ||= (async () => {
    const res = await fetch('/faces.json');
    if (res.status === 404) throw new Error('Restart VorTuber to load the face list.');
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  })().catch((e) => { vortexFaces = null; throw e; });
  return vortexFaces;
}
// The glitch has a shortcut too, which works the same way.
let glitchAt = null; // when it started, or null while it is off
const glitch = {
  name: 'Glitch',
  does: 'turns the glitch on and off',
  get keys() { return S.glitchKeys; },
  set keys(keys) { S.glitchKeys = keys; },
  say(text, bad = false) { $('glitchMsg').textContent = text; $('glitchMsg').classList.toggle('bad', bad); },
  draw(drawKeys) { drawKeys($('glitchKeys'), glitch); $('glitchNoKeys').hidden = !S.glitchKeys; },
};
function showGlitch() {
  stage.setGlitch(glitchAt, S.glitchWild);
  $('glitchOn').checked = glitchAt !== null;
  $('glitchNow').hidden = glitchAt === null;
}
$('glitchOn').onchange = () => link.send({ type: 'glitch', on: $('glitchOn').checked });
$('glitchStop').onclick = () => link.send({ type: 'glitch', on: false });
$('glitchNoKeys').onclick = () => { faces.stopRecording(); S.glitchKeys = null; save(); askKeys(); glitch.say(''); faces.render(); };
bindRange('glitchWild', pct, () => { showGlitch(); sendConfig(); });

// So does sitting down. The server remembers it, like the glitch, so that the shortcut works without this window.
const sit = {
  name: 'Sit down',
  does: 'makes the avatar sit down or stand up',
  get keys() { return S.sitKeys; },
  set keys(keys) { S.sitKeys = keys; },
  say(text, bad = false) { $('sitMsg').textContent = text; $('sitMsg').classList.toggle('bad', bad); },
  draw(drawKeys) { drawKeys($('sitKeys'), sit); $('sitNoKeys').hidden = !S.sitKeys; },
};
function showSit() {
  stage.setSeat({ on: S.sitting, ...chairOf() });
  pushTracker(); // no crouching on a chair
  $('sitOn').checked = S.sitting;
  $('chairColorRow').hidden = S.chair === 'none';
}
$('sitOn').onchange = () => link.send({ type: 'sit', to: $('sitOn').checked });
$('sitNoKeys').onclick = () => { faces.stopRecording(); S.sitKeys = null; save(); askKeys(); sit.say(''); faces.render(); };
bindValue('chair', () => { showSit(); sendConfig(); });
bindValue('chairColor', () => { showSit(); sendConfig(); });
showSit();

const faces = createExpressions({
  list: S.expressions,
  others: [glitch, sit],
  getFaces,
  onChange: () => { save(); stage.setExpressions(expressionsOf()); sendConfig(); askKeys(); },
  onListen: (on) => { recording = on; askKeys(); },
  onShow: (id) => link.send({ type: 'expression', id }),
});

async function loadFaces() {
  const grid = $('faceGrid');
  try {
    const list = [{ id: null, name: "Don't change" }, ...await getFaces()];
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

// ---------- Friends ----------
for (const list of ['groups', 'groupHidden']) S[list] = Array.isArray(S[list]) ? [...S[list]] : [];
friends = createFriends({
  S,
  save,
  tell,
  obsUrl,
  getConfig: () => ({ userId: S.userId, outfit: myOutfit, name: S.userName || '', smoothing: viewOf().smoothing, home: viewOf().home, talkFace: S.talkFace, expressions: expressionsOf(), keyboard: keyboardOf(), glitchWild: S.glitchWild, chair: chairOf() }),
  getView: viewOf,
  onPlace: () => { if (friends) stage.setView(friends.myView(viewOf())); },
});
const syncFriend = () => { $('friendOwn').hidden = S.friendTogether; $('friendMine').hidden = S.friendSide === 'same'; friends.place(); };
bindValue('friendSide', syncFriend);
bindRange('friendGap', pct, syncFriend);
bindRange('friendSize', pct, syncFriend);
bindRange('friendLift', (v) => v.toFixed(1), syncFriend);
bindCheck('friendTogether', syncFriend);
bindCheck('groupAuto', () => {});
syncFriend();

// ---------- Start ----------
stage.setTalkFace(S.talkFace);
stage.setExpressions(expressionsOf());
loadFaces();
if (navigator.mediaDevices?.enumerateDevices) listMics().catch(() => {});
if (S.autoStart) startCamera().finally(startMic);
applyView();
applyKeyboard();
loadUser(S.userId, S.userName);
if (navigator.mediaDevices?.enumerateDevices) listCameras().catch(() => {});
