// The avatar's keyboard: a Windows keyboard in several sizes and languages, with a light under every key.
// Measured from photos of a Logitech G213 (452 x 218 mm). Everything here is in millimetres:
// x to the right, z toward the person typing, y up from the plate the keys stand on.
import * as THREE from '../vendor/three/three.module.js';

const WIDTH = 452;
const DEPTH = 218;
const PLATE = 157; // where the palm rest starts
const U = 19.05; // from one key to the next
const TRAVEL = 4.5; // a little deeper than real, so it shows on stream
const LEFT = 12.6; // where the letters, the arrows and the number pad start
const NAV = 304.7;
const PAD = 368;

// Rows from back to front: middle of the row, height of its keys, and how much their tops slope.
const ROWS = [
  { z: 36, h: 11, slope: 0.12 },
  { z: 60, h: 11, slope: 0.12 },
  { z: 79.05, h: 9.8, slope: 0.07 },
  { z: 98.1, h: 9, slope: 0.02 },
  { z: 117.15, h: 9, slope: -0.05 },
  { z: 136.2, h: 9.2, slope: -0.07 },
];

// Per row: [scan code, legend, width]. A number alone is a gap. Codes are what Windows reports for the key's place,
// so they don't depend on the language that is set.
const row = (codes, letters) => codes.split(' ').map((code, i) => [code, letters[i]]);
const F_KEYS = row('3b 3c 3d 3e 3f 40 41 42 43 44 57 58', ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12']);
const DIGITS = row('29 2 3 4 5 6 7 8 9 a b c d', ['~|`', '!|1', '@|2', '#|3', '$|4', '%|5', '^|6', '&|7', '*|8', '(|9', ')|0', '_|-', '+|=']);
const TOP = row('10 11 12 13 14 15 16 17 18 19 1a 1b', [...'QWERTYUIOP', '{|[', '}|]']);
const HOME = row('1e 1f 20 21 22 23 24 25 26 27 28', [...'ASDFGHJKL', ':|;', '"|\'']);
const LOW = row('2c 2d 2e 2f 30 31 32 33 34 35', [...'ZXCVBNM', '<|,', '>|.', '?|/']);
const CORNER_ENTER = ['1c', 'ENTER', 1.5, 2]; // two rows tall, and wider at the top

// The three shapes the letter block comes in around the world.
const BLOCKS = {
  ansi: [
    [...DIGITS, ['e', '<left>', 2]],
    [['f', 'TAB', 1.5], ...TOP, ['2b', '||\\', 1.5]],
    [['3a', 'CAPS|LOCK', 1.75], ...HOME, ['1c', 'ENTER', 2.25]],
    [['2a', 'SHIFT', 2.25], ...LOW, ['36', 'SHIFT', 2.75]],
    [['1d', 'CTRL', 1.25], ['e05b', '<windows>', 1.25], ['38', 'ALT', 1.25], ['39', '<space>', 6.25], ['e038', 'ALT', 1.25], ['e05c', '<windows>', 1.25], ['e05d', '<menu>', 1.25], ['e01d', 'CTRL', 1.25]],
  ],
  iso: [
    [...DIGITS, ['e', '<left>', 2]],
    [['f', 'TAB', 1.5], ...TOP, CORNER_ENTER],
    [['3a', 'CAPS|LOCK', 1.75], ...HOME, ['2b', '~|#']],
    [['2a', 'SHIFT', 1.25], ['56', '>|<'], ...LOW, ['36', 'SHIFT', 2.75]],
    [['1d', 'CTRL', 1.25], ['e05b', '<windows>', 1.25], ['38', 'ALT', 1.25], ['39', '<space>', 6.25], ['e038', 'ALT GR', 1.25], ['e05c', '<windows>', 1.25], ['e05d', '<menu>', 1.25], ['e01d', 'CTRL', 1.25]],
  ],
  jis: [
    [...DIGITS, ['7d', '||¥'], ['e', '<left>']],
    [['f', 'TAB', 1.5], ...TOP, CORNER_ENTER],
    [['3a', 'CAPS|LOCK', 1.75], ...HOME, ['2b', '}|]']],
    [['2a', 'SHIFT', 2.25], ...LOW, ['73', '_|\\'], ['36', 'SHIFT', 1.75]],
    [['1d', 'CTRL', 1.25], ['e05b', '<windows>'], ['38', 'ALT', 1.25], ['7b', '無変換', 1.25], ['39', '<space>', 3.5], ['79', '変換', 1.25], ['70', 'かな', 1.25], ['e038', 'ALT'], ['e05c', '<windows>'], ['e05d', '<menu>'], ['e01d', 'CTRL', 1.25]],
  ],
};
// What is printed differently from the US keyboard.
const LANGUAGES = {
  us: { block: 'ansi' },
  uk: { block: 'iso', 29: '¬|`', 3: '"|2', 4: '£|3', 28: '@|\'', 56: '||\\' },
  de: {
    block: 'iso', 29: '°|^', 3: '"|2', 4: '§|3', 7: '&|6', 8: '/|7', 9: '(|8', a: ')|9', b: '=|0', c: '?|ß', d: '`|´', 15: 'Z', '2c': 'Y',
    '1a': 'Ü', '1b': '*|+', 27: 'Ö', 28: 'Ä', '2b': '\'|#', 33: ';|,', 34: ':|.', 35: '_|-', '1d': 'STRG', e01d: 'STRG', e037: 'DRUCK', 46: 'ROLLEN', e11d: 'PAUSE',
    e052: 'EINFG', e047: 'POS1', e049: 'BILD|<up>', e053: 'ENTF', e04f: 'ENDE', e051: 'BILD|<down>',
  },
  fr: {
    block: 'iso', 29: '²', 2: '1|&', 3: '2|é', 4: '3|"', 5: '4|\'', 6: '5|(', 7: '6|-', 8: '7|è', 9: '8|_', a: '9|ç', b: '0|à', c: '°|)', d: '+|=',
    10: 'A', 11: 'Z', '1a': '¨|^', '1b': '£|$', '1e': 'Q', 27: 'M', 28: '%|ù', '2b': 'µ|*', '2c': 'W', 32: '?|,', 33: '.|;', 34: '/|:', 35: '§|!',
  },
  es: {
    block: 'iso', 29: 'ª|º', 3: '"|2', 4: '·|3', 7: '&|6', 8: '/|7', 9: '(|8', a: ')|9', b: '=|0', c: '?|\'', d: '¿|¡', '1a': '^|`', '1b': '*|+', 27: 'Ñ', 28: '¨|´', '2b': 'Ç',
    33: ';|,', 34: ':|.', 35: '_|-',
  },
  jp: { block: 'jis', 29: '半角|全角', 3: '"|2', 7: '&|6', 8: '\'|7', 9: '(|8', a: ')|9', b: '0', c: '=|-', d: '~|^', '1a': '`|@', '1b': '{|[', 27: '+|;', 28: '*|:' },
};
const ARROWS = [
  [['e037', 'PRINT|SCREEN'], ['46', 'SCROLL|LOCK'], ['e11d', 'PAUSE|BREAK']],
  [['e052', 'INSERT'], ['e047', 'HOME'], ['e049', 'PAGE|UP']],
  [['e053', 'DELETE'], ['e04f', 'END'], ['e051', 'PAGE|DOWN']],
  [],
  [1, ['e048', '<up>']],
  [['e04b', '<left>'], ['e050', '<down>'], ['e04d', '<right>']],
];
// Here a fourth value makes the key two rows tall.
const NUMBERS = [
  [],
  [['45', 'NUM|LOCK'], ['e035', '/'], ['37', '*'], ['4a', '-']],
  [['47', '7|HOME'], ['48', '8|<up>'], ['49', '9|PG UP'], ['4e', '+', 1, 2]],
  [['4b', '4|<left>'], ['4c', '5'], ['4d', '6|<right>']],
  [['4f', '1|END'], ['50', '2|<down>'], ['51', '3|PG DN'], ['e01c', 'ENTER', 1, 2]],
  [['52', '0|INS', 2], ['53', '.|DEL']],
];
// Keys the shown keyboard may not have, and the closest one to press instead. The number pad falls back on the
// digits, and the F keys too: that is where small keyboards keep them.
const SAME_AS = {
  54: 'e037', e046: 'e11d', 56: '2a', 73: '35', '7d': '2b', 70: 'e038', 79: '39', '7b': '39', 29: '1', e052: 'e053', e05c: 'e038',
  '3b': '2', '3c': '3', '3d': '4', '3e': '5', '3f': '6', 40: '7', 41: '8', 42: '9', 43: 'a', 44: 'b', 57: 'c', 58: 'd',
  // Small keyboards have the arrows on the keys at the bottom right.
  e048: '36', e04b: 'e05c', e050: 'e05d', e04d: 'e01d', 46: 'e11d', e037: 'd', e11d: 'c', e053: 'e', e047: '1a', e049: '1b', e04f: '27', e051: '28', 45: 'e',
  // F13 to F24, and the media keys that aren't a button here.
  64: '3b', 65: '3c', 66: '3d', 67: '3e', 68: '3f', 69: '40', '6a': '41', '6b': '42', '6c': '43', '6d': '44', '6e': '57', 76: '58',
  e022: '3f', e024: '40', e010: '41', e019: '42', e020: '43', e02e: '44', e030: '57', e05e: 'e11d', e05f: 'e11d',
  '4f': '2', 50: '3', 51: '4', '4b': '5', '4c': '6', '4d': '7', 47: '8', 48: '9', 49: 'a', 52: 'b', 53: '34', '4a': 'c', e035: '35', e01c: '1c',
};
// Typed with the left hand. Space takes either, everything else the right.
const LEFT_HAND = new Set('1 3b 3c 3d 3e 3f 29 2 3 4 5 6 f 10 11 12 13 14 3a 1e 1f 20 21 22 2a 56 2c 2d 2e 2f 30 1d e05b 38 7b'.split(' '));

// Keys that can have their own color, as on custom keyboards: the ones around the letters, and Esc and Enter.
const SIDE_KEYS = new Set('e f 3a 2a 36 1d e05b 38 e038 e05c e05d e01d 7b 79 70 3f 40 41 42 e037 46 e11d e052 e047 e049 e053 e04f e051 e048 e04b e050 e04d 45 e035 37 4a 4e'.split(' '));
const ENTER_KEYS = new Set(['1', '1c', 'e01c']);

// The round buttons above the number pad: middle, half width and picture.
const BUTTONS = [
  { x: 312.5, z: 15.5, icon: 'game' }, { x: 351.5, z: 15.5, icon: 'light' }, { x: 396.5, z: 15.5, icon: 'mute', code: 'e020' },
  { x: 424.5, z: 15.5, half: 15, deep: 5.6, icon: 'volume', code: 'e02e' },
  { x: 376, z: 36.5, icon: 'play', code: 'e022' }, { x: 395.5, z: 36.5, icon: 'stop', code: 'e024' }, { x: 415, z: 36.5, icon: 'back', code: 'e010' }, { x: 434.5, z: 36.5, icon: 'next', code: 'e019' },
];
const LAMPS = [230.5, 249.5, 269, 287.5];

// The sizes: how wide the case is, where it starts at the back, and what is on it.
const FORMS = {
  full: { width: WIDTH, back: 0, palm: true, buttons: BUTTONS, lamps: LAMPS },
  tkl: { width: 370, back: 0, palm: true, buttons: BUTTONS.slice(0, 2), lamps: LAMPS },
  75: { width: 330, back: 17, palm: false, buttons: [], lamps: [] },
  60: { width: 311, back: 41, palm: false, buttons: [], lamps: [] },
  9: { width: 3 * U + 23, back: 77, palm: false, buttons: [], lamps: [] },
  2: { width: 3 * U + 13, back: PLATE - 1.5 * U - 13, palm: false, buttons: [], lamps: [], corner: 6, high: 17 },
  // The two for rhythm games, measured from photos. Their caps are blank and stand high on see-through switches.
  7: { width: 6 * U + 4.6, back: 94.5, palm: false, buttons: [], lamps: [], corner: 3, high: 16.5, knobs: [{ x: 0.742 * (6 * U + 4.6), y: -9, z: PLATE, r: 1.5, long: 4 }] },
  4: { width: 4.75 * U + 15, back: 134, palm: false, buttons: [], lamps: [], corner: 5, high: 17, cable: 3 + 2.375 * U,
    knobs: [{ x: 4.75 * U + 8.5, y: 0, z: 145.5, r: 2.6, long: 5, up: true }, { x: 5.5, y: -8, z: PLATE, r: 2.2, long: 1 }, { x: 4.75 * U + 9, y: -8, z: PLATE, r: 2.2, long: 1 }] },
};

// The small ones only have a few keys, and you choose which ones. usual: those they start with. rest: where the hands wait.
// lift: how high the caps float above the case. taper: how much narrower they get toward the top.
const HIGH = { h: 15, slope: 0.03, lift: 5.5, taper: 0.6 };
export const PADS = {
  9: { usual: ['10', '11', '12', '1e', '1f', '20', '2c', '2d', '2e'], rest: [3, 5], place: (i) => ({ row: ROWS[3 + Math.floor(i / 3)], x: 11.5 + ((i % 3) + 0.5) * U, hand: ['left', 'any', 'right'][i % 3] }) },
  7: {
    usual: ['1f', '20', '21', '24', '25', '26', '39'], rest: [1, 4], blank: true,
    place: (i) => (i < 6 ? { row: { ...HIGH, z: 107.1 }, x: 2.3 + (i + 0.5) * U, hand: i < 3 ? 'left' : 'right' } : { row: { ...HIGH, z: 147.1 }, x: 2.3 + 3 * U, wide: 6, hand: 'any' }),
  },
  2: { usual: ['2c', '2d'], rest: [0, 1], place: (i) => ({ row: { ...HIGH, z: PLATE - 6.5 - 0.75 * U, slope: 0, taper: 0.9 }, x: 6.5 + (0.75 + i * 1.5) * U, wide: 1.5, tall: 1.5, big: 2.3, hand: 'any' }) },
  4: { usual: ['20', '21', '24', '25'], rest: [0, 3], blank: true, place: (i) => ({ row: { ...HIGH, z: 145.5, h: 15.5, taper: 1 }, x: 3 + [0.5, 1.5, 3.25, 4.25][i] * U, hand: i < 2 ? 'left' : 'right' }) },
};
const MORE_KEYS = { 76: 'F24', e010: 'PREV', e019: 'NEXT', e020: 'MUTE', e022: 'PLAY', e024: 'STOP', e02e: 'VOL|-', e030: 'VOL|+' };
for (let i = 0; i < 11; i++) MORE_KEYS[(0x64 + i).toString(16)] = `F${13 + i}`;
function legendOf(code, language) {
  const print = LANGUAGES[language] || LANGUAGES.us;
  const cell = [['1', 'ESC'], ...F_KEYS, ...[BLOCKS[print.block], BLOCKS.jis, BLOCKS.iso, ARROWS, NUMBERS].flat(2)].find((k) => k[0] === code);
  return print[code] || cell?.[1] || MORE_KEYS[code] || '';
}
const SIGNS = { '<left>': '←', '<right>': '→', '<up>': '↑', '<down>': '↓', '<windows>': 'Win', '<menu>': 'Menu', '<space>': 'Space' };
// The name of a key, for a button.
export function keyName(code, language) {
  const legend = legendOf(code, language);
  if (SIGNS[legend]) return SIGNS[legend];
  const parts = legend.startsWith('||') ? [legend.slice(2)] : legend.length > 2 ? legend.split('|') : [legend];
  if (parts.length > 1 && parts[0].length > 1) return parts.join(' ');
  const pad = /^(4[5-9a-f]|5[0-3]|37|e035|e01c)$/.test(code) && code !== '45' && code !== '46';
  return pad ? `Num ${parts[0]}` : parts.at(-1) || 'Key';
}

function layout(form, language, chosen = []) {
  const print = LANGUAGES[language] || LANGUAGES.us;
  const pad = PADS[form];
  if (pad) {
    return pad.usual.map((usual, i) => {
      const code = chosen[i] || usual, at = pad.place(i);
      return { code, legend: pad.blank ? '' : legendOf(code, language), blank: pad.blank, wide: 1, tall: 1, z: at.row.z, ...at };
    });
  }
  const keys = [];
  const add = (rows, left) => rows.forEach((cells, r) => {
    let u = 0;
    for (const k of cells) {
      if (typeof k === 'number') { u += k; continue; }
      const [code, legend, wide = 1, tall = 1] = k;
      keys.push({
        code, legend: print[code] || legend, wide, tall, row: ROWS[r], x: left + (u + wide / 2) * U, z: ROWS[r].z + ((tall - 1) * U) / 2,
        hand: code === '39' ? 'any' : LEFT_HAND.has(code) ? 'left' : 'right',
      });
      u += wide;
    }
  });
  const block = BLOCKS[print.block].map((r) => r.map((k) => [...k]));
  const [digits, top, home, low, bottom] = block;
  const esc = ['1', 'ESC'];
  if (form === '60') {
    digits[0] = esc;
    add([[], ...block], LEFT);
  } else if (form === '75') {
    // The keys that are left of the arrow block stand in one column on the right, close to the letters.
    const shift = low[low.length - 1];
    shift[2] -= 1;
    if (shift[2] < 1) { low[0][2] -= 1 - shift[2]; shift[2] = 1; }
    // Right of the space bar there is only room for the most important keys. They share it evenly.
    const space = bottom.findIndex((k) => k[0] === '39') + 1;
    const right = bottom.splice(space).filter((k) => k[0] !== 'e05c' && k[0] !== 'e05d');
    const room = 13 - bottom.reduce((sum, k) => sum + (k[2] || 1), 0);
    bottom.push(...right.map(([code, legend]) => [code, legend, room / right.length]));
    const corner = print.block === 'ansi' ? 0 : 1.25;
    add([
      [esc, ...F_KEYS, ['e037', 'PRINT|SCREEN'], ['e11d', 'PAUSE|BREAK'], ['e053', 'DELETE']],
      [...digits, ['e047', 'HOME']], [...top, ['e049', 'PAGE|UP']], [...home, ...(corner ? [corner] : []), ['e051', 'PAGE|DOWN']],
      [...low, ['e048', '<up>'], ['e04f', 'END']], [...bottom, ['e04b', '<left>'], ['e050', '<down>'], ['e04d', '<right>']],
    ], LEFT);
  } else {
    add([[esc, 1, ...F_KEYS.slice(0, 4), 0.5, ...F_KEYS.slice(4, 8), 0.5, ...F_KEYS.slice(8)], ...block], LEFT);
    add(ARROWS, NAV);
    if (form !== 'tkl') add(NUMBERS, PAD);
  }
  return keys;
}

// ---- Shapes ----
// Everything is a rounded rectangle that changes from ring to ring, from the bottom up and then in to the middle.
// The tall Enter key also has a notch: the front left part, up to notch[0] and from notch[1] on, is missing.
const CORNER = 5; // points per corner
const SIDE = 3; // and between two corners, so that hollow surfaces bend smoothly
const lerp = (a, b, f) => a + (b - a) * f;
export class Shape {
  constructor() { this.pos = []; this.uv = []; this.color = []; this.light = []; this.bleed = []; this.index = []; this.facing = new Map(); }

  // rect: [x0, z0, x1, z1]; r: corner radius, or one each for [back left, back right, front right, front left].
  // light: which light shines through it.
  // rings: { rect, r, notch, y: number or (x, z) => number, shade, bleed, sharp, smooth }. sharp starts a crease.
  // smooth: it is part of a surface that y describes, so which way it faces comes from y too.
  add(rings, light = 0) {
    const start = this.pos.length / 3;
    const n = (CORNER + SIDE) * (rings[0].notch ? 6 : 4);
    let last = -1;
    const ring = ({ rect: [x0, z0, x1, z1], r, notch, y, shade = 1, bleed = 0, smooth }) => {
      const at = this.pos.length / 3;
      const radii = Array.isArray(r) ? r : [r, r, r, r];
      const corners = [[x0, z0, 1, 1, Math.PI], [x1, z0, -1, 1, 1.5 * Math.PI], [x1, z1, -1, -1, 0], [x0, z1, 1, -1, 0.5 * Math.PI]];
      // [corner x, z, which way its middle is, angle it starts at, which way it turns]
      if (notch) {
        const [nx, nz] = notch;
        corners.splice(3, 1, [nx, z1, 1, -1, 0.5 * Math.PI], [nx, nz, -1, 1, 0, -1], [x0, nz, 1, -1, 0.5 * Math.PI]);
        radii.splice(3, 1, radii[3], radii[3], radii[3]);
      }
      const bends = corners.map(([cx, cz, sx, sz, from, turn = 1], c) => Array.from({ length: CORNER }, (_, i) => {
        const a = from + turn * (i / (CORNER - 1)) * (Math.PI / 2);
        return [cx + sx * radii[c] + Math.cos(a) * radii[c], cz + sz * radii[c] + Math.sin(a) * radii[c]];
      }));
      const put = ([x, z]) => {
        if (smooth) {
          const e = 0.05, slope = (dx, dz) => (typeof y === 'function' ? (y(x + dx, z + dz) - y(x - dx, z - dz)) / (2 * e) : 0);
          this.facing.set(this.pos.length / 3, new THREE.Vector3(-slope(e, 0), 1, -slope(0, e)).normalize());
        }
        this.pos.push(x, typeof y === 'function' ? y(x, z) : y, z);
        this.uv.push(x / WIDTH, 1 - z / DEPTH);
        this.color.push(shade, shade, shade);
        this.light.push(light);
        this.bleed.push(bleed);
      };
      bends.forEach((bend, c) => {
        bend.forEach(put);
        const a = bend[CORNER - 1], b = bends[(c + 1) % bends.length][0];
        for (let i = 1; i <= SIDE; i++) { const f = i / (SIDE + 1); put([lerp(a[0], b[0], f), lerp(a[1], b[1], f)]); }
      });
      return at;
    };
    for (const one of rings) {
      const at = ring(one);
      if (last >= 0) {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          this.index.push(last + i, at + i, at + j, last + i, at + j, last + j);
        }
      }
      last = one.sharp ? ring(one) : at;
    }
    return { start, count: this.pos.length / 3 - start };
  }

  // The rest of a surface: rings that shrink to the middle of the rectangle.
  static fill(rect, r, y, shade, steps, notch) {
    const [x0, z0, x1, z1] = rect;
    const mx = ((notch ? notch[0] : x0) + x1) / 2;
    const mz = (z0 + (notch ? notch[1] : z1)) / 2;
    return steps.map((f) => ({
      rect: [mx + (x0 - mx) * f, mz + (z0 - mz) * f, mx + (x1 - mx) * f, mz + (z1 - mz) * f],
      smooth: true,
      r: (Array.isArray(r) ? r : [r, r, r, r]).map((v) => v * f), y, shade,
      notch: notch && [mx + (notch[0] - mx) * f, mz + (notch[1] - mz) * f],
    }));
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('light', new THREE.Float32BufferAttribute(this.light, 1));
    g.setAttribute('bleed', new THREE.Float32BufferAttribute(this.bleed, 1));
    g.setIndex(this.index);
    g.computeVertexNormals();
    for (const [i, n] of this.facing) g.attributes.normal.setXYZ(i, n.x, n.y, n.z);
    return g;
  }
}

export const inset = ([x0, z0, x1, z1], side, back = side, front = side) => [x0 + side, z0 + back, x1 - side, z1 - front];

function addKey(shape, key, light) {
  const { row, x, z, wide, tall } = key;
  const hx = (wide * U - 0.9) / 2;
  const hz = (tall * U - 0.9) / 2;
  const foot = [x - hx, z - hz, x + hx, z + hz];
  const { lift = 0, taper = 1 } = row; // how high its lower edge is
  const inner = (side, back, front) => inset(foot, side * taper, back * taper, front * taper);
  const rim = inner(2.5, 1.5, 3.2);
  const top = inner(3.3, 2.2, 4);
  const round = lift ? 2.4 : 1.7;
  const mx = (top[0] + top[2]) / 2;
  const mz = (top[1] + top[3]) / 2;
  const bar = key.blank ? wide > 4 : key.code === '39';
  // The tall Enter: a quarter key narrower in its lower row.
  const cut = tall > 1 && wide > 1 && !key.big ? (side, front) => [x - hx + 0.25 * U + side, z - front] : () => undefined;
  // The tops are hollow from side to side, like the bottom of a finger. The space bar bulges instead.
  const y = (px, pz) => {
    const a = Math.min(1, Math.abs(px - mx) / ((top[2] - top[0]) / 2));
    const b = Math.min(1, Math.abs(pz - mz) / ((top[3] - top[1]) / 2));
    const curve = bar ? 0.9 * (1 - b * b) : -1.15 * (1 - a ** (wide > 1.3 ? 4 : 2)) * (1 - 0.35 * b * b);
    return row.h - (pz - mz) * row.slope + curve;
  };
  key.at = { x: mx, z: cut(0, 0) ? mz - U / 2 : mz };
  key.top = y(key.at.x, key.at.z);
  key.part = shape.add([
    { rect: foot, r: round - 0.5, notch: cut(0, 0), y: 1.2 + lift, shade: lift ? 0.6 : 0.3, bleed: lift ? 0.5 : 1 },
    { rect: inner(1.7, 1, 2.1), r: round - 0.2, y: (px, pz) => lift + (row.h - lift) * 0.62 - (pz - mz) * row.slope * 0.6, notch: cut(1.7, 2.1), shade: lift ? 0.85 : 0.6, bleed: lift ? 0 : 0.25 },
    { rect: rim, r: round - 0.1, y: (px, pz) => row.h - 0.9 - (pz - mz) * row.slope, notch: cut(2.5, 3.2), shade: 0.8 },
    { rect: inner(2.8, 1.8, 3.5), r: round, y: (px, pz) => row.h - 0.25 - (pz - mz) * row.slope, notch: cut(2.8, 3.5), shade: 1.3 },
    { rect: top, r: round, y, notch: cut(3.3, 4), shade: 1.12, smooth: true },
    ...Shape.fill(top, round, y, 1, [0.85, 0.6, 0.3, 0], cut(3.3, 4)),
  ], light);
  // The little bars on F and J that fingers find their place with.
  if (!key.blank && (key.code === '21' || key.code === '24')) {
    const bar = [mx - 2.2, top[3] - 2.3, mx + 2.2, top[3] - 1.2];
    const h = (px, pz) => y(mx, pz) + 0.45;
    key.part.count += shape.add([{ rect: bar, r: 0.4, y: (px, pz) => h(px, pz) - 0.7, shade: 0.9 }, { rect: inset(bar, 0.25), r: 0.25, y: h, shade: 1.5, smooth: true }, ...Shape.fill(inset(bar, 0.25), 0.25, h, 1.5, [0])], light).count;
  }
}

// A switch with a see-through housing, for caps that stand high.
function addSwitch(shape, { x, z }, light) {
  const foot = [x - 7.8, z - 7.8, x + 7.8, z + 7.8], body = inset(foot, 1), top = inset(foot, 2.6);
  shape.add([
    { rect: foot, r: 0.8, y: 0, shade: 0.7, bleed: 0.8 }, { rect: foot, r: 0.8, y: 1.3, shade: 1, bleed: 1, sharp: true },
    { rect: body, r: 0.8, y: 1.3, shade: 0.7, bleed: 0.75, sharp: true }, { rect: body, r: 0.8, y: 3.4, shade: 1, bleed: 1 },
    { rect: top, r: 0.8, y: 7.5, shade: 0.8, bleed: 0.9 }, { rect: inset(top, 5), r: 0.1, y: 7.5, shade: 0.8, bleed: 0.9 },
  ], light);
}

function addButton(shape, { x, z, half = 7.2, deep = 7.2 }, light) {
  const foot = [x - half, z - deep, x + half, z + deep];
  const top = inset(foot, 1.2);
  return shape.add([
    { rect: foot, r: deep, y: -0.5, shade: 0.35 },
    { rect: inset(foot, 0.3), r: deep - 0.3, y: 2, shade: 0.9 },
    { rect: top, r: deep - 1.2, y: 2.7, shade: 1.3 },
    ...Shape.fill(top, deep - 1.2, 2.4, 1, [0.7, 0]),
  ], light);
}

function caseShape({ width, back: first, palm: rest, corner = 7 }) {
  const shape = new Shape();
  const steps = [0.9, 0.75, 0.5, 0.25, 0];
  const plate = [0, first, width, PLATE];
  const back = rest ? [9, 9, 0.8, 0.8] : [corner, corner, corner, corner];
  const edge = rest ? 0 : 3; // without a palm rest the front is a normal edge
  shape.add([
    { rect: inset(plate, 3, 3, edge), r: back, y: -17, shade: 0.5 },
    { rect: plate, r: back, y: -12, shade: 0.7 },
    { rect: plate, r: back, y: -2, shade: 0.9 },
    { rect: inset(plate, 0.6, 0.6, rest ? 0.2 : 0.6), r: back, y: -0.6, shade: 1.3 },
    { rect: inset(plate, 2, 2, rest ? 0.6 : 2), r: back, y: 0, smooth: true },
    ...Shape.fill(inset(plate, 2, 2, rest ? 0.6 : 2), back, 0, 1, steps),
  ]);
  if (!rest) return shape.build();
  // The palm rest rolls down toward the front.
  const palm = [0, PLATE + 0.7, width, DEPTH];
  const front = [0.8, 0.8, 10, 10];
  const roll = (down) => (px, pz) => -8 * Math.max(0, (pz - PLATE) / (DEPTH - PLATE)) ** 2.4 - down;
  shape.add([
    { rect: inset(palm, 3, 0, 3), r: front, y: -17, shade: 0.5 },
    { rect: palm, r: front, y: -13, shade: 0.7 },
    { rect: palm, r: front, y: roll(2.6), shade: 0.9 },
    { rect: inset(palm, 0.7, 0.2, 0.9), r: front, y: roll(0.8), shade: 1.25 },
    { rect: inset(palm, 2.4, 0.6, 2.8), r: front, y: roll(0), smooth: true },
    ...Shape.fill(inset(palm, 2.4, 0.6, 2.8), front, roll(0), 1, steps),
  ]);
  return shape.build();
}

// ---- Pictures: the letters, and the plastic of the case ----
function canvas(width) {
  const PX = width / WIDTH; // pixels per millimetre
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round(DEPTH * PX);
  const ctx = c.getContext('2d');
  ctx.scale(PX, PX);
  return { c, ctx, PX };
}
const FONT = 'Bahnschrift, "Segoe UI", "Yu Gothic UI", sans-serif';

// Small pictures, drawn around x, z with a size of about s.
const ICONS = {
  arrow(c, x, z, s, turn) {
    c.save(); c.translate(x, z); c.rotate(turn);
    c.beginPath(); c.moveTo(s, 0); c.lineTo(-s, 0); c.moveTo(-s * 0.25, -s * 0.7); c.lineTo(-s, 0); c.lineTo(-s * 0.25, s * 0.7); c.stroke();
    c.restore();
  },
  windows(c, x, z, s) { // four panes, a little larger to the right
    for (const top of [-1, 1]) {
      const edge = (px) => z + top * s * (0.78 + 0.22 * ((px - x) / s));
      for (const [a, b] of [[-1, -0.1], [0.08, 1]]) {
        const xa = x + a * s, xb = x + b * s;
        c.beginPath(); c.moveTo(xa, z + top * s * 0.08); c.lineTo(xb, z + top * s * 0.08); c.lineTo(xb, edge(xb)); c.lineTo(xa, edge(xa)); c.fill();
      }
    }
  },
  menu(c, x, z, s) {
    c.strokeRect(x - s * 0.8, z - s, s * 1.6, s * 2);
    c.beginPath(); for (const d of [-0.45, 0, 0.45]) { c.moveTo(x - s * 0.4, z + d * s); c.lineTo(x + s * 0.4, z + d * s); } c.stroke();
  },
  play(c, x, z) { c.beginPath(); c.moveTo(x - 2.4, z - 1.7); c.lineTo(x + 0.2, z); c.lineTo(x - 2.4, z + 1.7); c.fill(); c.fillRect(x + 0.7, z - 1.7, 0.7, 3.4); c.fillRect(x + 1.9, z - 1.7, 0.7, 3.4); },
  stop(c, x, z) { c.fillRect(x - 1.3, z - 1.3, 2.6, 2.6); },
  next(c, x, z, s, way = 1) { c.beginPath(); for (const d of [-2, 0.2]) { c.moveTo(x + way * d, z - 1.6); c.lineTo(x + way * (d + 2), z); c.lineTo(x + way * d, z + 1.6); } c.fill(); c.fillRect(x + way * 2.4 - 0.3, z - 1.6, 0.6, 3.2); },
  back(c, x, z, s) { ICONS.next(c, x, z, s, -1); },
  mute(c, x, z) { c.beginPath(); c.moveTo(x - 2, z - 0.8); c.lineTo(x - 0.9, z - 0.8); c.lineTo(x + 0.5, z - 2); c.lineTo(x + 0.5, z + 2); c.lineTo(x - 0.9, z + 0.8); c.lineTo(x - 2, z + 0.8); c.fill(); c.beginPath(); c.moveTo(x - 2.2, z + 2.2); c.lineTo(x + 2.2, z - 2.2); c.stroke(); },
  volume(c, x, z) { c.beginPath(); c.moveTo(x - 10, z); c.lineTo(x - 7, z); c.moveTo(x + 7, z); c.lineTo(x + 10, z); c.moveTo(x + 8.5, z - 1.5); c.lineTo(x + 8.5, z + 1.5); c.stroke(); },
  light(c, x, z) { c.beginPath(); c.arc(x, z, 1.1, 0, 7); c.stroke(); c.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; c.moveTo(x + Math.cos(a) * 1.9, z + Math.sin(a) * 1.9); c.lineTo(x + Math.cos(a) * 2.8, z + Math.sin(a) * 2.8); } c.stroke(); },
  game(c, x, z) { c.beginPath(); c.arc(x, z - 1.7, 0.9, 0, 7); c.fill(); c.beginPath(); c.moveTo(x, z - 1); c.lineTo(x, z + 1.2); c.stroke(); c.beginPath(); c.moveTo(x - 2.2, z + 2.2); c.lineTo(x - 1.4, z + 1); c.lineTo(x + 1.4, z + 1); c.lineTo(x + 2.2, z + 2.2); c.closePath(); c.stroke(); },
};
const TURN = { '<left>': 0, '<up>': Math.PI / 2, '<right>': Math.PI, '<down>': -Math.PI / 2 };

function writeLegend(c, key) {
  const { legend, at: { x, z }, wide } = key;
  const word = (text, px, pz, size) => {
    if (text in TURN) return ICONS.arrow(c, px, pz, size * 0.55, TURN[text]);
    c.font = `600 ${size}px ${FONT}`;
    c.fillText(text, px, pz + size * 0.04, wide * U - 8);
  };
  if (legend === '<windows>') return ICONS.windows(c, x, z, 2.5);
  if (legend === '<menu>') return ICONS.menu(c, x, z, 2);
  if (legend === '<space>') return c.fillRect(x - 3.5, z - 0.4, 7, 0.8);
  if (legend in TURN) return word(legend, x, z, 4.6);
  const lines = legend.startsWith('||') ? ['|', legend.slice(2)] : legend.length > 2 ? legend.split('|') : [legend];
  if (lines.length === 1) return word(lines[0], x, z - 0.4, (lines[0].length === 1 ? 5.6 : lines[0].length < 4 ? 4 : 2.9) * (key.big || 1));
  if (lines[0].length > 1) { word(lines[0], x, z - 1.7, 2.7); word(lines[1], x, z + 1.5, 2.7); return; }
  const small = lines[1].length > 1; // number pad: a number with a word or an arrow under it
  word(lines[0], x, z - (small ? 1.6 : 2.6), small ? 4.6 : 4);
  word(lines[1], x, z + (small ? 2.9 : 2.2), small ? 2.3 : 4.4);
}

// White on black: the light under each key gives the letters their color.
function paintLegends(keys, buttons) {
  const { c, ctx } = canvas(4096);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, WIDTH, DEPTH);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.65;
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  for (const key of keys) {
    if (!key.blank) { writeLegend(ctx, key); continue; }
    // A cap without a letter lets light through where the lamp is: at the back, or in the middle of a long one.
    const z = key.wide > 4 ? key.z : key.z - 6, r = key.wide > 4 ? 17 : 18, soft = ctx.createRadialGradient(key.x, z, 0, key.x, z, r);
    soft.addColorStop(0, '#0000ff'); soft.addColorStop(0.45, '#0000b4'); soft.addColorStop(1, '#000000');
    ctx.fillStyle = soft;
    ctx.fillRect(key.x - Math.min(r, (key.wide * U) / 2), key.z - U / 2, Math.min(r * 2, key.wide * U), U);
    ctx.fillStyle = '#fff';
  }
  for (const b of buttons) ICONS[b.icon](ctx, b.x, b.z, 2);
  return c;
}

// Light, so that the color of the case can be set.
function paintCase(keys, { buttons, lamps, palm }) {
  const { c, ctx, PX } = canvas(2048);
  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(0, 0, WIDTH, DEPTH);
  // The shadow the keys and buttons throw on the plate.
  ctx.fillStyle = '#4c4c4e';
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 3 * PX;
  for (const k of keys) ctx.fillRect(k.x - (k.wide * U) / 2, k.z - (k.tall * U) / 2, k.wide * U, k.tall * U);
  for (const { x, z, half = 7.2, deep = 7.2 } of buttons) { ctx.beginPath(); ctx.roundRect(x - half - 0.8, z - deep - 0.8, half * 2 + 1.6, deep * 2 + 1.6, deep + 0.8); ctx.fill(); }
  ctx.shadowBlur = 0;
  if (palm) ctx.fillRect(0, PLATE - 0.3, WIDTH, 1.3);
  for (const x of lamps) { ctx.fillStyle = '#0c0c0d'; ctx.fillRect(x - 1.7, 13.8, 3.4, 3.4); ctx.fillStyle = '#e9edf2'; ctx.fillRect(x - 1.1, 14.4, 2.2, 2.2); }
  // The fine grain of the plastic.
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (Math.random() - 0.5) * 8;
    for (let j = 0; j < 3; j++) img.data[i + j] += v;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const texture = (c) => Object.assign(new THREE.CanvasTexture(c), { colorSpace: THREE.SRGBColorSpace, anisotropy: 16 });

// ---- Light ----
const wrap = (v) => v - Math.floor(v);
const tint = new THREE.Color();
const hue = (h) => tint.setHSL(wrap(h), 1, 0.5);
// Each effect sets `tint` for one light. k: { x, z, down, litAt, heat, hue }, where the last four are about presses.
// o: { a, b: the two colors, t: seconds, now, fade, hits: the last presses, width, x0 and x1: where all lights start and end }.
const mix = (o, on) => tint.copy(o.b).lerp(o.a, on);
const noise = (v) => wrap(Math.sin(v * 12.9898) * 43758.5);
const COOLING = 5000; // ms
const heatOf = (k, now) => (k.heat || 0) * Math.exp((k.litAt - now) / COOLING);
// Tell a light that its key or button was pressed.
export function strike(k, now, hue) {
  k.heat = Math.min(1.3, heatOf(k, now) + 0.24);
  k.litAt = now;
  k.hue = hue;
}
export function letGo(k, now) { k.heat = heatOf(k, now); k.litAt = now; }
const ringOf = (k, o, hit) => {
  const age = (o.now - hit.at) / o.fade;
  const off = Math.hypot(k.x - hit.x, k.z - hit.z) - age * 170;
  return Math.exp(-((off / 20) ** 2)) * Math.max(0, 1 - age / 2);
};
const EFFECTS = {
  still: (k, o) => tint.copy(o.a),
  blend: (k, o) => tint.copy(o.a).lerp(o.b, Math.min(1, Math.max(0, k.x / o.width))),
  rainbow: (k, o) => hue(0.5 + (0.85 * k.x) / o.width),
  wave: (k, o) => hue(k.x / 330 + k.z / 900 - o.t * 0.35),
  cycle: (k, o) => hue(o.t * 0.12),
  breathe: (k, o) => tint.copy(o.a).multiplyScalar(0.06 + 0.94 * (0.5 - 0.5 * Math.cos(o.t * 1.8)) ** 1.5),
  twinkle: (k, o) => {
    const beat = o.t * 0.5 + wrap(Math.sin(k.x * 12.9 + k.z * 78.2) * 43758.5);
    const on = wrap(Math.sin(Math.floor(beat) * 7.13 + k.x + k.z * 3.7) * 9631.7) > 0.55 ? Math.sin(Math.PI * wrap(beat)) : 0;
    return tint.copy(o.b).lerp(o.a, on);
  },
  press: (k, o) => tint.copy(o.b).lerp(o.a, k.down ? 1 : Math.exp((k.litAt - o.now) / o.fade)),
  ripple: (k, o) => mix(o, o.hits.reduce((on, hit) => Math.max(on, ringOf(k, o, hit)), 0)),
  rainbowripple: (k, o) => {
    let on = 0, from = 0;
    for (const hit of o.hits) { const v = ringOf(k, o, hit); if (v > on) { on = v; from = hit.hue; } }
    return hue(from + (o.now / o.fade) * 0.12).lerp(o.b, 1 - on);
  },
  splash: (k, o) => mix(o, o.hits.reduce((on, hit) => Math.max(on, Math.exp(-(((k.x - hit.x) ** 2 + (k.z - hit.z) ** 2) / 1500) - (o.now - hit.at) / o.fade)), 0)),
  row: (k, o) => mix(o, o.hits.reduce((on, hit) => {
    const age = (o.now - hit.at) / o.fade;
    const there = Math.abs(k.z - hit.z) < 10 && Math.abs(k.x - hit.x) < 12 + age * 420;
    return there ? Math.max(on, Math.exp(-age * 1.2)) : on;
  }, 0)),
  confetti: (k, o) => hue(k.hue ?? noise(k.x + k.z)).lerp(o.b, 1 - (k.down ? 1 : Math.exp((k.litAt - o.now) / (o.fade * 2)))),
  heat: (k, o) => { const h = heatOf(k, o.now); return hue(0.62 * (1 - Math.min(1, h))).lerp(o.b, Math.max(0, 1 - h * 4)); },
  swirl: (k, o) => hue(Math.atan2(k.z - 50, (k.x - o.width / 2) * 0.45) / (Math.PI * 2) + o.t * 0.25),
  aurora: (k, o) => mix(o, 0.5 + 0.5 * Math.sin(k.x / 70 + o.t * 0.8 + Math.sin(k.z / 40 + o.t * 0.5) * 1.4)).multiplyScalar(0.6 + 0.4 * Math.sin(k.x / 110 - o.t * 0.6 + k.z / 60)),
  rain: (k, o) => {
    const own = noise(Math.floor(k.x / 19) + 3);
    const off = wrap(o.t * (0.3 + 0.3 * own) + own * 7) * 230 - 30 - k.z; // how far the drop is past this light
    return mix(o, off < -8 ? 0 : off < 0 ? 1 + off / 8 : Math.exp(-off / 26));
  },
  scan: (k, o) => mix(o, Math.exp(-(((k.x - o.x0 - Math.abs(wrap(o.t * 0.22) * 2 - 1) * (o.x1 - o.x0)) / 34) ** 2))),
  fire: (k, o) => {
    const flicker = Math.sin(k.x * 0.09 + o.t * 5 + 2 * Math.sin(o.t * 3.1 + k.x * 0.21)) * Math.sin(o.t * 7.3 + k.x * 0.05 + k.z * 0.07);
    const h = Math.min(1, Math.max(0.03, k.z / 120 + 0.12 + flicker * 0.32));
    return tint.setHSL(0.005 + 0.1 * h, 1, 0.5 * h ** 1.4);
  },
  off: () => tint.setRGB(0, 0, 0),
};
const STEADY = new Set(['still', 'blend', 'rainbow', 'off']);
// Which settings change something in an effect: the color, the second color, the speed.
export const EFFECT_USES = {
  still: 'a', blend: 'ab', rainbow: '', aurora: 'abs', wave: 's', swirl: 's', cycle: 's', breathe: 'as', twinkle: 'abs', rain: 'abs', scan: 'abs', fire: 's',
  press: 'abs', splash: 'abs', row: 'abs', ripple: 'abs', rainbowripple: 'bs', confetti: 'bs', heat: 'b',
};

// Every key has a column in the `lights` picture: its light in the first row, and in the second row the color of its
// plastic, with whether that is pale.
// Letters take the color of their key's light, which also leaks out around the bottom of the key.
// housing: for the switches, which have a color of their own.
function lightShader(uniforms, housing) {
  return (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `attribute float light;
      attribute float bleed;
      uniform sampler2D lights;
      varying vec3 vLight;
      varying vec4 vCap;
      varying float vBleed;
      ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      vLight = texelFetch(lights, ivec2(int(light + 0.5), 0), 0).rgb;
      vCap = texelFetch(lights, ivec2(int(light + 0.5), 1), 0);
      vBleed = bleed;`);
    shader.fragmentShader = `uniform float bright;
      uniform float leak;
      varying vec3 vLight;
      varying vec4 vCap;
      varying float vBleed;
      ${shader.fragmentShader}`.replace('#include <emissivemap_fragment>', `
      vec3 print = texture2D(emissiveMap, vEmissiveMapUv).rgb;
      float letter = print.r;
      // Unlit, letters are grey on dark keys and black on pale ones. White light doesn't show on pale keys.
      ${housing ? '' : `diffuseColor.rgb = mix(diffuseColor.rgb * vCap.rgb, vec3(mix(0.22, 0.02, vCap.a)), letter);
      // Pale caps without a letter take on the color of the lamp below them.
      float most = max(vLight.r, max(vLight.g, vLight.b));
      diffuseColor.rgb *= mix(vec3(1.0), vLight / max(most, 0.001), min(1.0, max(0.0, print.b - print.r) * vCap.a * most * bright * 0.85));`}
      float strong = max(vLight.r, max(vLight.g, vLight.b)) - min(vLight.r, min(vLight.g, vLight.b));
      totalEmissiveRadiance = vLight * bright * (letter * mix(1.0, 0.4 * strong, vCap.a) + vBleed * vBleed * leak);`);
  };
}

// The lamps that stand for the light of the keys are for what is above the keyboard, not for the keyboard itself.
const ownLight = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('NUM_POINT_LIGHTS > 0', '0 > 1'));
};

// The light that lands on the plate around the keys. One soft square per key, added on top of the case.
// Under a high cap only the switch shines, and never past the edge of the case.
function glowMesh(keys, uniforms, { width, back }) {
  const pos = [], from = [], half = [], light = [], index = [];
  const reach = 9;
  keys.forEach((k, i) => {
    const hx = k.blank ? 5 : (k.wide * U) / 2 - 1, hz = k.blank ? 5 : (k.tall * U) / 2 - 1;
    const within = (v, from, to) => (k.blank || k.big ? Math.min(to - 0.8, Math.max(from + 0.8, v)) : v);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const dx = within(k.x + sx * (hx + reach), 0, width) - k.x, dz = within(k.z + sz * (hz + reach), back, PLATE) - k.z;
      pos.push(k.x + dx, 0.3, k.z + dz); from.push(dx, dz); half.push(hx, hz); light.push(i);
    }
    const n = i * 4;
    index.push(n, n + 2, n + 1, n, n + 3, n + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('from', new THREE.Float32BufferAttribute(from, 2));
  g.setAttribute('halfSize', new THREE.Float32BufferAttribute(half, 2));
  g.setAttribute('light', new THREE.Float32BufferAttribute(light, 1));
  g.setIndex(index);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    // It only adds light. What is see-through stays see-through, or a corner that sticks out would be black in OBS.
    uniforms, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `attribute float light; attribute vec2 from; attribute vec2 halfSize;
      uniform sampler2D lights; varying vec3 vLight; varying vec2 vFrom; varying vec2 vHalf;
      void main() { vLight = texelFetch(lights, ivec2(int(light + 0.5), 0), 0).rgb; vFrom = from; vHalf = halfSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float bright; uniform float leak; varying vec3 vLight; varying vec2 vFrom; varying vec2 vHalf;
      void main() { float d = length(max(abs(vFrom) - vHalf, 0.0)) / ${reach.toFixed(1)}; float f = max(0.0, 1.0 - d);
        gl_FragColor = vec4(vLight * bright * leak * f * f * 0.55, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
}

// The points around the edge of the case, close enough together for the light strip to change color smoothly.
export function edgePoints(x0, z0, x1, z1, r) {
  const points = [];
  const corners = [[x0 + r, z0 + r, Math.PI], [x1 - r, z0 + r, 1.5 * Math.PI], [x1 - r, z1 - r, 0], [x0 + r, z1 - r, 0.5 * Math.PI]];
  corners.forEach(([cx, cz, a0], c) => {
    for (let i = 0; i < 9; i++) { const a = a0 + (i / 8) * (Math.PI / 2); points.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r }); }
    const last = points[points.length - 1];
    const [nx, nz, na] = corners[(c + 1) % 4];
    const next = { x: nx + Math.cos(na) * r, z: nz + Math.sin(na) * r };
    const n = Math.ceil(Math.hypot(next.x - last.x, next.z - last.z) / 24);
    for (let i = 1; i < n; i++) points.push({ x: last.x + ((next.x - last.x) * i) / n, z: last.z + ((next.z - last.z) * i) / n });
  });
  return points;
}
function stripMesh(points, first, uniforms) {
  const pos = [], light = [], index = [];
  const n = points.length;
  points.forEach((p, i) => {
    pos.push(p.x, -14.6, p.z, p.x, -11, p.z);
    light.push(first + i, first + i);
    const a = i * 2, b = ((i + 1) % n) * 2;
    index.push(a, a + 1, b + 1, a, b + 1, b);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('light', new THREE.Float32BufferAttribute(light, 1));
  g.setIndex(index);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide,
    vertexShader: `attribute float light; uniform sampler2D lights; varying vec3 vLight;
      void main() { vLight = texelFetch(lights, ivec2(int(light + 0.5), 0), 0).rgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float bright; varying vec3 vLight;
      void main() { gl_FragColor = vec4(vec3(0.02) + vLight * bright + vec3(0.12) * dot(vLight, vec3(0.33)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
}

// The soft shadow an arm throws on the keys. It ends where the keyboard does.
function shadowMesh(halfWidth, half) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(190, 150).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { dark: { value: 0 }, room: { value: new THREE.Vector2(halfWidth, half) } }, transparent: true, depthWrite: false,
    vertexShader: `varying vec2 vAt; varying vec2 vOn;
      void main() { vAt = uv * 2.0 - 1.0; vOn = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float dark; uniform vec2 room; uniform vec2 at; varying vec2 vAt; varying vec2 vOn;
      void main() { vec2 e = room - abs(vOn + at); float inside = smoothstep(2.0, 12.0, min(e.x, e.y));
        float f = smoothstep(1.0, 0.25, length(vAt));
        gl_FragColor = vec4(0.0, 0.0, 0.0, f * inside * dark); }`,
  }));
  m.material.uniforms.at = { value: new THREE.Vector2() };
  m.visible = false;
  return m;
}

// A few bright panels to mirror in the plastic, so it doesn't look flat.
export function makeReflections(renderer) {
  const room = new THREE.Scene();
  const panel = (w, h, x, y, z, v) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  room.background = new THREE.Color(0.12, 0.12, 0.13);
  panel(9, 3, 0, 7, -4, 4);
  panel(3, 6, -7, 4, 3, 2.2);
  panel(3, 6, 7, 3, 4, 1.4);
  const maker = new THREE.PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.03).texture;
  maker.dispose();
  room.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
  return map;
}

// A flat drawing of a keyboard, for the buttons that pick one. Without a look it is just the outline.
export function drawKeyboard({ form = 'full', language = 'us', look = null }) {
  const parts = FORMS[form];
  const keys = layout(form, language);
  const front = parts.palm ? DEPTH : PLATE;
  const line = parts.corner ? 2 : 5;
  const n = (v) => Math.round(v * 10) / 10;
  const box = (x, z, w, h, r, extra) => `<rect x="${n(x)}" y="${n(z)}" width="${n(w)}" height="${n(h)}" rx="${r}" ${extra}/>`;
  const at = `viewBox="0 ${parts.back} ${parts.width} ${front - parts.back}" aria-hidden="true"`;
  if (!look) {
    return `<svg ${at}>${box(line / 2, parts.back + line / 2, parts.width - line, front - parts.back - line, parts.corner || 10, `fill="none" stroke="currentColor" stroke-width="${line}"`)}${
      keys.map((k) => box(k.x - (k.wide * U) / 2 + 2, k.z - (k.tall * U) / 2 + 2, k.wide * U - 4, k.tall * U - 4, 2, 'fill="currentColor"')).join('')}</svg>`;
  }
  const s = keys.find((k) => k.code === '22');
  const o = { a: new THREE.Color(look.color), b: new THREE.Color(look.color2), t: 1.3, now: 0, fade: 450, width: parts.width, x0: 0, x1: parts.width, hits: [{ x: s.x, z: s.z, at: -160, hue: 0.8 }] };
  const plastic = (k) => (ENTER_KEYS.has(k.code) ? look.enterColor : SIDE_KEYS.has(k.code) ? look.sideColor : look.keyColor);
  return `<svg ${at}>${box(0, parts.back, parts.width, front - parts.back, 9, `fill="${look.caseColor}"`)}${keys.map((k) => {
    const lit = { ...k, down: ['11', '1e', '20', '25'].includes(k.code), litAt: -1e9 };
    const light = (EFFECTS[look.effect] || EFFECTS.still)(lit, o).getStyle();
    const x = k.x - (k.wide * U) / 2, z = k.z - (k.tall * U) / 2, w = k.wide * U, h = k.tall * U;
    const under = look.effect !== 'off' && look.glow ? box(x, z, w, h, 3, `fill="${light}"`) : '';
    const letter = look.effect === 'off' ? '' : box(k.x - Math.min(5, w / 5), z + h / 2 - 2.5, Math.min(10, w / 2.5), 3.4, 1, `fill="${light}"`);
    return under + box(x + 1.8, z + 1, w - 3.6, h - 4, 3, `fill="${plastic(k)}"`) + letter;
  }).join('')}</svg>`;
}

export function createKeyboard({ form = 'full', language = 'us', pad, reflections = null } = {}) {
  const shown = FORMS[form] ? form : 'full';
  const parts = FORMS[shown];
  const keys = layout(shown, language, pad);
  const small = PADS[shown];
  const front = parts.palm ? DEPTH : PLATE;
  const half = (front - parts.back) / 2;
  const midZ = (front + parts.back) / 2;
  const edge = edgePoints(-0.4, parts.back - 0.4, parts.width + 0.4, front + 0.4, (parts.corner || 9) + 0.4).map((p) => ({ ...p, litAt: -1e9 }));
  const extra = { down: false, until: 0, depth: 0, litAt: -1e9 };
  const buttons = parts.buttons.map((b) => ({ ...b, ...extra, hand: 'right', at: { x: b.x, z: b.z }, top: 2.4 }));
  const lit = [...keys, ...buttons, ...edge];
  const shape = new Shape();
  keys.forEach((key, i) => addKey(shape, key, i));
  buttons.forEach((b, i) => { b.part = addButton(shape, b, keys.length + i); });
  for (const k of keys) Object.assign(k, extra);
  const byCode = new Map([...keys, ...buttons.filter((b) => b.code)].map((k) => [k.code, k]));
  if (byCode.has('e02e')) byCode.set('e030', byCode.get('e02e')); // one button for both ways

  const lights = new THREE.DataTexture(new Float32Array(lit.length * 8), lit.length, 2, THREE.RGBAFormat, THREE.FloatType);
  const uniforms = { lights: { value: lights }, bright: { value: 1 }, leak: { value: 0 } };
  const o = { a: new THREE.Color('#ffffff'), b: new THREE.Color('#000000'), t: 0, now: 0, fade: 450, width: parts.width, x0: 0, x1: parts.width, hits: [] };
  let presses = 0;
  let look = { effect: 'still', speed: 1 };
  let stale = true; // the lights have to be worked out again

  const caps = new THREE.Mesh(shape.build(), new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.56, envMap: reflections, envMapIntensity: 0.45, vertexColors: true, emissive: '#ffffff', emissiveMap: texture(paintLegends(keys, parts.buttons)),
  }));
  const lettered = lightShader(uniforms);
  caps.material.onBeforeCompile = (shader) => { lettered(shader); ownLight(shader); };
  const place = caps.geometry.attributes.position;
  place.setUsage(THREE.DynamicDrawUsage);
  const restY = Float32Array.from({ length: place.count }, (_, i) => place.getY(i));
  const body = new THREE.Mesh(caseShape(parts), new THREE.MeshStandardMaterial({ color: '#28292c', map: texture(paintCase(keys, parts)), roughness: 0.64, envMap: reflections, envMapIntensity: 0.4, vertexColors: true }));
  body.material.onBeforeCompile = ownLight;

  // What the high caps stand on.
  const switches = new Shape();
  keys.forEach((key, i) => { if (key.row.lift) addSwitch(switches, key, i); });
  const housings = switches.index.length ? new THREE.Mesh(switches.build(), new THREE.MeshStandardMaterial({ color: '#62656e', roughness: 0.3, envMap: reflections, envMapIntensity: 0.6, vertexColors: true, emissive: '#ffffff', emissiveMap: texture(document.createElement('canvas')) })) : null;
  if (housings) { const inside = lightShader(uniforms, true); housings.material.onBeforeCompile = (shader) => { inside(shader); ownLight(shader); }; }

  // The cable leaves at the back and tucks in under the keyboard.
  const rubber = new THREE.MeshStandardMaterial({ color: '#141415', roughness: 0.8 });
  const route = [[330, -7, 2], [330, -7, -15], [330, -9, -22], [330, -16, -24], [330, -20, -14], [330, -20, Math.min(40, front - parts.back - 8)]].map((p) => new THREE.Vector3(...p));
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(route), 24, 2, 8), rubber);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 4, 16, 12).rotateX(-Math.PI / 2).translate(330, -7, -7), rubber);

  const exit = [shown === 'full' ? 0 : (parts.cable || parts.width / 2) - 330, 0, parts.back];
  for (const m of [cable, sleeve]) m.geometry.translate(...exit);

  const glow = glowMesh(keys, uniforms, parts);
  const strip = stripMesh(edge, keys.length + parts.buttons.length, uniforms);
  const knobs = (parts.knobs || []).map(({ x, y, z, r, long, up }) => {
    const knob = new THREE.CylinderGeometry(r, r, long, 16);
    return new THREE.Mesh((up ? knob : knob.rotateX(Math.PI / 2)).translate(x, y, z), rubber);
  });
  const solid = [caps, body, cable, sleeve, glow, strip, ...knobs, ...(housings ? [housings] : [])];
  const group = new THREE.Group();
  const less = parts.high ? 6 : 0; // it lies above the case there, so near the edge it would hang in the air
  const shadows = [0, 1].map(() => shadowMesh(parts.width / 2 - less, half - less));
  group.add(...shadows);
  for (const m of solid) { m.position.set(-parts.width / 2, 0, -midZ); m.frustumCulled = false; group.add(m); }
  for (const m of [caps, body, cable, sleeve, ...knobs]) m.castShadow = m.receiveShadow = true;

  const spill = [0, 1, 2].map(() => new THREE.Color());
  return {
    group,
    half, // from its middle to its front edge
    aside: small ? 0 : parts.width / 2 - LEFT - 7 * U, // from the middle of the letters to the middle of the keyboard
    halfWidth: parts.width / 2,
    small: !!small,
    keys,
    rest: small ? small.rest.map((i) => keys[i]) : ['20', '25'].map((code) => byCode.get(code)), // where the hands wait: D and K
    // The key to press for a code. Every code gets one: a key this keyboard doesn't have uses the closest one.
    // The small ones only have their own. hidden: any of them will do.
    find(code, hidden) {
      if (small) return byCode.get(code) || (hidden ? keys[parseInt(code, 16) % keys.length] : undefined);
      for (let i = 0; code && i < 4; i++, code = SAME_AS[code]) if (byCode.has(code)) return byCode.get(code);
      return byCode.get('39');
    },
    // The light something else would have if it stood at k.x, k.z.
    // The light something next to the keyboard gets. k.x and k.z are measured like those of the keys.
    // own: { a, b, speed, bright } when it doesn't share those with the keyboard.
    lightAt(k, effect, own) {
      const using = own ? { ...o, a: own.a, b: own.b, t: ((Date.now() % 1e8) / 1000) * own.speed, fade: 450 / own.speed } : o;
      return (EFFECTS[effect] || EFFECTS.still)(k, using).multiplyScalar((own || look).bright || 1);
    },
    corner: { x: parts.width / 2, z: midZ }, // add this to a place in the group to measure it like the keys
    span(x0, x1) { o.x0 = Math.min(0, x0); o.x1 = Math.max(parts.width, x1); },
    // Something was pressed at x, z. Gives the next color for effects that use a new one every time.
    hit(x, z, now) {
      const hue = wrap(++presses * 0.382);
      o.hits = [...o.hits.slice(-9), { x, z, at: now, hue }];
      return hue;
    },
    press(key, down, now) {
      key.down = down;
      if (!down) return letGo(key, now);
      key.until = now + 90; // long enough to see, even for a quick tap
      strike(key, now, this.hit(key.x, key.z, now));
    },
    // Where a finger touches a key, in the group's own space.
    touch: (key, target) => target.set(key.at.x - parts.width / 2, key.top - key.depth, key.at.z - midZ),
    // The shadow of an arm that ends at `point` (in the group's own space). Without one there is no shadow.
    shade(i, point) {
      const m = shadows[i];
      m.visible = !!point;
      if (!point) return;
      m.position.set(point.x, parts.high || 12.4, point.z);
      m.material.uniforms.at.value.set(point.x, point.z);
      m.material.uniforms.dark.value = 0.3 * Math.max(0, 1 - Math.max(0, point.y - 10) / 160);
    },
    release() { for (const k of [...keys, ...buttons]) k.down = false; },
    // The light the keys throw on what is above them: the left, the middle and the right third.
    spill() {
      for (const c of spill) c.setRGB(0, 0, 0);
      if (!glow.visible) return spill;
      const d = lights.image.data;
      keys.forEach((k, i) => { const c = spill[Math.min(2, Math.floor((k.x / parts.width) * 3))]; c.r += d[i * 4]; c.g += d[i * 4 + 1]; c.b += d[i * 4 + 2]; });
      for (const c of spill) c.multiplyScalar((3 / keys.length) * uniforms.bright.value);
      return spill;
    },
    paint(want) {
      look = { ...want, effect: EFFECTS[want.effect] ? want.effect : 'still' };
      o.a.set(want.color);
      o.b.set(want.color2);
      body.material.color.set(want.caseColor);
      const plastic = [want.keyColor, want.sideColor, want.enterColor].map((c) => new THREE.Color(c));
      lit.forEach((k, i) => {
        const c = plastic[k.blank ? 0 : ENTER_KEYS.has(k.code) ? 2 : SIDE_KEYS.has(k.code) || !k.row ? 1 : 0];
        lights.image.data.set([c.r, c.g, c.b, c.r * 0.3 + c.g * 0.6 + c.b * 0.1 > 0.18 ? 1 : 0], (lit.length + i) * 4);
      });
      strip.visible = !!want.strip && want.effect !== 'off';
      uniforms.bright.value = want.bright;
      uniforms.leak.value = want.glow ? 0.65 : 0;
      glow.visible = want.glow && want.effect !== 'off';
      stale = true;
    },
    dispose() {
      for (const m of [...solid, ...shadows]) { m.geometry.dispose(); m.material.map?.dispose(); m.material.emissiveMap?.dispose(); m.material.dispose(); }
      lights.dispose();
    },
    step(dt, now) {
      o.now = now;
      o.t = ((Date.now() % 1e8) / 1000) * look.speed; // by the clock, so the preview and OBS match
      o.fade = 450 / look.speed;
      if (stale || !STEADY.has(look.effect)) {
        const color = EFFECTS[look.effect];
        lit.forEach((k, i) => color(k, o).toArray(lights.image.data, i * 4));
        lights.needsUpdate = true;
        stale = false;
      }
      let moved = false;
      for (const k of [...keys, ...buttons]) {
        const goal = k.down || now < k.until ? (k.row ? TRAVEL : 1.6) : 0;
        if (k.depth === goal) continue;
        k.depth += (goal - k.depth) * (1 - Math.exp(-dt * 45));
        if (Math.abs(goal - k.depth) < 0.03) k.depth = goal;
        for (let i = k.part.start; i < k.part.start + k.part.count; i++) place.setY(i, restY[i] - k.depth);
        moved = true;
      }
      if (moved) place.needsUpdate = true;
    },
  };
}
