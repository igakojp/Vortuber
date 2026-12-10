// OBS Browser Source page: avatar only, transparent background.
// Receives settings and pose frames from the local server.

import { mergeSettings } from './settings.js';
import { Stage } from './stage.js';
import { Smoother, emptyPose } from './solver.js';

const msg = document.getElementById('msg');
const stage = new Stage(document.getElementById('c'), { transparent: true });
const smoother = new Smoother();
let settings = mergeSettings(null);
let target = emptyPose();
let lastPoseAt = 0;
let rigMap = null;

async function refreshAvatar() {
  try {
    rigMap = (await (await fetch('/api/avatars')).json()).rigMap;
  } catch { /* keep the old map */ }
  await stage.setAvatar(settings, rigMap);
}

function connect() {
  const es = new EventSource('/api/stream');
  es.addEventListener('settings', (e) => {
    settings = mergeSettings(JSON.parse(e.data));
    refreshAvatar();
  });
  es.addEventListener('pose', (e) => {
    target = JSON.parse(e.data);
    lastPoseAt = performance.now();
  });
  es.onopen = () => { msg.style.display = 'none'; };
  es.onerror = () => {
    // EventSource reconnects by itself; show a hint only in a normal browser tab.
    if (!window.obsstudio) { msg.textContent = 'Waiting for VorTuber...'; msg.style.display = 'block'; }
  };
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  // If the control window stops sending, fall back to the idle animation.
  if (now - lastPoseAt > 1000) {
    const keepMouth = target.face?.mouth ?? 0;
    target = emptyPose();
    target.face.mouth = keepMouth * 0.9;
  }
  // Light extra smoothing hides the gap between tracking frames (30 fps) and display (60 fps).
  const pose = smoother.update(target, 0.15, dt);
  stage.render(pose, settings, dt);
  requestAnimationFrame(frame);
}

await refreshAvatar();
connect();
requestAnimationFrame(frame);
