// The avatar's mouse and mouse pad. Like the keyboard it is measured in millimetres: x to the right, y up, and z
// toward the person who uses it. It lies on y = 0. The thumb is on the left (-x); left-handed mice are mirrored.
import * as THREE from '../vendor/three/three.module.js';
import { edgePoints, strike, letGo } from './keyboard.js';
import { createTablet, drawTablet } from './rhythm.js';

const HIGH = 3; // the pad
const SIZE = 1.25; // a bit larger than real, as the avatar's hands are too

// ---- Shapes ----
// A mouse is built like a real one: a body that is described by its cross-section at every place along its length, with
// separate pieces of shell on it that have gaps around them.
// Along the length, t goes from -1 (the front) to 1 (the back). A list like [[-1, 20], [0, 33]] gives values on the way.
//   L, R   how far it reaches to the left (the thumb) and to the right, where it is widest
//   T      how high it is           C      where the highest line is, from left to right
//   F      how high the bottom is   bl, br how high it is widest, as a part of the height
//   el, er how round it is from there to the top: 2 is an ellipse, higher is boxier
//   il, ir how wide it is at the bottom. Below 1 it curves in, above 1 it has a rest for a finger
//   front, back  how the ends are rounded: [where that starts, how boxy, how high the end stays]
// Places on it: 'top' is [from -1 at the left to 1 at the right, t], 'left' and 'right' are [height from 0 to 1, t].
const TYPES = {
  // Two light shells, nearly the same left and right.
  gaming: {
    name: 'Gaming', l: 62.5, w: 32, h: 40,
    L: [[-1, 29.5], [-0.6, 30], [-0.1, 29.6], [0.45, 31.8], [1, 30]], T: [[-1, 17], [-0.75, 25], [-0.35, 34.5], [0.1, 40], [0.45, 37.5], [0.8, 27], [1, 17]],
    e: 2.35, b: [[-1, 0.5], [0, 0.36], [1, 0.45]], i: [[-1, 0.93], [0, 0.88], [1, 0.9]], front: [-0.86, 2.4, 0.62], back: [0.2, 2.05, 0.45],
    split: -0.1, edge: 0.86, wheel: { t: -0.62, r: 11 }, side: [[-0.3, 0.27], [0.56, 0.72]], dot: -0.02,
  },
  // Higher on the thumb's side, slopes down to the right, with buttons that flare out at the front.
  ergo: {
    name: 'Ergonomic', l: 64, w: 34, h: 44,
    L: [[-1, 32], [-0.6, 29], [-0.15, 28], [0.4, 32], [1, 30]], R: [[-1, 32], [-0.6, 31], [-0.1, 31], [0.45, 36], [1, 33]], C: [[-1, 0], [0, -6], [1, -3]],
    T: [[-1, 15], [-0.75, 25], [-0.35, 37], [0.05, 44], [0.4, 41], [0.75, 29], [1, 16]],
    el: 2.5, er: 2.05, b: [[-1, 0.5], [0, 0.36], [1, 0.4]], i: [[-1, 0.9], [0, 0.88], [1, 0.92]], front: [-0.9, 2.6, 0.6], back: [0.25, 2.1, 0.45],
    split: -0.13, edge: 0.8, chamfer: 0.07, wheel: { t: -0.6, r: 11.5 }, side: [[-0.44, 0.2], [0.54, 0.73]],
  },
  // A shell full of holes, with strips of light along the sides.
  light: {
    name: 'Honeycomb', l: 64, w: 33, h: 37.5,
    L: [[-1, 28], [-0.6, 29.5], [-0.1, 29], [0.45, 33], [1, 31]], T: [[-1, 15], [-0.75, 23], [-0.35, 32.5], [0.08, 37.5], [0.45, 34], [0.8, 23], [1, 14]],
    e: 2.3, b: [[-1, 0.5], [0, 0.4], [1, 0.45]], i: [[-1, 0.92], [0, 0.84], [1, 0.9]], front: [-0.88, 2.4, 0.62], back: [0.2, 2.05, 0.45],
    split: -0.08, edge: 0.88, wheel: { t: -0.62, r: 11 }, side: [[-0.26, 0.24], [0.5, 0.63]], logo: 0.55,
    strips: [-1, 1].map((s) => [[s, 0.62, -0.88], [s, 0.68, -0.6], [s, 0.74, -0.3], [s, 0.76, 0], [s, 0.7, 0.3], [s, 0.52, 0.58], [s, 0.24, 0.8]]),
  },
  // Many sharp pieces, a rest for the thumb and a spine with buttons.
  multi: {
    name: 'Many buttons', l: 66, w: 34, h: 41,
    L: [[-1, 21], [-0.6, 27], [-0.1, 29], [0.4, 30], [1, 26]], R: [[-1, 21], [-0.6, 29], [0, 32], [0.45, 35], [1, 29]], C: [[-1, 0], [0, -4], [1, 0]],
    T: [[-1, 13], [-0.75, 24], [-0.35, 36], [0.05, 41], [0.45, 38], [0.8, 25], [1, 12]],
    el: 1.75, er: 1.8, bl: [[-1, 0.45], [-0.3, 0.42], [0.2, 0.5], [0.7, 0.4], [1, 0.4]], br: 0.36, il: [[-1, 0.86], [-0.45, 0.9], [-0.12, 1.42], [0.3, 1.36], [0.62, 0.95], [1, 0.86]], ir: 0.86,
    front: [-0.94, 1.4, 0.6], back: [0.4, 1.85, 0.4], split: -0.12, slope: 0.08, edge: 0.84, seam: 0.2, sharp: true, rough: [0.62, 0.3], gripStyle: 'triangles',
    wheel: { t: -0.5, r: 12.5, metal: true }, topButtons: [-0.24, -0.11], logo: 0.5,
    extras: [
      { on: 'top', look: 'side', at: [[-0.15, -0.945], [0.15, -0.945], [0.17, -0.1], [0.12, 0.12], [-0.12, 0.12], [-0.17, -0.1]], r: 0.8, lift: 0.35 },
      { on: 'top', look: 'main', at: [[-0.1, 0.17], [0.1, 0.17], [0.62, -0.02], [0.66, 0.5], [0.3, 0.86], [-0.3, 0.86], [-0.6, 0.5], [-0.6, 0.06]], r: 1, lift: 0.5 },
    ],
    sideShapes: { 3: [[[0.86, -0.36], [0.86, -0.02], [0.68, 0.03], [0.68, -0.32]], [[0.86, 0.02], [0.86, 0.34], [0.68, 0.38], [0.68, 0.07]], [[0.62, -0.52], [0.62, -0.3], [0.42, -0.24], [0.42, -0.44]]] },
    side: [[-0.36, 0.38], [0.62, 0.84]], frontAt: [[-0.86, -0.42], [0.7, 0.88]],
  },
  // A panel of numbered keys for the thumb, and a rest for the ring finger.
  mmo: {
    name: '12 side buttons', l: 59.5, w: 37, h: 43,
    L: [[-1, 28], [-0.6, 32], [-0.1, 33.5], [0.4, 34], [1, 30]], R: [[-1, 30], [-0.6, 32], [0, 32], [0.45, 34], [1, 31]], C: [[-1, 0], [0, -3], [1, -2]],
    T: [[-1, 17], [-0.75, 26], [-0.35, 37], [0.08, 43], [0.45, 40], [0.8, 28], [1, 16]],
    el: 2.7, er: 2.1, bl: 0.45, br: [[-1, 0.42], [0, 0.52], [1, 0.4]], il: [[-1, 0.92], [0, 0.95], [1, 0.9]], ir: [[-1, 0.9], [-0.5, 0.95], [-0.05, 1.3], [0.35, 1.28], [0.75, 0.98], [1, 0.9]],
    front: [-0.88, 2.4, 0.6], back: [0.25, 2.1, 0.45], split: 0.12, edge: 0.84, seam: 0.2, wheel: { t: -0.6, r: 12 }, topButtons: [-0.27, -0.08], logo: 0.56,
    extras: [{ on: 'top', look: 'side', at: [[-0.17, -0.955], [0.17, -0.955], [0.17, 0.1], [0.1, 0.2], [-0.1, 0.2], [-0.17, 0.1]], r: 2, lift: 0.3 }],
    side: [[-0.44, 0.44], [0.22, 0.82]], gripStyle: 'dots',
  },
  // A big soft rest for the thumb, and wheels of metal.
  office: {
    name: 'Thumb wheel', l: 62.5, w: 38, h: 51,
    L: [[-1, 24], [-0.6, 27], [-0.2, 28], [0.3, 33], [1, 29]], R: [[-1, 27], [-0.6, 29], [-0.1, 32], [0.4, 37], [1, 32]], C: [[-1, 0], [-0.4, -3], [0.1, -8], [1, -2]],
    T: [[-1, 17], [-0.75, 28], [-0.4, 42], [0, 51], [0.35, 49], [0.7, 36], [1, 18]],
    el: 2.5, er: 2, bl: [[-1, 0.45], [-0.4, 0.45], [0.1, 0.6], [0.6, 0.56], [1, 0.4]], br: 0.32, il: [[-1, 0.88], [-0.5, 0.9], [-0.22, 1.1], [0.08, 1.5], [0.42, 1.44], [0.8, 1.08], [1, 0.9]], ir: 0.92,
    front: [-0.9, 2.6, 0.6], back: [0.3, 2.1, 0.42], split: -0.3, slope: -0.05, edge: 0.88, rough: [0.7, 0.62], gripStyle: 'flow',
    wheel: { t: -0.62, r: 12, metal: true }, topButtons: [-0.2], side: [[-0.2, 0.24], [0.56, 0.64]], thumbWheel: { t: 0, f: 0.82 }, logo: 0.6,
    extras: [{ on: 'left', look: 'body', at: [[0.73, -0.17], [0.9, -0.17], [0.9, 0.36], [0.73, 0.36]], r: 5, lift: 0.4, quiet: true }],
    gripShapes: [{ on: 'left', at: [[0.02, -0.12], [0.5, -0.24], [0.53, 0.3], [0.4, 0.74], [0.02, 0.66]], r: 5 }],
  },
  // You hold it like a handshake: a high edge with a strip of metal, and the buttons on the slope to the right.
  vertical: {
    name: 'Vertical', l: 60, w: 40, h: 78,
    L: [[-1, 28], [-0.5, 25], [0, 25], [0.5, 30], [1, 32]], R: [[-1, 34], [-0.4, 41], [0.2, 44], [1, 42]], C: [[-1, -10], [-0.5, -15], [0, -14], [0.5, -8], [1, -2]],
    T: [[-1, 54], [-0.75, 70], [-0.45, 78], [-0.1, 72], [0.25, 57], [0.6, 41], [1, 25]],
    el: 2.6, er: [[-1, 1.75], [0, 1.6], [1, 1.9]], bl: [[-1, 0.5], [-0.3, 0.72], [0.3, 0.66], [1, 0.4]], br: 0.14, il: [[-1, 1.02], [-0.4, 1.2], [0.2, 1.5], [0.7, 1.32], [1, 1]], ir: 0.95,
    front: [-0.84, 2.2, 0.5], back: [0.12, 2.25, 0.4], wheel: { t: -0.52, r: 11, x: 0.44, tilt: 0.92, metal: true }, rough: [0.75, 0.6], gripStyle: 'flow', palm: 0.05, logo: 0.6,
    mainShapes: [[[0.17, -0.93], [0.17, -0.02], [0.43, -0.06], [0.43, -0.93]], [[0.455, -0.93], [0.455, -0.06], [0.8, -0.14], [0.76, -0.93]]],
    side: [[-0.62, -0.02], [0.79, 0.88]], topAt: [[0.35, 0.53], [-0.24, -0.12]],
    extras: [{ on: 'top', look: 'metal', at: [[-0.42, -0.9], [0.13, -0.9], [0.13, 0.14], [0.02, 0.26], [-0.28, 0.26], [-0.42, 0.14]], r: 4, lift: 0.7 }],
    gripShapes: [{ on: 'left', at: [[0.06, -0.8], [0.68, -0.72], [0.7, 0.1], [0.5, 0.72], [0.06, 0.7]], r: 5 }],
  },
  // A shiny plate on a band, on a dark base.
  small: {
    name: 'Small', l: 49.5, w: 30, h: 38.5,
    L: [[-1, 28.5], [-0.5, 28.5], [0, 27], [0.5, 29.5], [1, 28]], T: [[-1, 15], [-0.75, 24], [-0.35, 33.5], [0.1, 38.5], [0.5, 36], [0.8, 27.5], [1, 18]],
    e: 2.5, b: [[-1, 0.62], [0, 0.6], [1, 0.62]], i: [[-1, 0.9], [0, 0.86], [1, 0.9]], front: [-0.55, 2.5, 0.65], back: [0.3, 2.2, 0.6],
    wheel: { t: -0.6, r: 9.5 }, rough: [0.45, 0.24], side: [[-0.3, 0.24], [0.42, 0.56]], logo: 0.45,
    mainShapes: [[[-0.012, -0.95], [-0.8, -0.93], [-0.86, -0.3], [-0.8, 0.3], [-0.85, 0.78], [-0.45, 0.9], [-0.012, 0.92]], [[0.012, -0.95], [0.8, -0.93], [0.86, -0.3], [0.8, 0.3], [0.85, 0.78], [0.45, 0.9], [0.012, 0.92]]],
    extras: ['left', 'right'].map((on) => ({ on, look: 'side', at: [[0.02, -0.96], [0.42, -0.96], [0.52, -0.5], [0.66, 0], [0.56, 0.5], [0.36, 0.95], [0.02, 0.95]], r: 4, lift: 0.3, gap: 0 })),
  },
  // One smooth plate that floats on a thin base.
  slim: {
    name: 'Slim', l: 56.7, w: 28.5, h: 21.6,
    L: [[-1, 28.5], [0, 28.5], [1, 28.5]], T: [[-1, 10], [-0.6, 17], [0, 21.6], [0.6, 18], [1, 11]], F: [[-1, 8], [-0.7, 2.5], [-0.3, 1], [0.3, 1], [0.7, 2.5], [1, 8]],
    e: 2.6, b: [[-1, 0.4], [0, 0.55], [1, 0.4]], i: [[-1, 0.6], [0, 0.66], [1, 0.6]], front: [-0.45, 2.9, 0.75], back: [0.45, 2.9, 0.75], wheel: { t: -0.6, r: 0 }, rough: [0.3, 0.12], logo: 0.5,
    mainShapes: [[[-0.95, -0.94], [0.95, -0.94], [0.955, 0], [0.95, 0.94], [-0.95, 0.94], [-0.955, 0]]], mainR: 16, side: [[-0.3, 0.24], [0.2, 0.42]],
  },
  // From the nineties: a flat front with two buttons, a round back and a cable.
  retro: {
    name: 'Retro', l: 57, w: 32, h: 34,
    L: [[-1, 25.5], [-0.5, 26], [-0.1, 26.5], [0.4, 32], [0.7, 32.5], [1, 31]], T: [[-1, 17], [-0.6, 23], [-0.1, 31], [0.35, 34], [0.7, 29.5], [1, 19]],
    e: [[-1, 4.2], [-0.2, 3.2], [0.4, 2.5], [1, 2.4]], b: [[-1, 0.4], [1, 0.42]], i: 0.96, front: [-0.95, 3, 0.75], back: [0.15, 2.1, 0.5],
    split: -0.4, edge: 0.975, seam: 0, seamAt: 0.14, wheel: { t: -0.6, r: 0 }, rough: [0.36, 0.34], straight: true, side: [[-0.3, 0.24], [0.5, 0.66]], logo: 0.35,
    extras: [{ on: 'top', look: 'body', at: [[-0.985, -0.34], [0.985, -0.34], [0.985, -0.32], [-0.985, -0.32]], r: 0.2, lift: 0.05, gap: 0.25, quiet: true }],
  },
  // The thumb rolls a ball. The body bends around it and ends far to the right.
  trackball: {
    name: 'Thumb trackball', l: 67, w: 46, h: 48,
    L: [[-1, 26], [-0.65, 35], [-0.3, 40], [0.05, 35], [0.4, 23], [0.75, 17], [1, 16]], R: [[-1, 24], [-0.5, 38], [0, 44], [0.45, 44], [0.8, 38], [1, 30]], C: [[-1, 0], [-0.3, 3], [0.2, 9], [0.7, 16], [1, 18]],
    T: [[-1, 17], [-0.7, 28], [-0.3, 41], [0.1, 48], [0.45, 42], [0.8, 28], [1, 15]],
    el: [[-1, 2.2], [-0.3, 1.7], [0.3, 1.9], [1, 2.1]], er: 2.1, bl: [[-1, 0.42], [-0.25, 0.3], [0.5, 0.35], [1, 0.4]], br: 0.34, il: [[-1, 0.9], [-0.25, 1.06], [0.3, 1.06], [1, 0.9]], ir: 0.92,
    front: [-0.75, 2.1, 0.55], back: [0.35, 2.3, 0.45], split: -0.2, edge: 0.84, leftEdge: 0.4, wheel: { t: -0.62, r: 11, x: 0.02 }, rough: [0.68, 0.6], gripStyle: 'flow', logo: 0.3,
    ball: { x: -0.6, y: 0.5, t: -0.2, r: 17, color: '#2f5d8c' }, frontAt: [[-0.82, -0.36], null], frontTop: [-0.62, -0.45], side: [[0.12, 0.6], [0.5, 0.64]], palm: 0.3,
  },
  // Four large buttons around a ball with a ring to scroll, on a wedge.
  bigball: {
    name: 'Big trackball', l: 64, w: 54, h: 42,
    L: [[-1, 47], [-0.4, 45], [0.2, 45], [0.7, 48], [1, 52]], T: [[-1, 38], [-0.6, 35.5], [0, 27], [0.6, 17], [1, 10]], e: 7, b: 0.72, i: [[-1, 0.96], [1, 1]],
    front: [-0.93, 2.6, 0.85], back: [0.93, 2.6, 0.7], wheel: { t: -0.2, r: 0 }, rough: [0.5, 0.2], palm: 0.75, logo: 0.8,
    ball: { x: 0, y: 0.72, t: -0.17, r: 27, color: '#3a3d46', ring: 'knurled' }, side: [[-0.4, 0.3], [0.45, 0.8]],
    aroundBall: true,
  },
};
const BASE = { F: 1, tuck: 0.075, C: 0, e: 2.2, b: 0.4, i: 0.9, edge: 0.86, seam: 0.014, slope: 0, chamfer: 0, rough: [0.55, 0.48], gripStyle: 'dots', logo: 0.55, palm: 0.22, extras: [], topButtons: [-0.3, -0.17], frontAt: [[-0.84, -0.44], [0.62, 0.8]], ball: null, thumbWheel: null, strips: null };
export const MOUSE_TYPES = [...Object.entries(TYPES).map(([id, { name, ball }]) => ({ id, name, ball: !!ball })), { id: 'tablet', name: 'Pen tablet', ball: false }];
// What a real one has. Every one of these can be changed.
export const mouseParts = (type) => ({
  sides: { mmo: '12', multi: '3', small: '0', slim: '0', retro: '0', trackball: '0', bigball: '0', tablet: '0' }[type] || '2',
  top: { multi: '2', light: '1', mmo: '2', office: '1', vertical: '1' }[type] || '0',
  front: { multi: '2', trackball: '2' }[type] || '0',
  both: false, holes: type === 'light', grip: ['multi', 'mmo', 'office', 'vertical'].includes(type), cable: ['retro', 'light', 'multi', 'ergo'].includes(type), sideLight: type === 'mmo',
  ring: ['gaming', 'light', 'multi', 'mmo'].includes(type), logo: ['light', 'multi', 'mmo'].includes(type),
});
const STANDARD = { type: 'gaming', size: 1, wide: 1, long: 1, tall: 1, ...mouseParts('gaming'), pad: 'rect', padSize: 1 };

// A smooth line through [t, value] points, or one value everywhere.
function curve(points) {
  if (!Array.isArray(points)) return () => points;
  const slope = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (t) => {
    let i = 0;
    while (i < points.length - 2 && t > points[i + 1][0]) i++;
    const [x0, y0] = points[i], [x1, y1] = points[i + 1], w = x1 - x0, k = Math.min(1, Math.max(0, (t - x0) / w)), k2 = k * k, k3 = k2 * k;
    return (2 * k3 - 3 * k2 + 1) * y0 + (k3 - 2 * k2 + k) * w * slope[i] + (3 * k2 - 2 * k3) * y1 + (k3 - k2) * w * slope[i + 1];
  };
}
const capsule = (x, t, halfX, halfT) => [[x - halfX, t - halfT], [x + halfX, t - halfT], [x + halfX, t + halfT], [x - halfX, t + halfT]];
const GRIDS = { 1: [1, 1], 2: [2, 1], 3: [3, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 12: [4, 3] }; // along the mouse, and up

function shapeOf({ type, wide, long, tall }) {
  const d = TYPES[type] || TYPES.gaming;
  const s = { ...BASE, ...d, wheel: { x: 0, ...d.wheel } };
  const c = {};
  for (const [name, value] of Object.entries({ L: s.L, R: s.R || s.L, T: s.T, C: s.C, F: s.F, bl: s.bl ?? s.b, br: s.br ?? s.b, el: s.el ?? s.e, er: s.er ?? s.e, il: s.il ?? s.i, ir: s.ir ?? s.i })) c[name] = curve(value);
  s.w = d.w * wide; s.l = d.l * long; s.h = d.h * tall;
  const cap = (t) => {
    const [at, n, stays] = t < 0 ? s.front : s.back;
    const k = Math.max(0, (Math.abs(t) - Math.abs(at)) / (1 - Math.abs(at)));
    const width = (1 - Math.min(1, k) ** n) ** (1 / n);
    const kh = Math.max(0, (Math.abs(t) - 0.9) / 0.1);
    return [width, stays + (1 - stays) * Math.sqrt(1 - Math.min(1, kh) ** 2)];
  };
  const known = new Map(); // the same places are asked for many times
  s.section = (t) => {
    if (known.has(t)) return known.get(t);
    const [width, high] = cap(t);
    const F = c.F(t) * tall, T = F + (c.T(t) * tall - F) * high;
    const q = { L: c.L(t) * wide * width, R: c.R(t) * wide * width, C: c.C(t) * wide * width, F, T, bl: F + (T - F) * c.bl(t), br: F + (T - F) * c.br(t), el: c.el(t), er: c.er(t), il: c.il(t), ir: c.ir(t) };
    known.set(t, q);
    return q;
  };
  // The front and the back curve in toward the bottom.
  s.along = (t, y) => t * s.l * (1 - s.tuck * Math.min(1, Math.max(0, (Math.abs(t) - 0.5) / 0.5)) ** 2 * Math.max(0, 1 - y / (0.42 * s.h)) ** 2);
  s.top = (X, t) => {
    const q = s.section(t), left = X < 0, a = Math.min(1, Math.abs(X)), e = left ? q.el : q.er, B = left ? q.bl : q.br;
    const y = B + (q.T - B) * (1 - a ** e) ** (1 / e);
    return [q.C + X * (left ? q.C + q.L : q.R - q.C), y, s.along(t, y)];
  };
  s.side = (side, f, t) => {
    const q = s.section(t), left = side < 0, e = left ? q.el : q.er, B = left ? q.bl : q.br, i = left ? q.il : q.ir, edge = left ? -q.L : q.R;
    const y = q.F + f * (q.T - q.F);
    if (y >= B) return [q.C + (edge - q.C) * Math.max(0, 1 - Math.min(1, (y - B) / (q.T - B)) ** e) ** (1 / e), y, s.along(t, y)];
    // A rest for a finger is a lip at the bottom that curves up to the side.
    const lip = 0.24 * Math.min(1, Math.max(0, (i - 1) / 0.2)), k = Math.max(0, (y - q.F) / (B - q.F) - lip) / (1 - lip);
    return [edge * (i + (1 - i) * Math.sin((k * Math.PI) / 2)), y, s.along(t, y)];
  };
  // Around the bottom, for the light.
  s.around = () => {
    const at = Array.from({ length: 49 }, (_, i) => Math.sin(((i / 48) * 2 - 1) * (Math.PI / 2)));
    return [...at.map((t) => s.side(1, 0.045, t)), ...at.slice(1, -1).reverse().map((t) => s.side(-1, 0.045, t))];
  };
  // Its edge seen from above.
  s.outline = (n) => {
    const at = Array.from({ length: 49 }, (_, i) => Math.sin(((i / 48) * 2 - 1) * (Math.PI / 2)));
    const x = (t, side) => { const q = s.section(t); return side < 0 ? -q.L * Math.max(1, q.il) * n : q.R * Math.max(1, q.ir) * n; };
    return [...at.map((t) => [x(t, 1), t * s.l]), ...at.slice(1, -1).reverse().map((t) => [x(t, -1), t * s.l])];
  };
  s.widest = Math.max(...s.outline(1).map(([x]) => Math.abs(x)));

  // The main buttons
  const wheelX = s.wheel.x, m = s.seamAt || 0, g = s.seam || 0.012;
  const main = (at, more) => ({ on: 'top', look: 'main', trim: !!s.aroundBall, at, r: s.sharp ? 1.2 : s.mainR || 4.5, lift: 0.55, ...more });
  if (s.aroundBall) {
    const { t: bt, r } = s.ball, R = r + 9.5;
    const bite = (from, to) => Array.from({ length: 9 }, (_, i) => { const a = from + ((to - from) * i) / 8; return [(Math.cos(a) * R) / s.w * 1.08, bt + (Math.sin(a) * R) / s.l]; });
    const H = Math.PI / 2, q = 0.05;
    s.mains = [main([[-0.88, bt + 0.04], ...bite(2 * H - q, H + 0.32), [-0.2, 0.62], [-0.88, 0.74]], { r: 2 }), main([[0.88, bt + 0.04], ...bite(q, H - 0.32), [0.2, 0.62], [0.88, 0.74]], { r: 2 })];
    s.extras = [[-1, 3 * H - 0.32, 2 * H + q], [1, 3 * H + 0.32, 4 * H - q]].map(([k, a, b]) => main([[k * 0.88, bt - 0.04], [k * 0.88, -0.88], [k * 0.2, -0.86], ...bite(a, b)], { r: 2 }));
  } else if (s.mainShapes) s.mains = s.mainShapes.map((at) => main(at));
  else {
    const edge = [s.leftEdge || s.edge, s.edge], z0 = -0.955;
    s.mains = [-1, 1].map((k, n) => main([[m + k * g, z0], [k * edge[n], z0 + s.chamfer], [k * edge[n], s.split - s.slope * (k < 0 ? 1 : -0.3)], [m + k * g, s.split]]));
  }

  const [[t0, t1], [f0, f1]] = d.side || [[-0.3, 0.25], [0.5, 0.7]];
  s.sidePlaces = (count) => {
    if (d.sideShapes && d.sideShapes[count]) return d.sideShapes[count].map((at) => ({ on: 'left', at, r: 0.8, lift: 1.1 }));
    const [cols, rows] = GRIDS[count] || [0, 0];
    const own = type === 'mmo' && rows > 1; // made for a panel of keys
    const a0 = own || rows < 2 || s.frontTop ? t0 : Math.min(t0, -0.36), a1 = own || rows < 2 ? t1 : Math.max(t1, 0.36);
    const [b0, b1] = own ? [f0, f1] : rows > 1 ? [rows > 2 ? 0.24 : 0.36, 0.82] : type === 'mmo' ? [0.52, 0.68] : [f0, f1];
    const list = [];
    for (let i = 0; i < cols; i++) {
      for (let r = 0; r < rows; r++) {
        const dt = (a1 - a0) / cols, df = (b1 - b0) / rows, gap = rows > 1 ? 0.012 : 0.008;
        const z0 = a0 + i * dt + gap, z1 = a0 + (i + 1) * dt - gap, y1 = b1 - r * df - 0.012, y0 = b1 - (r + 1) * df + 0.012;
        // A single row gets thinner toward its ends, and the keys of a panel lean back a little.
        const thin = rows === 1 ? (y1 - y0) * 0.22 : 0, lean = rows > 1 ? 0.03 : 0.02;
        const L = i === 0 ? thin : 0, R = i === cols - 1 ? thin : 0;
        const tip = (y) => lean * ((b0 + b1) / 2 - y) / (b1 - b0) * 2;
        list.push({ on: 'left', at: [[y1 - L, z0 + tip(y1)], [y1 - R, z1 + tip(y1)], [y0 + R * 0.6, z1 + tip(y0)], [y0 + L * 0.6, z0 + tip(y0)]], r: rows > 1 ? 1.6 : 2.4, lift: rows > 1 ? 1.5 : 1.1, wide: rows > 1 ? 0.7 : 0.6 });
      }
    }
    return list;
  };
  s.topPlaces = d.topAt ? [{ on: 'top', at: [[d.topAt[0][0], d.topAt[1][0]], [d.topAt[0][1], d.topAt[1][0]], [d.topAt[0][1], d.topAt[1][1]], [d.topAt[0][0], d.topAt[1][1]]], r: 2, lift: 1.1 }]
    : (s.topButtons.length > 1 ? s.topButtons : [s.topButtons[0], s.topButtons[0] + 0.13]).map((t) => ({ on: 'top', at: capsule(wheelX + m, t, 3.6 / s.w, 0.05), r: 1.6, lift: 1.1 }));
  const [[z0, z1], high] = s.frontAt, half = (z1 - z0) / 2;
  s.frontPlaces = [0, 1].map((i) => {
    const a = z0 + i * half + 0.008, b = z0 + (i + 1) * half - 0.008;
    return high ? { on: 'left', at: [[high[1], a], [high[1], b], [high[0], b], [high[0], a]], r: s.sharp ? 0.8 : 2, lift: 0.9 }
      : { on: 'top', at: [[s.frontTop[0], a], [s.frontTop[1], a], [s.frontTop[1], b], [s.frontTop[0], b]], r: 2.5, lift: 1 };
  });
  s.grips = (sides) => {
    const look = { r: 5, lift: 0.4 };
    if (d.gripShapes) return d.gripShapes.map((p) => ({ ...look, ...p }));
    const many = sides > 4, top = GRIDS[sides]?.[1] > 1 ? 0.32 : 0.46;
    return [...(many || s.frontTop ? [] : [{ ...look, on: 'left', at: [[top, -0.42], [top, 0.34], [top * 0.75, 0.56], [0.06, 0.5], [0.06, -0.34]] }]),
      { ...look, on: 'right', at: [[0.5, -0.5], [0.56, 0], [0.5, 0.42], [0.36, 0.6], [0.08, 0.54], [0.08, -0.42]] }];
  };
  return s;
}

// ---- Pieces of shell ----
const placeOn = (s, p, a, z) => (p.on === 'top' ? s.top(Math.max(-0.999, Math.min(0.999, a / s.w)), z / s.l) : s.side(p.on === 'left' ? -1 : 1, Math.max(0, Math.min(0.999, a / s.h)), z / s.l));
// The edge of a piece in millimetres, with round corners, as evenly spread points that each know which way is in.
function edgeOf(s, p, count = 0) {
  const scale = p.on === 'top' ? s.w : s.h;
  const corners = p.at.map(([a, t]) => [a * scale, Math.max(-0.995, Math.min(0.995, t)) * s.l]);
  const line = [];
  corners.forEach((c, i) => {
    const before = corners[(i + corners.length - 1) % corners.length], after = corners[(i + 1) % corners.length];
    const toward = (q) => { const far = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, k = Math.min(p.r, far * 0.48) / far; return [c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k]; };
    const a = toward(before), b = toward(after);
    for (let n = 0; n <= 6; n++) { const k = n / 6, j = 1 - k; line.push([j * j * a[0] + 2 * j * k * c[0] + k * k * b[0], j * j * a[1] + 2 * j * k * c[1] + k * k * b[1]]); }
  });
  const far = [0];
  for (let i = 0; i < line.length; i++) { const a = line[i], b = line[(i + 1) % line.length]; far.push(far[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const total = far[line.length], points = [];
  if (!count) count = Math.round(Math.min(200, Math.max(44, total / 1.3)));
  for (let n = 0, i = 0; n < count; n++) {
    const d = (n / count) * total;
    while (far[i + 1] < d) i++;
    const a = line[i], b = line[(i + 1) % line.length], k = (d - far[i]) / (far[i + 1] - far[i] || 1);
    points.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
  }
  const area = points.reduce((n, a, i) => { const b = points[(i + 1) % count]; return n + a[0] * b[1] - b[0] * a[1]; }, 0);
  const way = Math.sign(area);
  const inward = points.map((_, i) => {
    const a = points[(i + count - 1) % count], b = points[(i + 1) % count], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / d) * way, ((b[0] - a[0]) / d) * way];
  });
  const middle = points.reduce((m, q) => [m[0] + q[0] / count, m[1] + q[1] / count], [0, 0]);
  return { points, inward, middle, total };
}
// A point this far above the surface.
function above(s, p, a, z, lift) {
  const at = placeOn(s, p, a, z);
  if (!lift) return at;
  const e = 0.25, one = placeOn(s, p, a + e, z), two = placeOn(s, p, a - e, z), three = placeOn(s, p, a, z + e), four = placeOn(s, p, a, z - e);
  const u = [one[0] - two[0], one[1] - two[1], one[2] - two[2]], v = [three[0] - four[0], three[1] - four[1], three[2] - four[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  // Out is up on the top, and away from the middle on the sides.
  const out = p.on === 'top' ? n[1] : p.on === 'left' ? -n[0] : n[0];
  const k = (lift * (Math.sign(out) || 1)) / (Math.hypot(...n) || 1);
  return [at[0] + n[0] * k, at[1] + n[1] * k, at[2] + n[2] * k];
}
function panel(s, p) {
  const { points, inward, middle, total } = edgeOf(s, p);
  const n = points.length, lift = p.lift ?? 0.5, soft = p.wide || 0.45;
  const inset = (d) => points.map((q, i) => [q[0] + inward[i][0] * d, q[1] + inward[i][1] * d]);
  const rings = p.flat ? [[points, lift]] : [[points, -1.4], [inset(0.08), lift * 0.35], [inset(soft * 0.6), lift * 0.85], [inset(soft * 1.5), lift]];
  const last = rings[rings.length - 1][0], steps = Math.min(16, Math.max(4, Math.round(total / 14)));
  for (let i = 1; i <= steps; i++) rings.push([last.map((q) => [q[0] + (middle[0] - q[0]) * (i / steps), q[1] + (middle[1] - q[1]) * (i / steps)]), lift]);
  const pos = [], uv = [], index = [];
  const box = [0, 1].map((k) => [Math.min(...points.map((q) => q[k])), Math.max(...points.map((q) => q[k]))]);
  rings.forEach(([ring, high], r) => ring.forEach((q, i) => {
    pos.push(...above(s, p, q[0], q[1], high));
    if (p.box) uv.push((q[1] - box[1][0]) / (box[1][1] - box[1][0]), (q[0] - box[0][0]) / (box[0][1] - box[0][0]));
    else uv.push(q[1] / 24, q[0] / 24);
    if (r) { const a = (r - 1) * n + i, b = (r - 1) * n + ((i + 1) % n); index.push(a, b, b + n, a, b + n, a + n); }
  }));
  return geometry(pos, facing(index, pos, p), uv);
}
// Turn the triangles around if they face into the mouse.
function facing(index, pos, p) {
  let sum = 0;
  for (let i = Math.max(0, index.length - 960); i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    sum += p.on === 'top' ? u[2] * v[0] - u[0] * v[2] : (u[1] * v[2] - u[2] * v[1]) * (p.on === 'left' ? -1 : 1);
  }
  if (sum < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  return index;
}
function gapAround(s, p) {
  const { points, inward } = edgeOf(s, p);
  const wide = p.gap ?? 0.5, n = points.length, pos = [], index = [];
  points.forEach((q, i) => {
    const [x, z] = inward[i];
    pos.push(...above(s, p, q[0] - x * wide, q[1] - z * wide, 0.28), ...above(s, p, q[0] + x * 1.1, q[1] + z * 1.1, 0.28));
    const a = i * 2, b = ((i + 1) % n) * 2;
    index.push(a, a + 1, b + 1, a, b + 1, b);
  });
  return geometry(pos, facing(index, pos, p));
}

function geometry(pos, index, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
function joined(list) {
  const pos = [], index = [];
  for (const g of list) {
    const from = pos.length / 3;
    pos.push(...g.attributes.position.array);
    index.push(...Array.from(g.index.array, (i) => i + from));
    g.dispose();
  }
  return geometry(pos, index);
}
// A wheel with ridges.
function knurled(r, wide, teeth) {
  const pos = [], index = [], n = teeth * 2, half = wide / 2;
  const row = [[-half, r - 1.6], [-half + 1, r - 0.2], [half - 1, r - 0.2], [half, r - 1.6]];
  for (let i = 0; i < n; i++) for (const [x, q] of row) { const a = (i / n) * Math.PI * 2, d = i % 2 ? q - 0.75 : q; pos.push(x, Math.cos(a) * d, Math.sin(a) * d); }
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = i * 4 + j, b = ((i + 1) % n) * 4 + j; index.push(a, a + 1, b + 1, a, b + 1, b); }
  return geometry(pos, index);
}
// The ring to scroll with, around a big ball.
function knurledRing(r, high, teeth) {
  const pos = [], index = [], n = teeth * 2;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, d = i % 2 ? 0.9 : 0; for (const [q, y] of [[r + 2.6 - d, -2], [r + 2.2 - d, high * 0.6 - d * 0.3], [r - 1.5, high], [r - 5, high * 0.4]]) pos.push(Math.cos(a) * q, y, Math.sin(a) * q); }
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = i * 4 + j, b = ((i + 1) % n) * 4 + j; index.push(a, a + 1, b + 1, a, b + 1, b); }
  return geometry(pos, index);
}

// The edge of the hole that a ball sits in: where the shell is just outside of the ball.
function socket(s, center, r) {
  const p = { on: 'left' }, z0 = center.z, a0 = center.y, points = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    let d = 0, q;
    do { d += 0.25; q = placeOn(s, p, a0 + Math.sin(a) * d, z0 + Math.cos(a) * d); } while (d < r * 2 && Math.hypot(q[0] - center.x, q[1] - center.y, q[2] - center.z) < r);
    points.push(new THREE.Vector3(...q));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 160, 1.1, 8, true);
}

function shell(s) {
  const ALONG = 110, WALL = 9, ARC = 34;
  const pos = [], uv = [], index = [], across = 2 * (WALL + ARC) + 1;
  // Room under the main buttons, so they can go down.
  const holesFor = s.mains.map((p) => { const { points, inward } = edgeOf(s, p); return points.map((q, i) => [q[0] + inward[i][0] * 1.5, q[1] + inward[i][1] * 1.5]); });
  const inside = (line, x, z) => { let on = false; for (let i = 0, j = line.length - 1; i < line.length; j = i++) if (line[i][1] > z !== line[j][1] > z && x < ((line[j][0] - line[i][0]) * (z - line[i][1])) / (line[j][1] - line[i][1]) + line[i][0]) on = !on; return on; };
  for (let i = 0; i <= ALONG; i++) {
    const t = Math.sin(((i / ALONG) * 2 - 1) * (Math.PI / 2)), q = s.section(t);
    for (let j = 0; j < across; j++) {
      const side = j < across / 2 ? -1 : 1, k = side < 0 ? j : across - 1 - j;
      let at;
      if (k < WALL) { const B = side < 0 ? q.bl : q.br; at = s.side(side, ((k / WALL) * (B - q.F)) / (q.T - q.F || 1), t); }
      else {
        const a = ((k - WALL) / ARC) * (Math.PI / 2), e = side < 0 ? q.el : q.er, X = side * Math.max(0, Math.cos(a)) ** (2 / e);
        at = s.top(X, t);
        if (holesFor.some((line) => inside(line, X * s.w, t * s.l))) at = above(s, { on: 'top' }, X * s.w, t * s.l, -2);
      }
      pos.push(...at);
      uv.push(0.5 + at[0] / (2.12 * s.widest), 0.5 - at[2] / (2.07 * s.l));
      if (i && j) { const a = (i - 1) * across + j - 1, b = a + across; index.push(a, b, b + 1, a, b + 1, a + 1); }
    }
  }
  return geometry(pos, facing(index, pos, { on: 'top' }), uv);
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
// The middles of the holes.
function holes(s) {
  const list = [], from = (s.split ?? -0.1) * s.l + 7;
  for (let row = 0; from + row * 6.1 < s.l * 0.88; row++) {
    for (let col = -5; col <= 5; col++) {
      const cx = col * 7 + (row % 2 ? 3.5 : 0), cz = from + row * 6.1, q = s.section(cz / s.l);
      if (cx > -q.L * 0.8 && cx < q.R * 0.8) list.push([cx, cz]);
    }
  }
  return list;
}
function hexagons(s, x, r, dx = 0, dz = 0) {
  x.beginPath();
  for (const [cx, cz] of holes(s)) {
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) * (Math.PI / 3); x[i ? 'lineTo' : 'moveTo'](cx + dx + Math.cos(a) * r, cz + dz + Math.sin(a) * r); }
    x.closePath();
  }
  x.fill();
}
function logo(s, x, color) {
  x.save();
  const [cx] = s.top(0, s.logo);
  x.translate(cx, s.logo * s.l);
  x.strokeStyle = color;
  x.lineWidth = 2;
  x.lineCap = x.lineJoin = 'round';
  x.beginPath(); x.moveTo(-5.4, -4.6); x.lineTo(0, 5.4); x.lineTo(5.4, -4.6); x.moveTo(-2, -4.6); x.lineTo(0, -0.8); x.lineTo(2, -4.6); x.stroke();
  x.restore();
}
function paintShell(texture, s, open, body) {
  onShell(texture, s, (x) => {
    x.fillStyle = body;
    x.fillRect(-200, -200, 400, 400);
    if (s.dot !== undefined) { x.fillStyle = 'rgba(130,240,170,.8)'; x.beginPath(); x.arc(0, s.dot * s.l, 0.8, 0, 7); x.fill(); }
    if (open) {
      x.fillStyle = 'rgba(255,255,255,.2)'; hexagons(s, x, 3.1, 0.35, 0.45); // the light catches the edge of each hole
      x.fillStyle = 'rgba(0,0,0,.55)'; hexagons(s, x, 3.1, -0.2, -0.25);
      x.fillStyle = '#040405'; hexagons(s, x, 2.85);
    } else logo(s, x, 'rgba(140,140,146,.45)');
  });
}
// What shines through the shell: the logo, or what is inside a shell with holes.
function paintLogo(texture, s, open) {
  onShell(texture, s, (x) => {
    x.fillStyle = '#000';
    x.fillRect(-200, -200, 400, 400);
    if (open) { x.fillStyle = '#5a5a5a'; hexagons(s, x, 2.2); } else logo(s, x, '#fff');
  });
}
// The number on a key.
function numberOn(n, light) {
  const t = canvasTexture(96, 96), x = t.image.getContext('2d');
  x.fillStyle = light ? '#000' : '#fff';
  x.fillRect(0, 0, 96, 96);
  x.fillStyle = light ? '#fff' : '#9a9a9a';
  x.font = '600 50px "Segoe UI", sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(String(n), 48, 51);
  return t;
}
// What rubber parts feel like.
function pattern(kind) {
  const t = canvasTexture(256, 256), x = t.image.getContext('2d');
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 256, 256);
  x.strokeStyle = x.fillStyle = 'rgba(0,0,0,.42)';
  if (kind === 'flow') { x.lineWidth = 7; for (let i = -1; i < 9; i++) { x.beginPath(); for (let p = 0; p <= 256; p += 8) x.lineTo(p, i * 32 + 16 + 12 * Math.sin((p / 256) * Math.PI * 2)); x.stroke(); } }
  if (kind === 'dots') for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { x.beginPath(); x.arc(i * 16 + (j % 2 ? 12 : 4), j * 16 + 8, 4.6, 0, 7); x.fill(); }
  if (kind === 'triangles') { x.lineWidth = 5; for (let i = -4; i < 9; i++) { x.beginPath(); x.moveTo(i * 32, 0); x.lineTo(i * 32 + 128, 256); x.moveTo(i * 32 + 128, 0); x.lineTo(i * 32, 256); x.stroke(); } }
  return t;
}

function shadow() {
  const t = canvasTexture(128, 128), x = t.image.getContext('2d');
  const g = x.createRadialGradient(64, 64, 20, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,.55)');
  g.addColorStop(0.5, 'rgba(0,0,0,.2)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return t;
}
// Fine dots, so you can see a ball turn.
function speckles() {
  const t = canvasTexture(512, 256), x = t.image.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 420; i++) {
    const a = (i * 0.618034) % 1, b = Math.acos(1 - 2 * ((i + 0.5) / 420)) / Math.PI;
    x.fillStyle = i % 2 ? 'rgba(0,0,0,.3)' : 'rgba(255,255,255,.9)';
    x.beginPath(); x.ellipse(a * 512, b * 256, 1.5 / Math.max(0.3, Math.sin(b * Math.PI)), 1.5, 0, 0, 7); x.fill();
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
  const g = geometry(pos, index, uv);
  for (let i = 2 * n; i <= 3 * n; i++) g.attributes.normal.setXYZ(i, 0, 1, 0); // the top is flat
  return g;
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
  const c = texture.image, x = c.getContext('2d'), N = 512;
  x.setTransform(c.width / N, 0, 0, c.height / N, 0, 0);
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
  // The weave of the cloth, and a seam around the edge.
  const img = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0, p = 0; i < c.height; i++) for (let j = 0; j < c.width; j++, p += 4) {
    const v = ((i + j) % 4 < 2 ? 2 : -2) + (Math.random() - 0.5) * 9;
    for (let n = 0; n < 3; n++) img.data[p + n] += v;
  }
  x.putImageData(img, 0, 0);
  texture.needsUpdate = true;
}

// want: see STANDARD. before: the mouse this one replaces, to go on from its place.
export function createMouse(reflections, want = {}, mirrored = false, before = null) {
  if (want.type === 'tablet') return createTablet(reflections, want, mirrored);
  const build = { ...STANDARD, ...want };
  const s = shapeOf(build);
  const size = SIZE * build.size;
  const flip = mirrored ? -1 : 1;
  const group = new THREE.Group();
  const shine = (roughness, more) => new THREE.MeshStandardMaterial({ roughness, envMap: reflections, envMapIntensity: 0.5, side: THREE.DoubleSide, ...more });
  const plastic = shine(s.rough[0], { map: canvasTexture(560, 1008), emissive: '#000000', emissiveMap: canvasTexture(280, 504) });
  const mainLook = shine(s.rough[1]);
  const parts = shine(0.45);
  const rubber = shine(0.75, { flatShading: true });
  const cord = shine(0.7);
  const grip = shine(0.95, { map: pattern(s.gripStyle) });
  const metal = shine(0.28, { color: '#b9bcc2', metalness: 0.85, envMapIntensity: 1.6 });
  const gap = new THREE.MeshStandardMaterial({ color: '#050506', roughness: 1, side: THREE.DoubleSide });
  const lit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const wheelLight = new THREE.MeshBasicMaterial({ color: '#000000' });
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide, map: canvasTexture(1024, 1024) });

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
  const materials = { main: mainLook, side: parts, body: plastic, grip, metal, gap };
  // One piece of the shell, with the gap around it.
  const piece = (p, material = materials[p.look] || parts) => {
    const m = new THREE.Mesh(panel(s, p), material);
    body.add(m);
    if (p.gap !== 0) body.add(new THREE.Mesh(gapAround(s, p), p.trim ? metal : gap));
    return m;
  };
  const buttons = s.mains.map((p) => {
    const m = piece(p);
    // It turns around its back edge when pressed.
    const back = Math.max(...p.at.map(([, z]) => z)) * s.l;
    const hinge = new THREE.Group();
    hinge.position.set(0, 14, back);
    m.position.set(0, -14, -back);
    hinge.add(m);
    body.add(hinge);
    return hinge;
  });
  for (const p of s.extras) piece(p);

  const wheel = new THREE.Group();
  const wheelZ = s.wheel.t * s.l;
  const [wheelX, wheelY] = s.top(s.wheel.x, s.wheel.t);
  const holder = new THREE.Group();
  const wheelR = s.wheel.r;
  if (s.wheel.r) {
    piece({ on: 'top', at: capsule(s.wheel.x, s.wheel.t, 5.2 / s.w, (wheelR + 2.5) / s.l), r: 5, lift: 0.62, gap: 0, flat: true }, gap);
    const tire = new THREE.Mesh(knurled(wheelR, 6.4, 30), s.wheel.metal ? metal : rubber);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(wheelR - 1.6, wheelR - 1.6, 6, 32).rotateZ(Math.PI / 2), gap);
    wheel.add(tire, hub);
    for (const x of [-3.2, 3.2]) wheel.add(new THREE.Mesh(new THREE.TorusGeometry(wheelR - 3.1, 0.65, 8, 48).rotateY(Math.PI / 2).translate(x * 1.03, 0, 0), wheelLight));
    holder.add(wheel);
    holder.position.set(wheelX, wheelY, wheelZ);
    if (s.wheel.tilt) holder.rotation.z = -s.wheel.tilt;
    body.add(holder);
  }

  // The buttons on the side. Windows knows two of them: 5 goes forward and 4 goes back. The others are n0, n1, ...
  const places = s.sidePlaces(Number(build.sides));
  const sides = places.map((p, i) => {
    const look = shine(0.45);
    if (places.length > 6) { look.map = numberOn(i + 1, false); look.emissiveMap = numberOn(i + 1, true); }
    const m = piece({ ...p, box: places.length > 6 }, look);
    const ids = [`n${i}`];
    if (i === 0) ids.push(5);
    if (i === 1 || places.length === 1) ids.push(4);
    const z = p.at.reduce((n, [, v]) => n + v, 0) / p.at.length;
    return { m, ids, x: -s.section(z).L, z: z * s.l };
  });
  if (build.both) for (const p of places) piece({ ...p, on: 'right' });
  for (const p of s.frontPlaces.slice(0, Number(build.front))) piece(p);
  for (const p of s.topPlaces.slice(0, Number(build.top))) piece(p);
  if (build.grip) for (const p of s.grips(places.length)) piece(p, grip);
  if (s.thumbWheel) {
    const { t: at, f } = s.thumbWheel, [x, y] = s.side(-1, f, at);
    const m = new THREE.Mesh(knurled(7.5, 15, 34).rotateY(Math.PI / 2), metal);
    m.position.set(x + 6, y - 3, at * s.l);
    m.rotation.set(-0.12, 0, 0);
    body.add(m);
  }
  let ball = null;
  if (s.ball) {
    const { r, x, y, t: at, ring: knurls } = s.ball;
    ball = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), shine(0.12, { side: THREE.FrontSide, envMapIntensity: 1.1, map: speckles() }));
    ball.position.set(x * s.w, y * s.h, at * s.l);
    const collar = new THREE.Mesh(knurls ? knurledRing(r + 5.5, 4.6, 72) : socket(s, ball.position, r + 0.5), knurls ? rubber : gap);
    if (knurls) { collar.position.set(x * s.w, s.top(x, at)[1] + 1.2, at * s.l); collar.rotation.x = Math.atan2(s.top(0, at - 0.1)[1] - s.top(0, at + 0.1)[1], 0.2 * s.l); }
    body.add(ball, collar);
  }

  // The light around it: strips along the sides, or a thin line at the bottom.
  const lines = s.strips ? s.strips.map((line) => new THREE.CatmullRomCurve3(line.map(([side, f, at]) => { const [x, y, z] = s.side(side, f, at); return new THREE.Vector3(x + side * 0.1, y, z); })))
    : [new THREE.CatmullRomCurve3(s.around().map((p) => new THREE.Vector3(...p)), true)];
  const RING = 96, SIDES = 7; // points along a line, and corners at each of them
  const tubes = lines.map((line) => new THREE.TubeGeometry(line, RING, s.strips ? 1.15 : 0.9, SIDES - 1, !s.strips));
  const ring = new THREE.Mesh(joined(tubes), lit);
  ring.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(ring.geometry.attributes.position.count * 3), 3));
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(s.widest * 2.7, s.l * 2.35).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadow(), transparent: true, depthWrite: false }));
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
    cable = { flat: new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 1, 16).rotateX(Math.PI / 2).translate(0, 0, -0.5), cord), hang: new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bend), 48, 2, 16), cord) };
    group.add(cable.flat, cable.hang);
    const relief = new THREE.Mesh(new THREE.CylinderGeometry(2, 3.4, 15, 24).rotateX(-Math.PI / 2), cord);
    relief.position.set(0, 5, -s.l - 4);
    body.add(relief);
  }
  group.traverse((m) => { m.frustumCulled = false; m.castShadow = m.receiveShadow = !!(m.isMesh && m.material.isMeshStandardMaterial); });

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
  const logoLamp = lamp(0, s.logo * s.l, cover, [1, 2]);
  const lamps = [
    ...edge.map((p, i) => lamp(p.x, p.z, rim, [1, 2, 3, 4, 5, ...thumbIds], i * 3, 3)),
    ...lines.flatMap((line, n) => Array.from({ length: RING + 1 }, (_, i) => {
      const p = line.getPointAt(s.strips ? i / RING : (i % RING) / RING);
      return lamp(p.x, p.z, ring, p.x < 0 ? [mains[0], 4, 5, ...thumbIds] : [mains[1]], (n * (RING + 1) + i) * SIDES, SIDES);
    })),
    ...sides.map((b) => Object.assign(lamp(b.x, b.z, b.m, b.ids), { button: b })),
    wheelLamp, logoLamp,
  ];
  const zones = { ring: true, wheel: true, logo: false, sides: false };
  const from = { x: 0, z: 0 }; // where the middle of the pad is, measured like the keys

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
    palm: (target) => target.set(body.position.x, body.position.y + (s.top(0, s.palm)[1] - 1) * size, body.position.z + s.palm * s.l * size * 0.64),
    // desk: the settings of the keyboard, with those of the mouse in mouseLook.
    paint({ keyColor, sideColor, caseColor, strip, mouseEffect, mouseLook = {} }) {
      const own = mouseLook.match === false;
      const c = own ? mouseLook : { body: keyColor, main: keyColor, side: sideColor, wheel: '#19191b', pad: `#${new THREE.Color(caseColor).multiplyScalar(0.7).getHexString()}`, pad2: caseColor };
      const on = mouseEffect !== 'off';
      paintShell(plastic.map, s, build.holes, c.body);
      mainLook.color.set(c.main);
      parts.color.set(c.side);
      for (const b of sides) b.m.material.color.set(c.side);
      if (ball) ball.material.color.set(own ? mouseLook.ball : s.ball.color);
      rubber.color.set(c.wheel);
      cord.color.set(c.wheel);
      grip.color.set(own ? c.body : c.side).multiplyScalar(0.8);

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
        for (const m of [cable.flat, cable.hang]) m.position.set(body.position.x, body.position.y + 5 * size, 0);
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
      wheel.position.y = (held.has(3) ? -1.6 : 0) - wheelR * 0.42;
      for (const b of sides) b.m.position.x = b.ids.some((id) => held.has(id)) ? 1 : 0;
      for (const b of [0, 1]) {
        depth[b] += ((held.has(mains[b]) ? 1 : 0) - depth[b]) * (1 - Math.exp(-dt * 45));
        if (buttons[b]) buttons[b].rotation.x = -0.026 * depth[b];
      }
    },
    dispose() {
      const materials = new Set([plastic, mainLook, parts, rubber, cord, grip, metal, gap, lit, wheelLight, cloth]);
      group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); materials.add(m.material); } });
      rim.geometry.dispose();
      for (const m of materials) { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }
    },
  };
}

// A flat drawing of a mouse from above, for the buttons that pick one. Without a look it is just the outline.
export function drawMouse(type, look = null) {
  if (type === 'tablet') return drawTablet(look);
  const s = shapeOf({ ...STANDARD, type });
  const parts = mouseParts(type);
  const n = (v) => Math.round(v * 10) / 10;
  const line = look ? 'rgb(0 0 0 / 60%)' : 'currentColor';
  const path = (points, fill, width) => `<path d="M${points.map(([x, z]) => `${n(x)} ${n(z)}`).join('L')}Z" fill="${fill}" stroke="${line}" stroke-width="${width}"/>`;
  const flat = (p) => edgeOf(s, p, 40).points.map(([a, z]) => { const [x, , at] = placeOn(s, p, a, z); return [x, at]; });
  const out = [path(s.outline(1), look ? look.body : 'none', 3)];
  const add = (list, color, solid) => { for (const p of list) out.push(path(flat(p), look ? color : solid ? 'currentColor' : 'none', look ? 1.2 : 2)); };
  add(s.extras.filter((p) => p.on === 'top' && !p.quiet), look && look.side, false);
  add(s.mains, look && look.main, false);
  const sides = s.sidePlaces(Number(parts.sides));
  add(sides, look && look.side, true);
  add(s.frontPlaces.slice(0, Number(parts.front)), look && look.side, true);
  add(s.topPlaces.slice(0, Number(parts.top)), look && look.side, true);
  if (s.wheel.r) { const [x] = s.top(s.wheel.x, s.wheel.t); out.push(`<rect x="${n(x - 4)}" y="${n(s.wheel.t * s.l - s.wheel.r)}" width="8" height="${n(s.wheel.r * 2)}" rx="3.5" fill="${look ? look.wheel : 'currentColor'}"/>`); }
  if (parts.holes) for (const [x, z] of holes(s)) if (Math.round(z) % 2 || look) out.push(`<circle cx="${n(x)}" cy="${n(z)}" r="2.4" fill="${line}"/>`);
  if (s.ball) out.push(`<circle cx="${n(s.ball.x * s.w)}" cy="${n(s.ball.t * s.l)}" r="${s.ball.r}" fill="${look ? look.ball : 'currentColor'}"/>`);
  return `<svg viewBox="-62 -72 124 144" aria-hidden="true">${out.join('')}</svg>`;
}
