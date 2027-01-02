// Writes a WebM file with a transparent VP9 video and Opus sound, a few seconds at a time. What's written stays
// playable when it's cut off. At the end, the length and the places to jump to are added.
const text = (s) => new TextEncoder().encode(s);
const join = (list) => {
  const all = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of list) { all.set(b, at); at += b.length; }
  return all;
};
function whole(n, length = 0) { // a number in as few bytes as it needs, or in `length` bytes
  const out = [];
  do { out.unshift(n % 256); n = Math.floor(n / 256); } while (n > 0);
  while (out.length < length) out.unshift(0);
  return new Uint8Array(out);
}
const decimal = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return b; };
function sizeOf(n, length = 0) {
  length ||= [1, 2, 3, 4, 5, 6, 7, 8].find((l) => n < 2 ** (7 * l) - 1);
  const b = whole(n, length);
  b[0] |= 2 ** (8 - length);
  return b;
}
const el = (id, ...body) => { const b = join(body); return join([whole(id), sizeOf(b.length), b]); };
const num = (id, n) => el(id, whole(n));
const HEAD = 1024; // room for everything before the first pictures

export function createWebm({ width, height, fps, sound, rate, write }) {
  const ebml = el(0x1A45DFA3, num(0x4286, 1), num(0x42F7, 1), num(0x42F2, 4), num(0x42F3, 8), el(0x4282, text('webm')), num(0x4287, 4), num(0x4285, 2));
  const inside = ebml.length + 12; // where the contents of the segment start
  let at = HEAD; // where the next part goes
  let pictures = []; // [bytes, alpha, ms, key]
  let sounds = []; // [bytes, ms]
  const places = []; // [ms, where]
  let last = 0;
  let heardTo = -1;
  let heard = false;

  function head(length, cuesAt) {
    const color = el(0x55B0, num(0x55B1, 1), num(0x55B9, 1), num(0x55BA, 1), num(0x55BB, 1));
    const video = el(0xAE, num(0xD7, 1), num(0x73C5, 1), num(0x9C, 0), num(0x83, 1), el(0x86, text('V_VP9')), num(0x23E383, Math.round(1e9 / fps)), num(0x55EE, 1),
      el(0xE0, num(0xB0, width), num(0xBA, height), num(0x53C0, 1), color));
    const opus = join([text('OpusHead'), new Uint8Array([1, 1, 56, 1]), new Uint8Array([rate & 255, (rate >> 8) & 255, (rate >> 16) & 255, 0]), new Uint8Array(3)]); // one channel, 312 samples to skip
    const voice = el(0xAE, num(0xD7, 2), num(0x73C5, 2), num(0x9C, 0), num(0x83, 2), el(0x86, text('A_OPUS')), el(0x63A2, opus), num(0x56AA, 6500000), num(0x56BB, 80000000),
      el(0xE1, el(0xB5, decimal(rate)), num(0x9F, 1)));
    const info = el(0x1549A966, num(0x2AD7B1, 1000000), ...(length ? [el(0x4489, decimal(length))] : []), el(0x4D80, text('VorTuber')), el(0x5741, text('VorTuber')));
    const find = cuesAt ? el(0x114D9B74, el(0x4DBB, el(0x53AB, whole(0x1C53BB6B)), num(0x53AC, cuesAt - inside))) : new Uint8Array();
    const body = join([find, info, el(0x1654AE6B, video, ...(sound ? [voice] : []))]);
    const segment = length ? sizeOf(at - inside, 8) : new Uint8Array([1, 255, 255, 255, 255, 255, 255, 255]); // not known yet
    const start = join([ebml, whole(0x18538067), segment, body]);
    const rest = HEAD - start.length - 3; // the rest stays empty
    return join([start, new Uint8Array([0xEC]), sizeOf(rest, 2), new Uint8Array(rest)]);
  }
  write(0, head());

  // One stretch of the video, up to the next picture you can jump to.
  function cluster(until) {
    const mine = pictures.filter((p) => p[2] < until);
    if (!mine.length) return;
    const from = Math.round(mine[0][2]);
    const mySounds = sounds.filter((s) => s[1] < until && s[1] > from - 30000);
    pictures = pictures.slice(mine.length);
    sounds = sounds.filter((s) => s[1] >= until);
    const block = (track, ms, flags, bytes) => { const t = Math.round(ms) - from; return join([new Uint8Array([0x80 | track, (t >> 8) & 255, t & 255, flags]), bytes]); };
    let before = 0;
    const blocks = mine.map(([bytes, alpha, ms, key]) => {
      const back = Math.round(before) - Math.round(ms);
      before = ms;
      const ref = key ? [] : [el(0xFB, new Uint8Array([(back >> 8) & 255, back & 255]))];
      return [ms, el(0xA0, el(0xA1, block(1, ms, 0, bytes)), el(0x75A1, el(0xA6, num(0xEE, 1), el(0xA5, alpha))), ...ref)];
    });
    for (const [bytes, ms] of mySounds) blocks.push([ms, el(0xA3, block(2, ms, 0x80, bytes))]);
    blocks.sort((a, b) => a[0] - b[0]);
    const all = el(0x1F43B675, num(0xE7, from), ...blocks.map((b) => b[1]));
    places.push([from, at - inside]);
    write(at, all);
    at += all.length;
  }
  // The sound takes a little longer to come in, so wait for it a moment.
  function flush() {
    const next = pictures.find((p, i) => i && p[3]);
    if (!next) return;
    if (sound && heardTo >= 0 && heardTo < next[2] && last < next[2] + 1500) return;
    cluster(next[2]);
    flush();
  }

  return {
    picture(bytes, alpha, ms, key) { last = ms; pictures.push([bytes, alpha, ms, key]); flush(); },
    sound(bytes, ms) { heard = true; heardTo = ms; sounds.push([bytes, ms]); },
    end(ms) {
      heardTo = Infinity;
      sound = heard; // without any sound there is no track for it
      flush();
      cluster(Infinity);
      const cues = el(0x1C53BB6B, ...places.map(([t, where]) => el(0xBB, num(0xB3, t), el(0xB7, num(0xF7, 1), num(0xF1, where)))));
      const cuesAt = at;
      write(at, cues);
      at += cues.length;
      write(0, head(Math.max(ms, last + 1000 / fps), cuesAt));
    },
  };
}
