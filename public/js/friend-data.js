// Checks everything that comes from a friend's PC. Only known settings with normal values get through.
import { EFFECT_USES } from './keyboard.js';
import { MOUSE_TYPES } from './mouse.js';

const number = (min, max, usual) => (v) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : usual);
const yes = (v) => v === true;
const color = (usual) => (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : usual);
const one = (...list) => (v) => (list.includes(v) ? v : list[0]);
const all = (shape) => (v) => Object.fromEntries(Object.entries(shape).map(([k, check]) => [k, check(v && typeof v === 'object' ? v[k] : undefined)]));
const itemId = (v) => (Number.isInteger(v) && v >= 0 && v < 1e12 ? v : null);
const text = (most) => (v) => (typeof v === 'string' ? v.slice(0, most) : '');

const effect = one('still', 'off', ...Object.keys(EFFECT_USES));
const COUNTS = ['0', '1', '2', '3', '4', '6', '9', '12'];
const keyboard = all({
  on: yes, size: number(0.6, 1.4, 1), side: number(-3, 3, 0), height: number(-1.5, 1.5, 0), turned: yes,
  form: one('full', 'tkl', '75', '60', '9', '7', '4', '2'), counter: yes, hype: yes, hidden: yes, pad: (v) => (Array.isArray(v) ? v : []).slice(0, 9).map((code) => (typeof code === 'string' && /^[0-9a-f]{1,4}$/.test(code) ? code : '')), language: one('us', 'uk', 'jp', 'de', 'fr', 'es'),
  effect, mouseEffect: effect, color: color('#ffffff'), color2: color('#101828'), speed: number(0.25, 3, 1), bright: number(0.1, 1.5, 1), glow: yes, strip: yes,
  mouse: yes, mouseNumbers: yes, mouseArea: one('all', 'one'), mouseLeft: yes, mouseArm: one('type', 'camera', 'mouse'),
  mouseBuild: all({ type: one('gaming', ...MOUSE_TYPES.map((t) => t.id)), size: number(0.6, 1.5, 1), long: number(0.7, 1.3, 1), wide: number(0.7, 1.3, 1), tall: number(0.6, 1.4, 1),
    sides: one(...COUNTS), both: yes, top: one('0', '1', '2'), front: one('0', '1', '2'), holes: yes, grip: yes, cable: yes, pad: one('rect', 'wide', 'round', 'none'), padSize: number(0.7, 1.5, 1) }),
  mouseLook: all({ match: yes, body: color('#1d1e20'), main: color('#1d1e20'), side: color('#2c2e31'), wheel: color('#19191b'), ball: color('#b3262b'),
    design: one('plain', 'grid', 'dots', 'waves', 'stripes', 'split', 'fade'), pad: color('#1c1d1f'), pad2: color('#3a3d42'), ring: yes, wheelLight: yes, logo: yes, sideLight: yes, padLight: yes }),
  mouseLight: (v) => (v ? all({ color: color('#ffffff'), color2: color('#101828'), speed: number(0.25, 3, 1), bright: number(0.1, 1.5, 1) })(v) : null),
  caseColor: color('#28292c'), keyColor: color('#1d1e20'), sideColor: color('#1d1e20'), enterColor: color('#1d1e20'),
});

const turn = number(-7, 7, 0), part = number(-20, 20, 0);
const three = (v) => [0, 1, 2].map((i) => part(Array.isArray(v) ? v[i] : 0));
const pair = (check) => (v) => (Array.isArray(v) && v.length === 2 ? v.map(check) : null);
const poseShape = all({
  body: all({ x: part, y: part, roll: turn, pitch: turn, yaw: turn }),
  head: all({ yaw: turn, pitch: turn, roll: turn }),
  arms: pair(all({ on: yes, seen: (v) => v !== false, rel: three, d: three, s: three })),
  legs: pair(all({ on: yes, up: number(0, 1, 0), d: three })),
  turn: number(-100, 100, 0),
});

const color6 = (v) => [0, 1, 2, 3, 4, 5].map((i) => color('#f4d03f')(v?.[i]));
const outfit = all({ body_type: one('male', 'female'), body_colors: color6, shirt_id: itemId, pant_id: itemId, face_id: itemId, accessory_ids: (v) => (Array.isArray(v) ? v : []).slice(0, 40).filter((x) => itemId(x) != null) });

const CHECKS = {
  config: all({
    userId: itemId, outfit: (v) => (v && typeof v === 'object' ? outfit(v) : null), name: text(40), smoothing: number(0, 1, 0.24), home: all({ framing: one('full', 'upper'), zoom: number(0.5, 2.5, 1) }), talkFace: itemId, glitchWild: number(0.3, 1.5, 1), keyboard, chair: all({ type: one('gaming', 'stool', 'none'), color: color('#7c4dd6') }),
    expressions: (v) => (Array.isArray(v) ? v : []).slice(0, 40).map(all({ id: text(60), face: itemId, talk: itemId })).filter((x) => x.id && x.face != null),
  }),
  pose: all({ n: number(0, 1e12, 0), pose: (v) => (v ? poseShape(v) : null) }),
  talk: all({ on: yes }),
  sit: all({ on: yes }),
  expression: all({ id: (v) => (typeof v === 'string' ? v.slice(0, 60) : null) }),
  glitch: all({ seed: (v) => (Number.isFinite(v) ? Math.floor(Math.abs(v)) % 1e15 : null), ms: number(0, 3.6e6, 0) }),
  key: all({ code: (v) => (typeof v === 'string' && /^[0-9a-f]{1,4}$/.test(v) ? v : '39'), down: yes }),
  mouse: all({ all: (v) => [0, 1].map((i) => number(0, 1, 0.5)(v?.[i])), one: (v) => [0, 1].map((i) => number(0, 1, 0.5)(v?.[i])), move: (v) => [0, 1].map((i) => number(-5000, 5000, 0)(v?.[i])) }),
  click: all({ button: number(0, 9, 0), down: yes }),
  wheel: all({ by: number(-20, 20, 0) }),
  bye: all({}),
};

// The message as an object with a known type, or null.
export function readMessage(raw) {
  if (typeof raw !== 'string' || raw.length > 20000) return null;
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== 'object' || !Object.hasOwn(CHECKS, m.type)) return null;
  return { ...CHECKS[m.type](m), type: m.type };
}