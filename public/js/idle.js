// What the avatar does by itself while nobody moves it. The time decides which animation is on, so the app, OBS and
// friends show the same one at the same moment.
import { random } from './glitch.js';

const EVERY = 11000; // ms from one animation to the next. They are shorter, so it stands still for a moment in between.
const soft = (x) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };
const during = (t, from, to, ease = 0.5) => soft((t - from) / ease) * soft((to - t) / ease); // 1 in between, 0 outside
const hop = (t, at, long) => (t > at && t < at + long ? Math.sin(((t - at) / long) * Math.PI) : 0);

// A whole arm, from its shoulder. i: 0 is on the left of the screen. up: 0 hangs down, 3.1 points up.
const arm = (i, up, forward = 0) => ({ on: true, seen: true, straight: true, d: [(i ? 1 : -1) * Math.sin(up), -Math.cos(up), forward], s: [0, 0, 1] });
const leg = (i, side, forward, up = 0) => ({ on: true, up, d: [(i ? 1 : -1) * side, -1, forward] });

// Each one gets the seconds since it started and which side it prefers, 0 or 1. desk: it can be done behind the keyboard,
// arms: and from when to when the hands leave it.
const KINDS = [
  { long: 5.4, desk: true, arms: [0.2, 4.6], play(t) { // stretches
    const e = during(t, 0, 5.2, 1.1), sway = Math.sin(t * 2.1) * 0.09 * e;
    return { body: { y: 0.03 * e, pitch: -0.1 * e, roll: sway }, head: { pitch: -0.3 * e, roll: sway }, arms: [0, 1].map((i) => arm(i, 2.85 * e, 0.1 * e)) };
  } },
  { long: 5.6, desk: true, play(t, side) { // looks around
    const way = (side ? 1 : -1) * (during(t, 0.2, 2.5, 0.55) - during(t, 2.6, 5.2, 0.6));
    return { body: { yaw: way * 0.22 }, head: { yaw: way * 0.72, pitch: -0.08 * Math.abs(way), roll: way * 0.05 } };
  } },
  { long: 4.4, desk: true, arms: [0.1, 3.8], play(t, side) { // waves
    const e = during(t, 0, 4.2, 0.7), arms = [null, null];
    arms[side] = arm(side, e * (2.5 + 0.32 * Math.sin(t * 9)), 0.15 * e);
    return { body: { roll: (side ? 1 : -1) * 0.04 * e }, head: { roll: (side ? -1 : 1) * 0.13 * e, pitch: -0.05 * e }, arms };
  } },
  { long: 8, play(t) { // dances
    const e = during(t, 0, 8, 0.8), b = t * 6.3, beat = Math.sin(b / 2);
    return {
      body: { x: 0.13 * beat * e, y: 0.05 * Math.abs(Math.cos(b / 2)) * e, roll: -0.1 * beat * e, yaw: 0.16 * beat * e },
      head: { roll: 0.13 * beat * e, pitch: 0.07 * Math.sin(b) * e },
      arms: [0, 1].map((i) => arm(i, e * (1.25 + (i ? 1 : -1) * beat * 0.95), 0.35 * e)),
      legs: [0, 1].map((i) => leg(i, (0.06 + 0.1 * Math.max(0, (i ? 1 : -1) * beat)) * e, 0, 0.05 * Math.max(0, (i ? -1 : 1) * beat) * e)),
    };
  } },
  { long: 3.4, desk: true, play(t) { // hops
    const y = hop(t, 0.3, 0.55) + hop(t, 1, 0.55) * 1.25 + hop(t, 1.75, 0.5) * 0.6;
    return { body: { y: y * 0.26 }, head: { pitch: -0.12 * y }, legs: [0, 1].map((i) => leg(i, 0.22 * y, 0)), free: [0, 1].map((i) => arm(i, 0.05 + 1.15 * y, 0)) };
  } },
  { long: 9, desk: true, play(t, side) { // nods off and wakes up again
    const asleep = soft(t / 5) * (t < 5.7 ? 1 : 0), awake = during(t, 5.7, 8.6, 0.22);
    const look = awake * Math.sin((t - 5.9) * 3.4) * 0.45 * soft((t - 6) / 0.4);
    return {
      body: { pitch: 0.1 * asleep - 0.05 * awake, y: 0.06 * hop(t, 5.7, 0.35) },
      head: { pitch: asleep * (0.52 + 0.06 * Math.sin(t * 2.6)) - 0.14 * awake, roll: (side ? 1 : -1) * 0.16 * asleep, yaw: look },
    };
  } },
  { long: 6.5, play(t, side) { // gets bored and taps a foot
    const e = during(t, 0, 6.3, 0.6), tap = Math.max(0, Math.sin(t * 11)), legs = [null, null], way = side ? 1 : -1;
    legs[side] = leg(side, 0.12 * e, (0.2 + 0.1 * tap) * e, 0.04 * tap * e);
    const up = during(t, 3.8, 6);
    return { body: { roll: way * -0.045 * e }, head: { yaw: way * 0.4 * during(t, 0.4, 3.6), pitch: (0.12 - 0.3 * up) * e, roll: 0.1 * up }, legs };
  } },
  { long: 4.6, play(t, side) { // turns all the way around
    const e = during(t, 0.1, 4, 0.7), step = (i) => Math.max(0, Math.sin(t * 6 + i * Math.PI)) * e;
    return {
      body: { y: 0.03 * Math.abs(Math.sin(t * 6)) * e }, turn: (side ? 1 : -1) * 2 * Math.PI * soft((t - 0.3) / 3.2),
      arms: [0, 1].map((i) => arm(i, 1.15 * e, 0)), legs: [0, 1].map((i) => leg(i, 0.05 * e, 0, 0.05 * step(i))),
    };
  } },
  { long: 6.6, play(t) { // rocks back and forth with swinging arms
    const e = during(t, 0, 6.4, 0.8), way = Math.sin(t * 3);
    return { body: { pitch: 0.06 * way * e, y: 0.02 * Math.abs(way) * e }, head: { pitch: -0.07 * way * e }, arms: [0, 1].map((i) => arm(i, 0.1, -0.55 * way * e)) };
  } },
];

// Every animation comes once before one comes again.
function kindAt(n, seed, kinds) {
  const mix = (round) => {
    const next = random(seed * 7919 + round * 104729), list = [...kinds];
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  };
  return mix(Math.floor(n / kinds.length))[n % kinds.length];
}

// now: the time in ms. usedAt: when someone last moved it. seed: whose avatar it is. atDesk: the keyboard is on.
// Gives a pose, or null. An animation never starts halfway, or right after you stopped.
const WAIT = 5000;
export function idlePose(now, { usedAt, seed = 0, atDesk = false }) {
  const n = Math.floor(now / EVERY), t = (now - n * EVERY) / 1000;
  if (n * EVERY - usedAt < WAIT) return null;
  const kind = kindAt(n, seed, atDesk ? KINDS.filter((k) => k.desk) : KINDS);
  if (t > kind.long) return null;
  const p = kind.play(t, random(seed + n * 31)() < 0.5 ? 0 : 1);
  const arms = atDesk ? (kind.arms && t > kind.arms[0] && t < kind.arms[1] ? p.arms : null) : p.arms || p.free;
  return {
    body: { x: 0, y: 0, roll: 0, pitch: 0, yaw: 0, ...p.body }, head: { yaw: 0, pitch: 0, roll: 0, ...p.head },
    arms: arms || null, legs: p.legs || null, turn: p.turn || 0,
  };
}
