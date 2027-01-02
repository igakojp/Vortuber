// Knows where every joint is going, from how it moved just now. When you move fast, the picture blurs and the body model
// guesses wrong for a few pictures. A joint that suddenly is where it can't have gone keeps moving the way it was going
// until the model agrees with itself about the new place, and then eases over to it.
// It also makes up for the time the tracking takes, so the avatar is less behind you.

// What is followed, and the points that move along with it.
const JOINTS = [[11], [12], [13], [14], [15, 17, 19, 21], [16, 18, 20, 22], [23], [24], [25], [26], [27], [28]];
const SEEN = 0.35; // below this the model doesn't really see it
const LOST = 140; // ms to go on without seeing it
const NEED = 50; // ms that a new place has to make sense, and as much again when it's far off
const SLOW = 70; // ms in which it slows down without being seen
const FASTEST = 0.014; // shoulder widths in a ms, about 5 metres in a second
const EASE = 50; // ms to get over to a new place
const TAKE = 0.5; // how much of the speed of the new place to believe
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (v, a, b) => { const x = clamp((v - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const far = (p, q) => Math.hypot(...p.map((v, j) => v - q[j]));

export function createPredictor() {
  const states = new Map();
  let wide = 0, wideWorld = 0; // the shoulders, in the picture and in metres: everything is measured in these

  // Corrects the points in place. hands: where the hand model saw wrists a moment ago, [[x, y]].
  function clean(img, world, t, aspect, hands = []) {
    const at = (i) => [img[i].x * aspect, img[i].y], inWorld = (i) => [world[i].x, world[i].y, world[i].z];
    const w = Math.max(0.03, far(at(11), at(12))), ww = Math.max(0.15, far(inWorld(11), inWorld(12)));
    wide = wide ? wide + (w - wide) * 0.1 : w;
    wideWorld = wideWorld ? wideWorld + (ww - wideWorld) * 0.1 : ww;
    for (const points of JOINTS) {
      const i = points[0], now = [...at(i).map((v) => v / wide), ...inWorld(i).map((v) => v / wideWorld)], vis = img[i].visibility ?? 1;
      let s = states.get(i);
      if (!s || t - s.t > 400) { states.set(i, { p: now, v: [0, 0, 0, 0, 0], t, seenAt: t, was: 0, how: vis, clearAt: t, sure: vis > 0.6, other: null, off: null, offAt: 0 }); continue; }
      const dt = Math.max(1, t - s.t), slow = Math.exp(-(t - s.seenAt) / SLOW); // it won't go on forever
      const next = s.p.map((v, j) => v + s.v[j] * dt * slow);
      s.t = t;
      // How far off it can be when you speed up or stop as quickly as people do.
      const waited = t - s.seenAt, gone = vis < SEEN && s.sure && t - s.clearAt < LOST;
      const room = 0.18 + Math.min(0.45, 0.18 * (dt / 33) ** 2) + 0.8 * Math.hypot(s.v[0], s.v[1]) * dt + Math.min(2, (0.003 + 1.0 * s.was) * (waited - dt));
      const off = (from) => Math.max(far(now.slice(0, 2), from.slice(0, 2)), far(now.slice(2, 4), from.slice(2, 4)) * 0.8);
      const miss = Math.min(off(next), off(s.p)); // it can also just stop
      let wait = miss > room && waited < LOST * (1 - 0.6 * Math.min(1, s.was / 0.008)) && vis < s.how + 0.2; // a much clearer look counts right away
      if (wait) {
        if (i === 15 || i === 16) wait = !hands.some((h) => far([h[0] * aspect / wide, h[1] / wide], now) < 0.25); // the hand really is there
        const o = s.other;
        // Does the new place move like something real?
        if (o && (o.n < 2 ? far(now, o.p) < 1 : far(now, o.p.map((v, j) => v + o.v[j] * dt)) < 0.5)) { o.v = now.map((v, j) => (v - o.p[j]) / dt); o.p = now; o.n++; } else s.other = { p: now, v: [0, 0, 0, 0, 0], t, n: 1 };
        const need = (vis > 0.85 ? 0.5 : 1) * (NEED + NEED * clamp((miss - room) / 0.5, 0, 1));
        if (s.other.n > 1 && t - s.other.t >= need) wait = false;
      }
      if (wait) {
        s.p = next;
      } else {
        if (waited > dt + 1 || miss > room) { // a new place: ease over to it
          s.off = next.map((v, j) => v - now[j] + (s.off ? s.off[j] * Math.exp(-(t - s.offAt) / EASE) : 0));
          s.offAt = t;
          s.v = (s.other?.n > 2 ? s.other.v : s.v).map((v) => v * TAKE);
        } else {
          const k = 1 - Math.exp(-dt / 45);
          s.v = s.v.map((v, j) => v + ((now[j] - s.p[j]) / dt - v) * k);
          // Depth jumps around the most.
          now[4] = s.p[4] + clamp(now[4] - s.p[4], -0.012 * dt, 0.012 * dt);
        }
        const fast = Math.max(Math.hypot(s.v[0], s.v[1]), Math.hypot(...s.v.slice(2))) / FASTEST;
        if (fast > 1) s.v = s.v.map((v) => v / fast);
        s.p = now;
        s.how = vis;
        s.was = Math.hypot(s.v[0], s.v[1]);
        s.seenAt = t;
        s.other = null;
        if (vis >= SEEN) { s.sure = vis > 0.6 || s.sure; s.clearAt = t; }
      }
      const left = s.off ? Math.exp(-(t - s.offAt) / EASE) : 0;
      if (left < 0.02) s.off = null;
      const out = s.p.map((v, j) => v + (s.off ? s.off[j] * left : 0)), old = [...at(i), ...inWorld(i)];
      const by = out.map((v, j) => v * (j < 2 ? wide : wideWorld) - old[j]);
      for (const n of points) {
        img[n] = { ...img[n], x: img[n].x + by[0] / aspect, y: img[n].y + by[1], visibility: gone ? Math.max(vis, 0.55) : img[n].visibility };
        world[n] = { ...world[n], x: world[n].x + by[2], y: world[n].y + by[3], z: world[n].z + by[4] };
      }
    }
  }

  // The same points, ms later. Small movements are left alone, because those are mostly noise.
  function ahead(img, world, ms, aspect) {
    const img2 = img.slice(), world2 = world.slice();
    for (const points of JOINTS) {
      const s = states.get(points[0]);
      if (!s) continue;
      const k = ms * smooth(Math.hypot(s.v[0], s.v[1]) * 1000, 0.5, 2.5);
      if (k) for (const n of points) {
        img2[n] = { ...img[n], x: img[n].x + (s.v[0] * k * wide) / aspect, y: img[n].y + s.v[1] * k * wide };
        world2[n] = { ...world[n], x: world[n].x + s.v[2] * k * wideWorld, y: world[n].y + s.v[3] * k * wideWorld, z: world[n].z + s.v[4] * k * wideWorld };
      }
    }
    return [img2, world2];
  }
  return { clean, ahead };
}
