// The avatar's mouse and mouse pad. Like the keyboard it is measured in millimetres: x to the right, y up, and z
// toward the person who uses it. It lies on y = 0. The thumb is on the left (-x); left-handed mice are mirrored.
import * as THREE from '../vendor/three/three.module.js';
import { edgePoints, strike, letGo } from './keyboard.js';

const HIGH = 3; // the pad
const SIZE = 1.25; // a bit larger than real, as the avatar's hands are too

// Sizes are close to real mice of each kind.
// w, l: half the width and length. h: height. hump: where it is highest. front, back: how far it drops to the ends.
// px, pz: lower is boxier. waist: narrower in the middle. lean: higher on the thumb's side. flare: wider at the thumb.
// split: how far the main buttons reach back, or none. seam: where the line between them is. palm: where the hand rests.
const TYPES = {
  gaming: { name: 'Gaming', w: 33, l: 61, h: 39 },
  ergo: { name: 'Ergonomic', w: 34, l: 63.5, h: 43, lean: 0.17, waist: 0.09, hump: 0.12, back: 0.3 },
  light: { name: 'Honeycomb', w: 33, l: 64, h: 38, waist: 0.13 },
  multi: { name: 'Many buttons', w: 37, l: 66, h: 40, px: 0.55, pz: 0.62, lean: 0.14, waist: 0.14, flare: 0.12 },
  mmo: { name: '12 side buttons', w: 37.5, l: 59.5, h: 43, waist: 0, lean: 0.08, px: 0.62 },
  office: { name: 'Thumb wheel', w: 39, l: 62.5, h: 51, lean: 0.3, waist: 0.05, flare: 0.14, hump: 0.05, back: 0.45, thumbWheel: true },
  vertical: { name: 'Vertical', w: 39.5, l: 60, h: 62, lean: 0.55, waist: 0.05, px: 0.8, front: 0.6, back: 0.35, seam: 0.36, palm: 0.1 },
  small: { name: 'Small', w: 30, l: 50, h: 37, px: 0.85, pz: 0.88, waist: 0.03, back: 0.35 },
  slim: { name: 'Slim', w: 28.5, l: 56.5, h: 21, px: 0.45, pz: 0.55, waist: 0, front: 0.5, back: 0.45, hump: 0.05, split: null, wheel: false },
  retro: { name: 'Retro', w: 32, l: 53, h: 33, px: 0.3, pz: 0.3, waist: 0, front: 0.3, back: 0.4, dome: 9, wheel: false, straight: true },
  trackball: { name: 'Thumb trackball', w: 41, l: 67, h: 47, flare: 0.36, waist: 0, lean: 0.12, px: 0.8, ball: { x: -0.86, z: 0, r: 17, up: 1 } },
  bigball: { name: 'Big trackball', w: 50, l: 62, h: 40, px: 0.4, pz: 0.45, waist: 0, hump: 0.1, front: 0.6, back: 0.5, wheel: false, palm: 0.62, ball: { x: 0, z: -0.2, r: 27, up: -5 } },
};
const BASE = { px: 0.7, pz: 0.75, waist: 0.11, lean: 0, flare: 0, hump: 0.2, front: 0.93, back: 0.2, dome: 4, split: -0.08, seam: 0, palm: 0.23, wheel: true, ball: null, thumbWheel: false, straight: false };
export const MOUSE_TYPES = Object.entries(TYPES).map(([id, { name, ball }]) => ({ id, name, ball: !!ball }));
// What a real one has. Every one of these can be changed.
export const mouseParts = (type) => ({
  sides: { mmo: '12', multi: '3', small: '0', slim: '0', retro: '0', trackball: '0', bigball: '0' }[type] || '2',
  top: { multi: '2', light: '1', mmo: '2', office: '1', vertical: '1' }[type] || '0',
  front: { multi: '2', trackball: '2' }[type] || '0',
  both: false, holes: type === 'light', grip: ['multi', 'mmo', 'office'].includes(type), cable: ['retro', 'light'].includes(type), sideLight: type === 'mmo',
});
const STANDARD = { type: 'gaming', size: 1, wide: 1, long: 1, tall: 1, ...mouseParts('gaming'), pad: 'rect', padSize: 1 };

const pow = (v, p) => Math.sign(v) * Math.abs(v) ** p;
function shapeOf({ type, wide, long, tall }) {
  const s = { ...BASE, ...(TYPES[type] || TYPES.gaming) };
  s.w *= wide; s.l *= long; s.h *= tall;
  const { w, l } = s;
  // Half its width at z, on one side.
  s.half = (z, side) => w * (1 - s.waist * Math.exp(-(((z / l) * 2.5 + 0.17) ** 2))) * (side < 0 ? 1 + s.flare * Math.exp(-(((z / l) * 1.9 - 0.1) ** 2)) : 1);
  s.outline = (a) => { const z = l * pow(Math.sin(a), s.pz), c = Math.cos(a); return [pow(c, s.px) * s.half(z, c), z]; };
  s.widest = w * (1 + s.flare);
  const hump = s.hump * l;
  const tallAt = (z) => s.h * (1 - (z < hump ? s.front * ((z - hump) / (l + hump)) ** 2 : s.back * ((z - hump) / (l - hump)) ** 2));
  // r: 0 in the middle, 1 at the edge.
  s.surface = (r, x, z) => 2 + tallAt(z) * Math.sqrt(Math.max(0, 1 - r ** s.dome)) * (1 - (s.lean * x) / w);
  s.topAt = (x, z) => {
    const over = (r) => Math.abs(x / (r * s.half(z / r, x))) ** (2 / s.px) + Math.abs(z / (r * l)) ** (2 / s.pz) > 1;
    if (over(1)) return 2;
    let lo = 0.001, hi = 1;
    for (let i = 0; i < 13; i++) { const m = (lo + hi) / 2; if (over(m)) lo = m; else hi = m; }
    return s.surface(hi, x, z);
  };
  // Where the side wall is at z, a part f of the way up.
  s.wall = (side, z, f) => {
    let peak = 0, from = 0;
    for (let i = 0; i <= 20; i++) { const x = side * w * i * 0.04, y = s.topAt(x, z); if (y > peak) { peak = y; from = Math.abs(x); } }
    const y = 2 + f * (peak - 2);
    let lo = from, hi = s.half(z, side);
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (s.topAt(side * m, z) > y) lo = m; else hi = m; }
    return [side * lo, y];
  };
  return s;
}

const GRIDS = { 1: [1, 1], 2: [2, 1], 3: [3, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 12: [4, 3] }; // along the mouse, and up
// The places of the side buttons, from the front to the back and from the top down: [z0, z1, f0, f1].
function sidePlaces(count, s) {
  const [cols, rows] = GRIDS[count] || [0, 0];
  const z0 = (rows > 1 ? -0.42 : cols > 2 ? -0.42 : -0.3) * s.l, z1 = (rows > 1 ? 0.44 : 0.32) * s.l;
  const f0 = rows > 2 ? 0.2 : rows > 1 ? 0.34 : 0.5, f1 = rows > 1 ? 0.84 : 0.74;
  const list = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const dz = (z1 - z0) / cols, df = (f1 - f0) / rows;
      list.push([z0 + c * dz + 0.6, z0 + (c + 1) * dz - 0.6, f1 - (r + 1) * df + 0.018, f1 - r * df - 0.018]);
    }
  }
  return list;
}

function geometry(pos, index, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
function gridIndex(across, down) {
  const index = [];
  for (let i = 0; i < across - 1; i++) for (let j = 0; j < down - 1; j++) { const a = i * down + j; index.push(a, a + down, a + down + 1, a, a + down + 1, a + 1); }
  return index;
}
// A raised piece that follows the side of the mouse.
const STEPS = [0, 0.07, 0.2, 0.5, 0.8, 0.93, 1];
const FINE = Array.from({ length: 25 }, (_, i) => i / 24); // for long pieces
function sidePiece(s, side, [z0, z1, f0, f1], lift, along = STEPS) {
  const pos = [];
  for (const u of along) {
    for (const v of STEPS) {
      const edge = Math.min(u, 1 - u, v, 1 - v);
      const out = edge === 0 ? -1 : edge < 0.1 ? lift * 0.75 : lift;
      const z = z0 + u * (z1 - z0);
      const [x, y] = s.wall(side, z, f0 + v * (f1 - f0));
      pos.push(x + side * out * 0.94, y + out * 0.34, z);
    }
  }
  return geometry(pos, gridIndex(along.length, STEPS.length));
}
// The same on top.
function topPiece(s, x0, x1, z0, z1, lift) {
  const pos = [];
  for (const u of STEPS) for (const v of STEPS) {
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const x = x0 + u * (x1 - x0), z = z0 + v * (z1 - z0);
    pos.push(x, s.topAt(x, z) + (edge === 0 ? -1 : edge < 0.1 ? lift * 0.7 : lift), z);
  }
  return geometry(pos, gridIndex(STEPS.length, STEPS.length));
}

const RINGS = 26, AROUND = 72;
function shell(s) {
  const pos = [], uv = [], index = [];
  for (let i = 0; i <= RINGS; i++) {
    const r = Math.sin((i / RINGS) * (Math.PI / 2));
    for (let j = 0; j < AROUND; j++) {
      const [ox, oz] = s.outline((j / AROUND) * Math.PI * 2);
      const x = ox * r, z = oz * r;
      pos.push(x, s.surface(r, x, z), z);
      uv.push(0.5 + x / (2.12 * s.widest), 0.5 - z / (2.07 * s.l));
      if (i < RINGS) {
        const a = i * AROUND + j, b = i * AROUND + ((j + 1) % AROUND);
        index.push(a, b, b + AROUND, a, b + AROUND, a + AROUND);
      }
    }
  }
  const g = geometry(pos, index, uv);
  g.attributes.position.setUsage(THREE.DynamicDrawUsage);
  return g;
}

const canvasTexture = (width, height) => {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return Object.assign(new THREE.CanvasTexture(c), { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
};
// Draw on the shell, seen from above in millimetres.
function onShell(texture, s, draw) {
  const c = texture.image, x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, c.width, c.height);
  x.setTransform(c.width / (2.12 * s.widest), 0, 0, c.height / (2.07 * s.l), c.width / 2, c.height / 2);
  draw(x);
  texture.needsUpdate = true;
}
function hexagons(s, x, grow = 0) {
  x.beginPath();
  for (let row = 0; row * 7 < s.l * 0.9; row++) {
    for (let col = -5; col <= 5; col++) {
      const cx = col * 8 + (row % 2 ? 4 : 0), cz = s.l * 0.06 + row * 7;
      if (Math.hypot(cx / (s.w * 0.78), cz / (s.l * 0.86)) > 1) continue;
      for (let i = 0; i < 6; i++) { const a = (i + 0.5) * (Math.PI / 3); x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * (3.3 + grow), cz + Math.sin(a) * (3.3 + grow)); }
      x.closePath();
    }
  }
  x.fill();
}
// The line behind the main buttons, from the left to the right.
function backLine(s, x) {
  const z = s.split * s.l, X = s.widest * 1.1, m = s.seam * s.w;
  if (s.straight) { x.moveTo(-X, z); x.lineTo(X, z); return; }
  // It ends above the side buttons, and goes to the front from there.
  const L = s.l * 1.05, a = -0.77 * s.w, b = s.seam ? X : 0.77 * s.w;
  x.moveTo(a, -L); x.lineTo(a, z - 0.1 * s.l); x.quadraticCurveTo(a, z + 0.07 * s.l, a + 0.2 * s.w, z + 0.05 * s.l); x.quadraticCurveTo(m - 0.25 * s.w, z, m, z);
  if (s.seam) { x.lineTo(b, z + 0.05 * s.l); return; }
  x.quadraticCurveTo(m + 0.25 * s.w, z, b - 0.2 * s.w, z + 0.05 * s.l); x.quadraticCurveTo(b, z + 0.07 * s.l, b, z - 0.1 * s.l); x.lineTo(b, -L);
}
function paintShell(texture, s, holes, body, main) {
  onShell(texture, s, (x) => {
    const X = s.widest * 1.1, L = s.l * 1.05, m = s.seam * s.w;
    x.fillStyle = body;
    x.fillRect(-X, -L, 2 * X, 2 * L);
    if (s.split !== null) {
      x.fillStyle = main;
      x.beginPath(); backLine(s, x); if (s.straight || s.seam) x.lineTo(X, -L); if (s.straight) x.lineTo(-X, -L); x.fill();
      x.strokeStyle = 'rgba(0,0,0,.82)';
      x.lineWidth = 1.1;
      x.beginPath(); x.moveTo(m, -L); x.lineTo(m, s.split * s.l); backLine(s, x); x.stroke();
    }
    if (s.wheel) { x.fillStyle = '#111'; x.beginPath(); x.roundRect(m - 5, -0.82 * s.l, 10, 0.48 * s.l, 5); x.fill(); }
    if (holes) { x.fillStyle = 'rgba(255,255,255,.13)'; hexagons(s, x, 0.6); x.fillStyle = '#050506'; hexagons(s, x); }
  });
}
// What shines through the shell: the logo, or what is inside a shell with holes.
function paintLogo(texture, s, holes) {
  onShell(texture, s, (x) => {
    x.fillStyle = '#000';
    x.fillRect(-200, -200, 400, 400);
    if (holes) { x.fillStyle = '#777'; hexagons(s, x, -0.4); return; }
    x.translate(0, s.l * 0.48);
    x.strokeStyle = '#fff';
    x.lineWidth = 2.6;
    x.lineCap = x.lineJoin = 'round';
    x.beginPath(); x.moveTo(-7, -6); x.lineTo(0, 7); x.lineTo(7, -6); x.moveTo(-2.6, -6); x.lineTo(0, -1); x.lineTo(2.6, -6); x.stroke();
  });
}

function shadow() {
  const t = canvasTexture(128, 128), x = t.image.getContext('2d');
  const g = x.createRadialGradient(64, 64, 20, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,.75)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return t;
}
// Speckles, so you can see a ball turn.
function speckles() {
  const t = canvasTexture(256, 128), x = t.image.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 90; i++) {
    const a = (i * 0.618) % 1, b = (i * 0.755) % 1;
    x.fillStyle = i % 2 ? 'rgba(0,0,0,.5)' : 'rgba(120,120,120,.55)';
    x.beginPath(); x.arc(a * 256, 10 + b * 108, 1.5 + (i % 3), 0, 7); x.fill();
  }
  return t;
}

// ---- The pad ----
function padEdge(kind, width, depth, grow = 0) {
  const w = width / 2 + grow, d = depth / 2 + grow;
  if (kind !== 'round') return edgePoints(-w, -d, w, d, 9);
  return Array.from({ length: 64 }, (_, i) => { const a = (i / 64) * Math.PI * 2; return { x: Math.cos(a) * w, z: Math.sin(a) * d }; });
}
function padGeometry(points, width, depth) {
  const pos = [], uv = [], index = [], n = points.length;
  const put = (k, y) => { for (const p of points) { pos.push(p.x * k, y, p.z * k); uv.push(0.5 + p.x / width, 0.5 - p.z / depth); } };
  put(1, 0); put(1, HIGH - 0.4); put(0.994, HIGH);
  pos.push(0, HIGH, 0); uv.push(0.5, 0.5);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (const o of [0, n]) index.push(o + i, o + i + n, o + j + n, o + i, o + j + n, o + j);
    index.push(3 * n, 2 * n + j, 2 * n + i);
  }
  return geometry(pos, index, uv);
}
// The light around the pad: a thin band on top and on the side. Each point of the edge has a light of its own.
function padLight(points) {
  const pos = [], index = [];
  points.forEach((p, i) => {
    const before = points[(i + points.length - 1) % points.length], after = points[(i + 1) % points.length];
    const long = Math.hypot(after.x - before.x, after.z - before.z);
    const inX = -(after.z - before.z) / long, inZ = (after.x - before.x) / long; // toward the middle
    pos.push(p.x, 0.3, p.z, p.x, HIGH - 1, p.z, p.x + inX * 4, HIGH - 1, p.z + inZ * 4);
    const a = i * 3, b = ((i + 1) % points.length) * 3;
    index.push(a, a + 1, b + 1, a, b + 1, b, a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.setIndex(index);
  return g;
}
function paintPad(texture, design, a, b) {
  const c = texture.image, x = c.getContext('2d'), N = c.width;
  x.fillStyle = a;
  x.fillRect(0, 0, N, N);
  x.strokeStyle = x.fillStyle = b;
  x.lineWidth = 3;
  if (design === 'grid') { x.beginPath(); for (let i = 1; i < 12; i++) { const p = (i * N) / 12; x.moveTo(p, 0); x.lineTo(p, N); x.moveTo(0, p); x.lineTo(N, p); } x.stroke(); }
  if (design === 'dots') for (let i = 0; i < 14; i++) for (let j = 0; j < 14; j++) { x.beginPath(); x.arc((i + 0.5) * (N / 14), (j + 0.5) * (N / 14), 5, 0, 7); x.fill(); }
  if (design === 'waves') {
    for (let i = -3; i < 22; i++) {
      x.beginPath();
      for (let p = 0; p <= N; p += 8) x.lineTo(p, i * 26 + 24 * Math.sin(p / 70 + i * 0.22) + 14 * Math.sin(p / 31 - i * 0.4));
      x.stroke();
    }
  }
  if (design === 'split') { x.beginPath(); x.moveTo(N * 0.62, 0); x.lineTo(N, 0); x.lineTo(N, N); x.lineTo(N * 0.3, N); x.fill(); }
  if (design === 'fade') { const g = x.createLinearGradient(0, 0, N, N); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, N, N); }
  if (design === 'stripes') { x.lineWidth = 20; x.beginPath(); for (let i = -N; i < N; i += 64) { x.moveTo(i, N); x.lineTo(i + N, 0); } x.stroke(); }
  texture.needsUpdate = true;
}

// want: see STANDARD. before: the mouse this one replaces, to go on from its place.
export function createMouse(reflections, want = {}, mirrored = false, before = null) {
  const build = { ...STANDARD, ...want };
  const s = shapeOf(build);
  const size = SIZE * build.size;
  const flip = mirrored ? -1 : 1;
  const group = new THREE.Group();
  const plastic = new THREE.MeshStandardMaterial({ roughness: 0.42, envMap: reflections, envMapIntensity: 0.45, map: canvasTexture(560, 1008), emissive: '#000000', emissiveMap: canvasTexture(280, 504) });
  const buttonLook = { roughness: 0.5, envMap: reflections, envMapIntensity: 0.4, side: THREE.DoubleSide };
  const parts = new THREE.MeshStandardMaterial(buttonLook);
  const rubber = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
  const grip = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  const lit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const wheelLight = new THREE.MeshBasicMaterial({ color: '#000000' });
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide, map: canvasTexture(512, 512) });

  // The pad
  const hasPad = build.pad !== 'none';
  const pad = { width: 220 * build.padSize, depth: 210 * build.padSize };
  if (build.pad === 'round') pad.width = pad.depth;
  if (build.pad === 'wide') pad.width *= 1.35;
  const edge = padEdge(build.pad, pad.width, pad.depth, 1.6);
  const rim = new THREE.Mesh(padLight(edge), lit);
  if (hasPad) group.add(new THREE.Mesh(padGeometry(padEdge(build.pad, pad.width, pad.depth), pad.width, pad.depth), cloth), rim);
  // How far the mouse goes from the middle of the pad.
  const tight = build.pad === 'round' ? 0.7 : 1;
  const room = {
    x: s.ball ? 0 : Math.min(110, Math.max(14, (pad.width / 2 - s.widest * size - 9) * tight)),
    z: s.ball ? 0 : Math.min(70, Math.max(10, (pad.depth / 2 - s.l * size - 3) * tight)),
  };

  // The mouse
  const body = new THREE.Group();
  const cover = new THREE.Mesh(shell(s), plastic);
  paintLogo(plastic.emissiveMap, s, build.holes);
  body.add(cover);
  const wheel = new THREE.Group();
  const wheelZ = -0.574 * s.l, wheelX = s.seam * s.w;
  const wheelY = s.topAt(wheelX, wheelZ);
  const holder = new THREE.Group();
  if (s.wheel) {
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 5.5, 22).rotateZ(Math.PI / 2), rubber), new THREE.Mesh(new THREE.CylinderGeometry(11.4, 11.4, 7.4, 22).rotateZ(Math.PI / 2), wheelLight));
    holder.add(wheel);
    holder.position.set(wheelX, wheelY, wheelZ);
    if (s.seam) holder.rotation.z = Math.atan2(s.topAt(wheelX + 2, wheelZ) - s.topAt(wheelX - 2, wheelZ), 4);
    body.add(holder);
  }

  // The buttons on the side. Windows knows two of them: 5 goes forward and 4 goes back. The others are n0, n1, ...
  const places = sidePlaces(Number(build.sides), s);
  const sides = places.map((place, i) => {
    const m = new THREE.Mesh(sidePiece(s, -1, place, 1.7), new THREE.MeshStandardMaterial(buttonLook));
    const ids = [`n${i}`];
    if (i === 0) ids.push(5);
    if (i === 1 || places.length === 1) ids.push(4);
    body.add(m);
    return { m, ids, x: s.wall(-1, (place[0] + place[1]) / 2, 0.6)[0], z: (place[0] + place[1]) / 2 };
  });
  if (build.both) for (const place of places) body.add(new THREE.Mesh(sidePiece(s, 1, place, 1.7), parts));
  const front = Number(build.front);
  for (let i = 0; i < front; i++) body.add(new THREE.Mesh(sidePiece(s, -1, [(-0.86 + i * 0.21) * s.l, (-0.67 + i * 0.21) * s.l, 0.62, 0.86], 1.5), parts));
  const top = Number(build.top);
  if (!(s.ball && !s.ball.x)) {
    for (let i = 0; i < top; i++) { const z = (-0.24 + i * 0.15) * s.l; body.add(new THREE.Mesh(topPiece(s, wheelX - 3.6, wheelX + 3.6, z, z + 0.12 * s.l, 1.6), parts)); }
  }
  if (build.grip) {
    const low = places.length > 4 ? [0.06, 0.17] : places.length > 2 && GRIDS[places.length][1] > 1 ? [0.08, 0.3] : [0.1, 0.44];
    body.add(new THREE.Mesh(sidePiece(s, -1, [-0.5 * s.l, 0.55 * s.l, ...low], 0.7, FINE), grip), new THREE.Mesh(sidePiece(s, 1, [-0.5 * s.l, 0.55 * s.l, 0.1, 0.62], 0.7, FINE), grip));
  }
  if (s.thumbWheel) {
    const [x, y] = s.wall(-1, -0.3 * s.l, 0.82);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 9, 20), rubber);
    m.position.set(x + 4.5, y - 1, -0.42 * s.l);
    m.rotation.z = -0.45;
    body.add(m);
  }
  let ball = null;
  if (s.ball) {
    const { r, up } = s.ball, x = s.ball.x * s.w, z = s.ball.z * s.l, y = s.topAt(x, z) + up - r * 0.25;
    ball = new THREE.Mesh(new THREE.SphereGeometry(r, 36, 24), new THREE.MeshStandardMaterial({ roughness: 0.22, envMap: reflections, envMapIntensity: 0.8, map: speckles() }));
    ball.position.set(x, y, z);
    body.add(ball);
  }

  const outline = Array.from({ length: 48 }, (_, i) => { const [x, z] = s.outline((i / 48) * Math.PI * 2); return new THREE.Vector3(x, 3.6, z); });
  const path = new THREE.CatmullRomCurve3(outline, true);
  const RING = 96, SIDES = 7; // points along the ring, and corners at each of them
  const ring = new THREE.Mesh(new THREE.TubeGeometry(path, RING, 1.5, SIDES - 1, true), lit);
  ring.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(ring.geometry.attributes.position.count * 3), 3));
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(s.widest * 2.8, s.l * 2.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadow(), transparent: true, depthWrite: false }));
  dark.position.y = 0.4;
  dark.visible = hasPad; // without one there is nothing to throw a shadow on
  body.add(ring, dark);
  body.scale.set(size * flip, size, size);
  body.position.y = hasPad ? HIGH : 0;
  if (before && !s.ball) { body.position.x = THREE.MathUtils.clamp(before.place.x, -room.x, room.x); body.position.z = THREE.MathUtils.clamp(before.place.z, -room.z, room.z); }
  group.add(body);

  // The cable lies on the pad and hangs down from its edge.
  let cable = null;
  if (build.cable) {
    const bend = [[0, 0, 0], [0, 0, -8], [0, -4, -15], [0, -14, -18], [0, -60, -18]].map((p) => new THREE.Vector3(...p));
    cable = { flat: new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 1, 8).rotateX(Math.PI / 2).translate(0, 0, -0.5), rubber), hang: new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bend), 20, 2, 8), rubber) };
    group.add(cable.flat, cable.hang);
  }
  group.traverse((m) => { m.frustumCulled = false; });

  const place = cover.geometry.attributes.position;
  const restY = Float32Array.from({ length: place.count }, (_, i) => place.getY(i));
  // How much each point goes down with the main button on the thumb's side, and with the other one.
  const press = [0, 1].map((b) => Float32Array.from({ length: place.count }, (_, i) => {
    const x = place.getX(i) - wheelX, z = place.getZ(i), from = (s.split === null ? 0 : s.split) * s.l;
    if ((s.split !== null && (b ? x : -x) < 0.4) || z > from) return 0;
    return 2.6 * Math.min(1, (from - z) / 25);
  }));
  const mains = mirrored ? [2, 1] : [1, 2]; // the left button is on the left for everyone
  const depth = [0, 0];
  const held = new Set();
  let roll = 0;
  const at = { x: 0, z: 0 }; // where a trackball would be, if it were a mouse

  // Every light stands in for a key when the effects are worked out. px, pz: its place on the pad or the mouse, by: the
  // buttons that light it, first and count: its corners in the shape it colors.
  const lamp = (px, pz, on, by, first = 0, count = 0) => ({ px, pz, on, by, first, count, x: 0, z: 0, litAt: -1e9, down: false });
  const thumbIds = sides.flatMap((b) => b.ids);
  const wheelLamp = lamp(wheelX, wheelZ, wheel, [3]);
  const logoLamp = lamp(0, s.l * 0.48, cover, [1, 2]);
  const lamps = [
    ...edge.map((p, i) => lamp(p.x, p.z, rim, [1, 2, 3, 4, 5, ...thumbIds], i * 3, 3)),
    ...Array.from({ length: RING + 1 }, (_, i) => { const p = path.getPointAt((i % RING) / RING); return lamp(p.x, p.z, ring, p.x < 0 ? [mains[0], 4, 5, ...thumbIds] : [mains[1]], i * SIDES, SIDES); }),
    ...sides.map((b) => Object.assign(lamp(b.x, b.z, b.m, b.ids), { button: b })),
    wheelLamp, logoLamp,
  ];
  const zones = { ring: true, wheel: true, logo: false, sides: false };
  const from = { x: 0, z: 0 }; // where the middle of the pad is, measured like the keys
  const palmZ = s.palm * s.l;

  return {
    group,
    pad,
    from,
    place: body.position,
    sides: sides.length,
    spot: () => [from.x + body.position.x, from.z + body.position.z + wheelZ * size], // the middle of its buttons, measured like the keys
    get busy() { return held.size > 0; },
    click(button, down, now, hue) {
      if (down) held.add(button); else held.delete(button);
      for (const l of lamps) {
        if (!l.by.includes(button)) continue;
        l.down = l.by.some((b) => held.has(b));
        if (down) strike(l, now, hue); else letGo(l, now);
      }
    },
    scroll(by, now, hue) { roll += by * 0.55; strike(wheelLamp, now, hue); },
    release() { held.clear(); for (const l of lamps) l.down = false; },
    // Where the palm rests, in the group's own space.
    palm: (target) => target.set(body.position.x, body.position.y + (s.topAt(0, palmZ) - 1) * size, body.position.z + palmZ * size * 0.64),
    // desk: the settings of the keyboard, with those of the mouse in mouseLook.
    paint({ keyColor, sideColor, caseColor, strip, mouseEffect, mouseLook = {} }) {
      const own = mouseLook.match === false;
      const c = own ? mouseLook : { body: keyColor, main: keyColor, side: sideColor, wheel: '#19191b', pad: `#${new THREE.Color(caseColor).multiplyScalar(0.7).getHexString()}`, pad2: caseColor };
      const on = mouseEffect !== 'off';
      paintShell(plastic.map, s, build.holes, c.body, c.main);
      parts.color.set(c.side);
      for (const b of sides) b.m.material.color.set(c.side);
      if (ball) ball.material.color.set(own ? mouseLook.ball : '#b3262b');
      rubber.color.set(c.wheel);
      grip.color.set(c.side).multiplyScalar(0.62);
      paintPad(cloth.map, mouseLook.design || 'plain', c.pad, c.pad2);
      zones.ring = mouseLook.ring !== false;
      zones.wheel = mouseLook.wheelLight !== false;
      zones.logo = on && !!mouseLook.logo;
      zones.sides = on && !!mouseLook.sideLight;
      ring.visible = zones.ring;
      rim.visible = on && (mouseLook.padLight ?? strip);
      plastic.emissive.set('#000000');
      wheelLight.color.set('#000000');
      for (const b of sides) b.m.material.emissive.set('#000000');
    },
    // x and y: from 0 to 1, where the mouse should be on the pad. lightAt gives the color of a light.
    step(dt, x, y, lightAt) {
      const k = 1 - Math.exp(-dt * 24);
      body.position.x += ((x * 2 - 1) * room.x - body.position.x) * k;
      body.position.z += ((y * 2 - 1) * room.z - body.position.z) * k;
      if (ball) {
        const dx = (x * 220 - at.x) * k, dz = (y * 150 - at.z) * k;
        at.x += dx; at.z += dz;
        const far = Math.hypot(dx, dz);
        if (far > 1e-4) ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / far, 0, (-dx * flip) / far), (far / s.ball.r) * 1.4));
      }
      if (cable) {
        const nose = body.position.z - (s.l - 3) * size, end = Math.min(nose - 6, hasPad ? -pad.depth / 2 + 4 : nose - 30);
        for (const m of [cable.flat, cable.hang]) m.position.set(body.position.x + wheelX * size * flip * 0.4, body.position.y + 6, 0);
        cable.flat.position.z = nose;
        cable.flat.scale.z = nose - end;
        cable.hang.position.z = end;
      }
      for (const l of lamps) {
        if (l.on === rim ? !(hasPad && rim.visible) : l.on === ring ? !zones.ring : l.button ? !zones.sides : l === wheelLamp ? !zones.wheel : !zones.logo) continue;
        l.x = from.x + (l.on === rim ? l.px : body.position.x + l.px * size * flip);
        l.z = from.z + (l.on === rim ? l.pz : body.position.z + l.pz * size);
        const c = lightAt(l);
        if (l === wheelLamp) wheelLight.color.copy(c);
        else if (l === logoLamp) plastic.emissive.copy(c);
        else if (l.button) l.button.m.material.emissive.copy(c).multiplyScalar(0.75);
        else {
          const colors = l.on.geometry.attributes.color;
          for (let i = l.first; i < l.first + l.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
        }
      }
      rim.geometry.attributes.color.needsUpdate = true;
      ring.geometry.attributes.color.needsUpdate = true;
      wheel.rotation.x += (roll - wheel.rotation.x) * (1 - Math.exp(-dt * 18));
      wheel.position.y = held.has(3) ? -8.5 : -6.5;
      for (const b of sides) b.m.position.x = b.ids.some((id) => held.has(id)) ? 1.4 : 0;
      let moved = false;
      for (const b of [0, 1]) {
        const goal = held.has(mains[b]) ? 1 : 0;
        if (depth[b] === goal) continue;
        depth[b] += (goal - depth[b]) * (1 - Math.exp(-dt * 45));
        if (Math.abs(goal - depth[b]) < 0.02) depth[b] = goal;
        moved = true;
      }
      if (!moved) return;
      for (let i = 0; i < place.count; i++) place.setY(i, restY[i] - press[0][i] * depth[0] - press[1][i] * depth[1]);
      place.needsUpdate = true;
    },
    dispose() {
      const materials = new Set([plastic, parts, rubber, grip, lit, wheelLight, cloth]);
      group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); materials.add(m.material); } });
      rim.geometry.dispose();
      for (const m of materials) { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }
    },
  };
}

// A flat drawing of a mouse from above, for the buttons that pick one. Without a look it is just the outline.
export function drawMouse(type, look = null) {
  const s = shapeOf({ ...STANDARD, type });
  const parts = mouseParts(type);
  const n = (v) => Math.round(v * 10) / 10;
  const points = Array.from({ length: 60 }, (_, i) => s.outline((i / 60) * Math.PI * 2).map(n));
  const rim = points.join('L');
  const line = look ? 'rgb(0 0 0 / 55%)' : 'currentColor';
  const fill = look ? look.body : 'none';
  const m = n(s.seam * s.w), z = n(s.split * s.l);
  const out = [`<path d="M${rim}Z" fill="${fill}" stroke="${line}" stroke-width="3"/>`];
  if (look && s.split !== null) out.push(`<path d="M${points.filter((p) => p[1] <= s.split * s.l).join('L')}Z" fill="${look.main}"/>`);
  if (s.split !== null) out.push(`<path d="M${m} ${n(-s.l * 0.99)}V${z}M${n(-s.half(z, -1) * 0.96)} ${z}H${n(s.half(z, 1) * 0.96)}" stroke="${line}" stroke-width="2.4" fill="none"/>`);
  if (s.wheel) out.push(`<rect x="${m - 4.5}" y="${n(-0.8 * s.l)}" width="9" height="${n(0.42 * s.l)}" rx="4.5" fill="${look ? look.wheel : 'currentColor'}"/>`);
  const [cols, rows] = GRIDS[parts.sides] || [0, 0];
  sidePlaces(Number(parts.sides), s).forEach(([z0, z1], i) => {
    const mid = (z0 + z1) / 2, x = -s.half(mid, -1) + (rows > 1 ? 3 + (i % rows) * 8 : -2.5);
    out.push(`<rect x="${n(x)}" y="${n(z0)}" width="${rows > 1 ? 6.4 : 6}" height="${n(z1 - z0)}" rx="2" fill="${look ? look.side : 'currentColor'}"/>`);
  });
  if (parts.holes) for (let r = 0; r < 5; r++) for (let c = -2; c <= 2; c++) { const x = c * 10 + (r % 2 ? 5 : 0), y = 12 + r * 9; if (Math.hypot(x / 25, y / 56) < 1) out.push(`<circle cx="${x}" cy="${y}" r="3" fill="${line}"/>`); }
  if (s.ball) out.push(`<circle cx="${n(s.ball.x * s.w)}" cy="${n(s.ball.z * s.l)}" r="${s.ball.r}" fill="${look ? look.ball : 'currentColor'}"/>`);
  if (s.thumbWheel) out.push(`<rect x="${n(-s.half(-26, -1) - 2)}" y="-34" width="7" height="15" rx="2" fill="currentColor"/>`);
  return `<svg viewBox="-62 -72 124 144" aria-hidden="true">${out.join('')}</svg>`;
}
