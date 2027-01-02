// Keyboard shortcuts: turns a key press on the page into the scan code that keys.ps1 (keys.c on a Mac, keys-linux.c on Linux) reports for the same key.
const SCAN = {
  Minus: 'c', Equal: 'd', Backspace: 'e', Tab: 'f', BracketLeft: '1a', BracketRight: '1b', Enter: '1c', Semicolon: '27', Quote: '28',
  Backquote: '29', Backslash: '2b', Comma: '33', Period: '34', Slash: '35', NumpadMultiply: '37', Space: '39', CapsLock: '3a',
  F11: '57', F12: '58', F24: '76', NumLock: '45', ScrollLock: '46', Pause: 'e11d', IntlBackslash: '56', NumpadEqual: '59',
  NumpadSubtract: '4a', NumpadAdd: '4e', NumpadDecimal: '53', NumpadEnter: 'e01c', NumpadDivide: 'e035',
  KanaMode: '70', IntlRo: '73', Convert: '79', NonConvert: '7b', IntlYen: '7d',
  Home: 'e047', ArrowUp: 'e048', PageUp: 'e049', ArrowLeft: 'e04b', ArrowRight: 'e04d', End: 'e04f', ArrowDown: 'e050', PageDown: 'e051',
  Insert: 'e052', Delete: 'e053', ContextMenu: 'e05d',
  MediaTrackPrevious: 'e010', MediaTrackNext: 'e019', AudioVolumeMute: 'e020', MediaPlayPause: 'e022', MediaStop: 'e024',
  AudioVolumeDown: 'e02e', AudioVolumeUp: 'e030', BrowserHome: 'e032',
};
const run = (from, names) => names.forEach((n, i) => { SCAN[n] = (from + i).toString(16); });
const many = (before, list) => [...list].map((c) => before + c);
run(0x02, many('Digit', '1234567890'));
run(0x10, many('Key', 'QWERTYUIOP'));
run(0x1e, many('Key', 'ASDFGHJKL'));
run(0x2c, many('Key', 'ZXCVBNM'));
run(0x47, many('Numpad', '789'));
run(0x4b, many('Numpad', '456'));
run(0x4f, many('Numpad', '1230'));
run(0x3b, Array.from({ length: 10 }, (_, i) => `F${i + 1}`));
run(0x64, Array.from({ length: 11 }, (_, i) => `F${i + 13}`));

const NAMES = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/',
  PageUp: 'Page Up', PageDown: 'Page Down', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', CapsLock: 'Caps Lock',
  NumLock: 'Num Lock', ScrollLock: 'Scroll Lock', ContextMenu: 'Menu', AudioVolumeMute: 'Mute', AudioVolumeDown: 'Volume Down', AudioVolumeUp: 'Volume Up',
  MediaPlayPause: 'Play', MediaStop: 'Stop', MediaTrackNext: 'Next Track', MediaTrackPrevious: 'Previous Track',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEqual: 'Num =', NumpadEnter: 'Num Enter',
};

function nameOf(code, e) {
  // Letters and signs as they are on this keyboard's language.
  if (/^(Key|Intl|Minus|Equal|Bracket|Semicolon|Quote|Backquote|Backslash|Comma|Period|Slash)/.test(code) && e.key.length === 1 && e.key !== ' ' && !e.altKey && (code.startsWith('Key') || !e.shiftKey)) return e.key.toUpperCase();
  return NAMES[code] || code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
}

// The scan code of one key, also for those that can't be a shortcut of their own.
const ALONE = { Escape: '1', ControlLeft: '1d', ControlRight: 'e01d', ShiftLeft: '2a', ShiftRight: '36', AltLeft: '38', AltRight: 'e038', MetaLeft: 'e05b', MetaRight: 'e05c', PrintScreen: 'e037' };
export const scanOf = (e) => SCAN[e.code] || ALONE[e.code] || SCAN[e.key];

export const isModifier = (e) => ['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'].includes(e.key);

// -> { mods, code, name }, or null for a key that can't be used.
export function readShortcut(e) {
  const key = SCAN[e.code] ? e.code : e.key; // keys sent by macro programs have no code
  if (!SCAN[key]) return null;
  const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift'].filter(Boolean);
  const names = mods.map((m) => (m === 'alt' && /Mac/.test(navigator.platform) ? 'Option' : m[0].toUpperCase() + m.slice(1)));
  return { mods, code: SCAN[key], name: [...names, nameOf(key, e)].join(' + ') };
}
export const sameShortcut = (a, b) => !!a && !!b && a.code === b.code && a.mods.join() === b.mods.join();
