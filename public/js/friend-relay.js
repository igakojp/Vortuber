// What goes to friends and how it comes out on the other side. Everything is sent right away with the moment it happened,
// and the other side does the same things with the same time in between. So an avatar moves there exactly like on the
// PC it comes from, only a little later.
import { readMessage } from './friend-data.js';

const GAP = 15; // ms between two sendings, at least

// post(at, list): at is the time now, and the list has [ms ago, message]. clock: for tests.
export function createPacker(post, clock = Date.now) {
  let list = [], sentAt = 0, timer = 0;
  function flush() {
    timer = 0;
    const now = clock(), out = list.map(([at, m]) => [now - at, m]);
    list = [];
    sentAt = performance.now();
    post(now, out);
  }
  return {
    add(m) {
      if (m.type === 'pose') list = list.filter(([, x]) => x.type !== 'pose'); // only the newest counts
      if (m.type === 'mouse') {
        const was = list.find(([, x]) => x.type === 'mouse')?.[1];
        if (was) { list = list.filter(([, x]) => x !== was); m = { ...m, move: [was.move[0] + m.move[0], was.move[1] + m.move[1]] }; }
      }
      if (list.length < 60) list.push([clock(), m]);
      timer ||= setTimeout(flush, Math.max(0, GAP - (performance.now() - sentAt)));
    },
    stop() { clearTimeout(timer); list = []; },
  };
}

// hear gets the messages at the right moments. It waits just long enough that the ones that were slow on the way are in time
// too: a steady connection hardly waits. It also gets { type: 'clock', by }: what to add to the time here to get the time
// on the other PC of what is shown now.
const MOST = 250; // ms to wait
export function createUnpacker(hear, clock = Date.now) {
  const line = []; // [when, message], in order
  let seen = []; // [when it came in, how long it took], of the last seconds. The clocks differ, so only the differences count.
  let quickest = 0, hold = 0, heldAt = 0, timer = 0, told = null;
  function play() {
    timer = 0;
    const now = clock() + 0.5;
    while (line.length && line[0][0] <= now) {
      const [, m] = line.shift();
      if (m.type === 'pose' && line.some(([at, x]) => at <= now && x.type === 'pose')) continue; // it's late, and a newer one is there
      hear(m);
    }
    if (line.length) timer = setTimeout(play, Math.max(1, line[0][0] - clock()));
  }
  return {
    take(at, list) {
      if (!Number.isFinite(at) || !Array.isArray(list)) return;
      const now = clock(), took = now - at;
      if (seen.length && Math.abs(took - quickest) > 3000) { seen = []; line.length = 0; } // a clock was changed
      seen = seen.filter(([when]) => when > now - 5000 && when <= now);
      seen.push([now, took]);
      const all = seen.map(([, t]) => t).sort((a, b) => a - b);
      quickest = all[0];
      // Long enough for 19 of 20, and on a bad connection for almost all, or it would stutter. More right away. Less goes slower, a tenth of a second every second, so nobody sees it.
      const slow = (part) => all[Math.floor((all.length - 1) * part)] - quickest;
      const need = Math.min(MOST, slow(slow(0.95) > 50 ? 0.985 : 0.95) + 2);
      hold = need > hold ? hold + (need - hold) * 0.5 : Math.max(need, hold - Math.max(0, now - heldAt) * 0.1);
      heldAt = now;
      const by = -(quickest + hold);
      if (told === null || Math.abs(by - told) > 20) { told = by; hear({ type: 'clock', by }); }
      for (const item of list.slice(0, 64)) {
        const m = Array.isArray(item) ? readMessage(JSON.stringify(item[1]) ?? '') : null;
        if (!m || m.type === 'bye' || line.length > 400) continue;
        const ago = Number.isFinite(item[0]) ? Math.min(150, Math.max(0, item[0])) : 0;
        line.push([Math.max(line.at(-1)?.[0] ?? 0, at - ago - by), m]); // never before the one that came before it
      }
      clearTimeout(timer);
      play();
    },
    stop() { clearTimeout(timer); line.length = 0; },
  };
}