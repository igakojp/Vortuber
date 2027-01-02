// The backup way, for friends whose PC can't be reached directly: the movement goes through the servers where the group meets,
// encrypted with the group's code. Those aren't made for a lot of messages, so everything is put together 10 times a second.
import { readMessage } from './friend-data.js';

const EVERY = 100; // ms

// post(n, list): sends a list of [ms after the first, message]. n counts them.
export function createPacker(post) {
  let pose = null, mouse = null, rest = [], startAt = 0, sentAt = 0, count = 0;
  const timer = setInterval(flush, EVERY);
  const late = () => { if (!startAt) startAt = performance.now(); return Math.round(performance.now() - startAt); };
  function flush() {
    if (!startAt && performance.now() - sentAt < 3000) return; // an empty one now and then says we're still here
    sentAt = performance.now();
    const list = [...rest, ...(mouse ? [[0, mouse]] : []), ...(pose ? [[0, pose]] : [])];
    pose = mouse = null;
    rest = [];
    startAt = 0;
    post(++count, list);
  }
  return {
    add(m) {
      const at = late();
      if (m.type === 'pose') pose = m; // only the newest counts
      else if (m.type === 'mouse') mouse = mouse ? { ...m, move: [mouse.move[0] + m.move[0], mouse.move[1] + m.move[1]] } : m;
      else if (rest.length < 60) rest.push([at, m]);
    },
    stop() { clearInterval(timer); },
  };
}

const mix = (a, b, t) => {
  if (typeof b === 'number') return typeof a === 'number' && Math.abs(b - a) < 3 ? a + (b - a) * t : b; // a big step is an angle that went around
  if (Array.isArray(b)) return b.map((v, i) => mix(a?.[i], v, t));
  if (b && typeof b === 'object') return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, mix(a?.[k], v, t)]));
  return b;
};
// hear gets the messages at the right moments, and poses 30 times a second.
export function createUnpacker(hear) {
  let from = null, to = null, now = null, at = 0, lasts = EVERY;
  let next = 0, playAt = 0, gap = 0; // next: the number of the list that has to come now
  const early = new Map(), waiting = new Set();
  const timer = setInterval(() => {
    if (!to || now === to) return;
    const t = Math.min(1, (performance.now() - at) / lasts);
    now = t >= 1 ? to : { ...to, pose: mix(from.pose, to.pose, t) };
    hear(now);
  }, 33);
  function glide(m) {
    if (to && m.n < to.n && to.n - m.n < 1000) return;
    const time = performance.now();
    lasts = Math.min(250, Math.max(60, to ? time - at : EVERY));
    if (!m.pose || !now?.pose) { from = to = now = m; at = time; hear(m); return; }
    from = now;
    to = m;
    at = time;
  }
  // When the sender changes to another server, a newer list can come in first. It waits a moment for the older one.
  function inOrder() {
    while (early.has(next)) { const list = early.get(next); early.delete(next++); play(list); }
    if (!early.size) { clearTimeout(gap); gap = 0; } else if (!gap) gap = setTimeout(() => { gap = 0; next = Math.min(...early.keys()); inOrder(); }, 700);
  }
  function play(list) {
    for (const item of list.slice(0, 64)) {
      const m = Array.isArray(item) ? readMessage(JSON.stringify(item[1]) ?? '') : null;
      if (!m || m.type === 'bye') continue;
      if (m.type === 'pose') { glide(m); continue; }
      // Never before the one that came before it.
      playAt = Math.max(playAt, performance.now() + (Number.isFinite(item[0]) ? Math.min(150, Math.max(0, item[0])) : 0));
      const wait = playAt - performance.now();
      const t = setTimeout(() => { waiting.delete(t); hear(m); }, wait);
      waiting.add(t);
    }
  }
  return {
    take(n, list) {
      if (!Array.isArray(list) || !Number.isSafeInteger(n) || n < 1) return;
      if (!next) next = n;
      if (n < next || early.size > 30) return;
      early.set(n, list);
      inOrder();
    },
    stop() { clearInterval(timer); clearTimeout(gap); waiting.forEach(clearTimeout); },
  };
}
