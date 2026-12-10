// Default settings and helpers to load/save them through the local server.

export const DEFAULT_SETTINGS = Object.freeze({
  version: 1,
  userId: '',
  faceMode: 'animated',     // 'animated' (built-in moving face) | 'vortex' (the outfit's face picture, still)
  outfit: null,             // Vortex outfit loaded by user ID (checked by the server)
  avatarModel: 'builtin',   // 'builtin' block avatar, or a file name from ./avatars
  smoothing: 0.5,           // 0 = raw, 1 = very smooth
  mirror: true,
  wrists: true,             // wrist twist
  fullBody: false,          // legs follow tracking (otherwise idle)
  mouthSource: 'both',      // 'camera' | 'mic' | 'both'
  micGain: 1.0,
  micThreshold: 0.08,
  idle: true,               // breathing, blinking, gentle sway
  cameraPreset: 'half',     // 'close' | 'half' | 'full'
  trackingFps: 30,
  showLandmarks: true,
  panic: 'off',             // 'off' | 'hide' | 'freeze'
  panicMode: 'hide',        // what the panic button does
  colors: { skin: '#f2c9a0', shirt: '#3d7be0', pants: '#2b2f3a' },
  calibration: null,        // { head: [x,y,z,w], torso: [x,y,z,w] }
});

export function mergeSettings(saved) {
  const out = structuredClone(DEFAULT_SETTINGS);
  if (!saved || typeof saved !== 'object') return out;
  for (const key of Object.keys(out)) {
    if (!(key in saved)) continue;
    if (key === 'colors' && saved.colors && typeof saved.colors === 'object') {
      out.colors = { ...out.colors, ...saved.colors };
    } else if (typeof saved[key] === typeof out[key] || out[key] === null) {
      out[key] = saved[key];
    }
  }
  return out;
}

export async function loadSettings() {
  try {
    const res = await fetch('/api/settings', { cache: 'no-store' });
    return mergeSettings(await res.json());
  } catch {
    return mergeSettings(null);
  }
}

let saveTimer = null;
export function saveSettings(settings, delay = 250) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    }).catch(() => {});
  }, delay);
}

export const CAMERA_PRESETS = {
  close: { pos: [0, 4.75, 4.4], target: [0, 4.65, 0], fov: 30 },
  half:  { pos: [0, 3.9, 9.5],  target: [0, 3.7, 0],  fov: 30 },
  full:  { pos: [0, 3.2, 15],   target: [0, 3.0, 0],  fov: 30 },
};
