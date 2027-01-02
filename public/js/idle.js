// What the avatar does by itself while nobody moves it. The time decides which animation is on, so the app, OBS and
// friends show the same one at the same moment.
import { random } from './glitch.js';

const EVERY = 11000; // ms from one animation to the next. They are shorter, so it stands still for a moment in between.
const soft = (x) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };
const during = (t, from, to, ease = 0.5) => soft((t - from) / ease) * soft((to - t) / ease); // 1 in between, 0 outside
const hop = (t, at, long) => (t > at && t < at + long ? Math.sin(((t - at) / long) * Math.PI) : 0);
const { sin, cos, abs, max, PI } = Math;
const both = (f) => [f(0, -1), f(1, 1)]; // for the arms or legs: which one, and its way to the side. 0 is on the left of the screen
const one = (i, x) => (i ? [null, x] : [x, null]);

// A whole arm, from its shoulder. up: 0 hangs down, 3.1 points up, and less than 0 goes in front of the body.
const arm = (i, up, forward = 0) => ({ on: true, seen: true, straight: true, d: [(i ? 1 : -1) * sin(up), -cos(up), forward], s: [0, 0, 1] });
const leg = (i, side, forward, up = 0) => ({ on: true, up, d: [(i ? 1 : -1) * side, -1, forward] });

// Every animation has a few versions. play gets the seconds since it started, which side it prefers (i, 0 or 1, and w, -1 or 1)
// and a, b: numbers from 0 to 1 that are different every time. desk: it can be done behind the keyboard, arms: and from when
// to when the hands leave it.
const KINDS = [
  [ // stretching
    { long: 5.4, desk: true, arms: [0.2, 4.6], play(t, { a }) { // both arms up
      const e = during(t, 0, 5.2, 1.1), sway = sin(t * 2.1) * (0.04 + 0.1 * a) * e;
      return { body: { y: 0.03 * e, pitch: -0.1 * e, roll: sway }, head: { pitch: -0.3 * e, roll: sway }, arms: both((i) => arm(i, 2.85 * e, 0.1 * e)) };
    } },
    { long: 6.6, desk: true, arms: [0.2, 5.8], play(t, { i, w }) { // one arm after the other
      const first = during(t, 0, 3.2, 0.8), then = during(t, 3, 6.4, 0.8), lean = w * (then - first) * 0.13;
      return { body: { roll: lean }, head: { roll: lean, pitch: -0.18 * (first + then) }, arms: both((k) => arm(k, 2.9 * (k === i ? first : then), 0)) };
    } },
    { long: 5.6, desk: true, arms: [0.2, 4.8], play(t, { w }) { // leans far over to both sides
      const e = during(t, 0, 5.4, 0.9), lean = w * (during(t, 0.7, 2.7, 0.7) - during(t, 2.7, 4.8, 0.7)) * 0.24;
      return { body: { roll: lean, y: 0.02 * e }, head: { roll: lean * 0.6, pitch: -0.1 * e }, arms: both((k) => arm(k, 2.7 * e, 0)) };
    } },
    { long: 4.6, play(t, { a }) { // arms wide and back, chest out
      const e = during(t, 0, 4.4, 1);
      return { body: { pitch: -0.13 * e, y: 0.03 * e }, head: { pitch: -0.25 * e, yaw: (a - 0.5) * 0.3 * e }, arms: both((k) => arm(k, (1.5 + 0.1 * sin(t * 2.5)) * e, -0.45 * e)) };
    } },
  ],
  [ // looking around
    { long: 5.6, desk: true, play(t, { w, a }) { // to one side, then to the other
      const way = w * (during(t, 0.2, 2.5, 0.55) - during(t, 2.6, 5.2, 0.6));
      return { body: { yaw: way * 0.22 }, head: { yaw: way * (0.6 + 0.25 * a), pitch: (0.1 - 0.25 * a) * abs(way), roll: way * 0.05 } };
    } },
    { long: 5.4, desk: true, play(t, { w, a }) { // follows something in the sky
      const e = during(t, 0, 5.2, 0.7), way = w * (0.8 - 1.6 * soft((t - 0.8) / 3.4));
      return { body: { yaw: way * 0.15 * e, pitch: -0.05 * e }, head: { yaw: way * 0.75 * e, pitch: -(0.3 + 0.12 * a + 0.08 * sin(t * 2)) * e } };
    } },
    { long: 4.8, desk: true, play(t, { w }) { // sees something and has to look again
      const way = w * (during(t, 0.2, 1.3, 0.35) * 0.55 + during(t, 2, 4.5, 0.16) * 0.9);
      return { body: { yaw: way * 0.28, x: way * 0.03 }, head: { yaw: way * 0.85, pitch: 0.06 * during(t, 2, 4.5, 0.16), roll: way * 0.08 } };
    } },
    { long: 5.8, desk: true, play(t, { w, a }) { // looks behind itself
      const way = w * during(t, 0.2, 2.9, 0.6), back = -w * 0.35 * during(t, 3.2, 5.4, 0.5);
      return { body: { yaw: way * (0.5 + 0.15 * a) + back * 0.3 }, head: { yaw: way * 0.85 + back, pitch: -0.05 * abs(way) } };
    } },
    { long: 5.6, desk: true, play(t, { w }) { // searches the floor
      const e = during(t, 0, 5.4, 0.6), way = w * sin(t * 1.9);
      return { body: { pitch: 0.1 * e, yaw: 0.18 * way * e }, head: { pitch: 0.38 * e, yaw: 0.5 * way * e, roll: 0.06 * way * e } };
    } },
  ],
  [ // waving
    { long: 4.4, desk: true, arms: [0.1, 3.8], play(t, { i, w, a }) { // with one hand
      const e = during(t, 0, 4.2, 0.7);
      return { body: { roll: w * 0.04 * e }, head: { roll: -w * 0.13 * e, pitch: -0.05 * e }, arms: one(i, arm(i, e * (2.5 + 0.32 * sin(t * (7.5 + 3 * a))), 0.15 * e)) };
    } },
    { long: 4.6, desk: true, arms: [0.1, 4], play(t) { // with both hands
      const e = during(t, 0, 4.4, 0.7), swing = 0.3 * sin(t * 8.5);
      return { body: { y: 0.03 * abs(sin(t * 4.25)) * e }, head: { pitch: -0.1 * e, roll: 0.05 * sin(t * 4.25) * e }, arms: both((k, way) => arm(k, e * (2.6 + way * swing), 0.1 * e)) };
    } },
    { long: 3.2, desk: true, arms: [0.1, 2.7], play(t, { i, w }) { // short and shy
      const e = during(t, 0, 3, 0.5);
      return { body: { roll: -w * 0.03 * e }, head: { roll: w * 0.16 * e, pitch: 0.08 * e }, arms: one(i, arm(i, e * (1.75 + 0.2 * sin(t * 13)), 0.5 * e)) };
    } },
    { long: 5.6, desk: true, arms: [0.1, 4.9], play(t, { i, w }) { // big and slow, to someone far away
      const e = during(t, 0, 5.4, 0.8), swing = sin(t * 4.4);
      return { body: { roll: -w * 0.08 * swing * e, y: 0.03 * e }, head: { pitch: -0.14 * e, roll: -w * 0.06 * swing * e }, arms: one(i, arm(i, e * (2.45 + 0.6 * swing), 0)) };
    } },
  ],
  [ // dancing
    { long: 8, play(t) { // from side to side, one arm up at a time
      const e = during(t, 0, 8, 0.8), b = t * 6.3, beat = sin(b / 2);
      return {
        body: { x: 0.13 * beat * e, y: 0.05 * abs(cos(b / 2)) * e, roll: -0.1 * beat * e, yaw: 0.16 * beat * e }, head: { roll: 0.13 * beat * e, pitch: 0.07 * sin(b) * e },
        arms: both((k, way) => arm(k, e * (1.25 + way * beat * 0.95), 0.35 * e)), legs: both((k, way) => leg(k, (0.06 + 0.1 * max(0, way * beat)) * e, 0, 0.05 * max(0, -way * beat) * e)),
      };
    } },
    { long: 7.4, play(t, { w }) { // both hands in the air
      const e = during(t, 0, 7.2, 0.8), b = t * 7.2, up = abs(sin(b / 2)), lean = w * sin(b / 4);
      return { body: { y: 0.07 * up * e, roll: 0.07 * lean * e }, head: { pitch: (-0.12 + 0.14 * up) * e, roll: 0.1 * lean * e }, arms: both((k) => arm(k, e * (2.35 + 0.4 * up), 0.1 * e)), legs: both((k) => leg(k, 0.09 * e, 0)) };
    } },
    { long: 7.4, play(t) { // the twist
      const e = during(t, 0, 7.2, 0.8), b = sin(t * 6), low = 0.5 + 0.5 * sin(t * 1.5);
      return {
        body: { yaw: 0.42 * b * e, y: -0.02 * low * e, pitch: 0.05 * low * e }, head: { yaw: -0.3 * b * e, roll: 0.06 * b * e },
        arms: both((k, way) => arm(k, 0.55 * e, (0.55 + 0.5 * way * b) * e)), legs: both((k, way) => leg(k, 0.1 * e, 0.12 * way * b * e)),
      };
    } },
    { long: 7.6, play(t, { i, w }) { // points up and down across the body
      const e = during(t, 0, 7.4, 0.8), up = soft(0.5 + 0.9 * sin(t * 4.2)), other = 1 - up;
      return {
        body: { roll: w * 0.1 * (up - other) * e, x: w * 0.07 * (up - other) * e, y: 0.03 * abs(sin(t * 4.2)) * e }, head: { yaw: w * 0.35 * (up - other) * e, pitch: (0.15 * other - 0.2 * up) * e },
        arms: both((k) => (k === i ? arm(k, e * (0.35 + 2.1 * up), 0.3 * other * e) : arm(k, 0.6 * e, 0.1 * e))), legs: both((k) => leg(k, 0.1 * e, 0, k === i ? 0 : 0.05 * up * e)),
      };
    } },
    { long: 7, desk: true, play(t, { a }) { // only the head and shoulders move to the music
      const e = during(t, 0, 6.8, 0.9), b = t * (5 + 2 * a);
      return { body: { roll: 0.05 * sin(b / 2) * e, y: 0.025 * abs(sin(b / 2)) * e }, head: { pitch: (0.06 + 0.13 * max(0, sin(b))) * e, roll: 0.09 * sin(b / 2) * e } };
    } },
  ],
  [ // jumping
    { long: 3.4, desk: true, play(t) { // a few hops
      const y = hop(t, 0.3, 0.55) + hop(t, 1, 0.55) * 1.25 + hop(t, 1.75, 0.5) * 0.6;
      return { body: { y: y * 0.26 }, head: { pitch: -0.12 * y }, legs: both((k) => leg(k, 0.22 * y, 0)), free: both((k) => arm(k, 0.05 + 1.15 * y, 0)) };
    } },
    { long: 5, play(t) { // jumping jacks
      const e = during(t, 0.1, 4.8, 0.3), out = e * (0.5 - 0.5 * cos(t * 7)), up = abs(sin(t * 7));
      return { body: { y: 0.14 * up * e }, head: { pitch: -0.05 * out }, arms: both((k) => arm(k, 0.05 + 2.65 * out, 0)), legs: both((k) => leg(k, 0.32 * out, 0)) };
    } },
    { long: 3.6, play(t, { w }) { // one big jump with a turn
      const y = hop(t, 0.9, 0.85), ready = during(t, 0.2, 1, 0.3), down = during(t, 1.7, 2.5, 0.2);
      return { body: { y: 0.6 * y - 0.04 * (ready + down), pitch: 0.12 * (ready + down) * (1 - y) }, head: { pitch: 0.1 * ready - 0.1 * y }, turn: w * 2 * PI * soft((t - 0.9) / 0.9), arms: both((k) => arm(k, 0.1 + 1.9 * y, -0.5 * ready * (1 - y))), legs: both((k) => leg(k, 0.2 * y, -0.1 * y)) };
    } },
    { long: 4.6, desk: true, play(t, { w }) { // small jumps from side to side
      const e = during(t, 0.1, 4.4, 0.3), b = t * 4.6, x = w * sin(b), y = abs(cos(b));
      return { body: { x: 0.2 * x * e, y: 0.11 * y * e, roll: -0.05 * x * e }, head: { roll: 0.06 * x * e }, legs: both((k) => leg(k, 0.1 * y * e, 0)), free: both((k) => arm(k, (0.35 + 0.35 * y) * e, 0)) };
    } },
  ],
  [ // getting sleepy
    { long: 9, desk: true, play(t, { w, a }) { // nods off and wakes up with a start
      const asleep = soft(t / 5) * (t < 5.7 ? 1 : 0), awake = during(t, 5.7, 8.6, 0.22), look = awake * sin((t - 5.9) * 3.4) * 0.45 * soft((t - 6) / 0.4);
      return { body: { pitch: 0.1 * asleep - 0.05 * awake, y: 0.06 * hop(t, 5.7, 0.35) }, head: { pitch: asleep * (0.52 + 0.06 * sin(t * 2.6)) - 0.14 * awake, roll: w * (0.05 + 0.2 * a) * asleep, yaw: look } };
    } },
    { long: 8.6, desk: true, play(t, { w }) { // drops its head again and again
      const drop = (from, to, far) => far * soft((t - from) / (to - from)) * (t < to + 0.15 ? 1 : soft((to + 0.4 - t) / 0.25)), p = drop(0.2, 2.2, 0.35) + drop(2.9, 4.8, 0.45) + drop(5.5, 7.5, 0.58);
      return { body: { pitch: p * 0.16 }, head: { pitch: p, roll: w * 0.25 * p } };
    } },
    { long: 8.4, desk: true, play(t, { w }) { // falls asleep to the side
      const asleep = soft(t / 4.4) * soft((6.9 - t) / 0.5), shake = during(t, 7, 8.2, 0.2);
      return { body: { roll: w * 0.17 * asleep, x: w * 0.05 * asleep }, head: { roll: w * 0.42 * asleep, pitch: 0.2 * asleep + 0.03 * sin(t * 2.2) * asleep, yaw: 0.22 * sin(t * 17) * shake } };
    } },
    { long: 5.6, desk: true, arms: [0.3, 4.4], play(t, { i, w }) { // yawns, with an arm up
      const e = during(t, 0, 5.2, 1.3);
      return { body: { pitch: -0.08 * e, y: 0.03 * e, roll: -w * 0.05 * e }, head: { pitch: -0.34 * e + 0.15 * hop(t, 4.6, 0.9), roll: -w * 0.1 * e }, arms: one(i, arm(i, 2.8 * e, 0)) };
    } },
  ],
  [ // being bored
    { long: 6.5, play(t, { i, w, a }) { // taps a foot
      const e = during(t, 0, 6.3, 0.6), tap = max(0, sin(t * (9 + 4 * a))), up = during(t, 3.8, 6);
      return { body: { roll: -w * 0.045 * e }, head: { yaw: w * 0.4 * during(t, 0.4, 3.6), pitch: (0.12 - 0.3 * up) * e, roll: 0.1 * up }, legs: one(i, leg(i, 0.12 * e, (0.2 + 0.1 * tap) * e, 0.04 * tap * e)) };
    } },
    { long: 7, play(t, { w }) { // goes from one leg to the other
      const e = during(t, 0, 6.8, 0.7), way = w * sin(t * 1.8);
      return { body: { x: 0.11 * way * e, roll: 0.07 * way * e }, head: { roll: -0.1 * way * e, pitch: -0.08 * e, yaw: 0.2 * sin(t * 0.9) * e }, legs: both((k, side) => leg(k, 0.05 * e, 0, 0.05 * max(0, -side * way) * e)) };
    } },
    { long: 5, play(t, { i, w }) { // kicks a little stone away and looks after it
      const back = during(t, 0.5, 1.4, 0.4), kick = during(t, 1.35, 2.2, 0.16), after = during(t, 1.6, 4.6, 0.5), look = during(t, 0, 1.6, 0.4);
      return { body: { pitch: 0.07 * back - 0.07 * kick }, head: { pitch: 0.36 * look - 0.06 * after, yaw: w * (0.15 * look + 0.5 * after) }, legs: one(i, leg(i, 0.04, -0.4 * back + 0.75 * kick)), arms: both((k) => arm(k, 0.12 + 0.35 * kick, (k === i ? -0.4 : 0.4) * kick)) };
    } },
    { long: 5.6, desk: true, play(t, { w }) { // sighs and shakes its head
      const up = during(t, 0, 1.8, 0.7), down = during(t, 1.7, 5.3, 0.6), shake = during(t, 2.8, 4.8, 0.4);
      return { body: { y: 0.04 * up - 0.03 * down, pitch: -0.04 * up + 0.08 * down }, head: { pitch: -0.15 * up + 0.26 * down, yaw: w * 0.26 * sin(t * 4.5) * shake } };
    } },
  ],
  [ // turning around
    { long: 4.6, play(t, { w }) { // all the way, with small steps
      const e = during(t, 0.1, 4, 0.7), step = (k) => max(0, sin(t * 6 + k * PI)) * e;
      return { body: { y: 0.03 * abs(sin(t * 6)) * e }, turn: w * 2 * PI * soft((t - 0.3) / 3.2), arms: both((k) => arm(k, 1.15 * e, 0)), legs: both((k) => leg(k, 0.05 * e, 0, 0.05 * step(k))) };
    } },
    { long: 3.8, play(t, { w }) { // twice and fast, like on ice
      const e = during(t, 0.1, 3.2, 0.5), fast = during(t, 0.8, 2.6, 0.5);
      return { body: { y: 0.05 * fast }, head: { pitch: -0.06 * e }, turn: w * 4 * PI * soft((t - 0.4) / 2.6), arms: both((k) => arm(k, e * (1.4 + 1.3 * fast), 0)) };
    } },
    { long: 7.4, play(t, { w }) { // shows its back and looks over its shoulder
      const e = during(t, 0.1, 7, 0.7), back = soft((t - 0.3) / 1.6), look = during(t, 2.1, 4.6, 0.5), step = (k) => max(0, sin(t * 6 + k * PI)) * (1 - during(t, 1.9, 4.8, 0.3)) * e;
      return { body: { yaw: w * 0.25 * look }, head: { yaw: w * 0.95 * look, pitch: -0.05 * look }, turn: w * PI * (back + soft((t - 4.9) / 1.6)), arms: both((k) => arm(k, 0.3 * e, 0)), legs: both((k) => leg(k, 0.04 * e, 0, 0.05 * step(k))) };
    } },
  ],
  [ // moving on the spot
    { long: 6.6, play(t) { // rocks back and forth with swinging arms
      const e = during(t, 0, 6.4, 0.8), way = sin(t * 3);
      return { body: { pitch: 0.06 * way * e, y: 0.02 * abs(way) * e }, head: { pitch: -0.07 * way * e }, arms: both((k) => arm(k, 0.1, -0.55 * way * e)) };
    } },
    { long: 6.4, play(t) { // marches
      const e = during(t, 0, 6.2, 0.6), b = sin(t * 6);
      return { body: { y: 0.04 * abs(b) * e, roll: 0.03 * b * e }, head: { pitch: -0.06 * e }, arms: both((k, way) => arm(k, 0.1, 0.75 * way * b * e)), legs: both((k, way) => leg(k, 0.03, 0.35 * max(0, -way * b) * e, 0.13 * max(0, -way * b) * e)) };
    } },
    { long: 5.6, play(t, { a }) { // swings its arms in circles
      const e = during(t, 0, 5.4, 0.7), b = t * (4 + 2 * a);
      return { body: { y: 0.02 * sin(b) * e }, head: { pitch: -0.05 * e }, arms: both((k) => arm(k, e * (1.5 + 0.45 * sin(b)), 0.45 * cos(b) * e)) };
    } },
    { long: 6, play(t, { w }) { // turns its upper body, and the arms fly along
      const e = during(t, 0, 5.8, 0.8), way = w * sin(t * 3.2);
      return { body: { yaw: 0.55 * way * e }, head: { yaw: 0.2 * way * e }, arms: both((k, side) => arm(k, (0.45 + 0.25 * abs(way)) * e, side * way * 0.7 * e)) };
    } },
  ],
  [ // cheering
    { long: 4.4, desk: true, arms: [0.1, 3.8], play(t, { i }) { // a fist in the air
      const e = during(t, 0, 4.2, 0.5), up = 0.5 + 0.5 * sin(t * 8);
      return { body: { y: 0.05 * up * e }, head: { pitch: -0.14 * e }, arms: one(i, arm(i, e * (1.9 + 1.05 * up), 0.15 * e)) };
    } },
    { long: 4.4, play(t) { // claps
      const e = during(t, 0, 4.2, 0.6), open = abs(sin(t * 7));
      return { body: { y: 0.02 * open * e }, head: { pitch: -0.06 * e, roll: 0.05 * sin(t * 3.5) * e }, arms: both((k) => arm(k, e * (-0.62 + 0.75 * open), 1.5 * e)) };
    } },
    { long: 4.2, play(t) { // jumps with both arms up
      const e = during(t, 0, 4, 0.5), y = abs(sin(t * 5.5)) * e;
      return { body: { y: 0.2 * y }, head: { pitch: -0.16 * e }, arms: both((k) => arm(k, e * (2.3 + 0.45 * y), 0.05)), legs: both((k) => leg(k, 0.16 * y, 0)) };
    } },
  ],
  [ // greeting the viewers
    { long: 4.4, play(t, { i }) { // bows
      const e = during(t, 0.2, 4, 1);
      return { body: { pitch: 0.55 * e }, head: { pitch: 0.28 * e }, arms: both((k) => (k === i ? arm(k, 0.5 * e, 0.5 * e) : arm(k, 0.15 * e, -0.35 * e))) };
    } },
    { long: 4, desk: true, arms: [0.1, 3.4], play(t, { i, w }) { // points at them
      const e = during(t, 0, 3.8, 0.4), poke = 0.12 * hop(t, 1, 0.35) + 0.12 * hop(t, 1.5, 0.35);
      return { body: { yaw: -w * 0.12 * e, pitch: 0.06 * e + poke * 0.3 }, head: { pitch: 0.05 * e + poke, roll: -w * 0.1 * e }, arms: one(i, arm(i, 1.15 * e, (1.3 + poke) * e)) };
    } },
    { long: 4.6, desk: true, play(t, { w }) { // nods and tilts its head
      const nod = during(t, 0.2, 2, 0.3), tilt = during(t, 2.2, 4.4, 0.45);
      return { body: { roll: w * 0.04 * tilt }, head: { pitch: 0.17 * (0.5 + 0.5 * sin(t * 7)) * nod - 0.05 * tilt, roll: w * 0.27 * tilt } };
    } },
  ],
];

// Every animation comes once before one comes again, and then it's another version of it.
const DESK = KINDS.map((list) => list.filter((x) => x.desk)).filter((list) => list.length);
function animationAt(n, seed, kinds) {
  const mix = (round) => {
    const next = random(seed * 7919 + round * 104729), list = [...kinds.keys()];
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  };
  const round = Math.floor(n / kinds.length), list = mix(round);
  if (list[0] === mix(round - 1).at(-1)) [list[0], list[1]] = [list[1], list[0]]; // not the same one twice in a row
  const kind = list[n % kinds.length], versions = kinds[kind];
  return versions[(round + kind * 3 + seed) % versions.length];
}

// now: the time in ms. usedAt: when someone last moved it. seed: whose avatar it is. atDesk: the keyboard is on.
// Gives a pose, or null. An animation never starts halfway, or right after you stopped.
const WAIT = 5000;
const grow = (o, by) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, v * by]));
export function idlePose(now, { usedAt, seed = 0, atDesk = false }) {
  const n = Math.floor(now / EVERY);
  if (n * EVERY - usedAt < WAIT) return null;
  const it = animationAt(n, seed, atDesk ? DESK : KINDS), next = random(seed + n * 31);
  const i = next() < 0.5 ? 0 : 1, a = next(), b = next(), size = 0.85 + 0.3 * b;
  const t = ((now - n * EVERY) / 1000) * (0.9 + 0.25 * next()); // a little faster or slower every time
  if (t > it.long) return null;
  const p = it.play(t, { i, w: i ? 1 : -1, a, b });
  const arms = atDesk ? (it.arms && t > it.arms[0] && t < it.arms[1] ? p.arms : null) : p.arms || p.free;
  return {
    body: { x: 0, y: 0, roll: 0, pitch: 0, yaw: 0, ...grow(p.body, size) }, head: { yaw: 0, pitch: 0, roll: 0, ...grow(p.head, size) },
    arms: arms || null, legs: p.legs || null, turn: p.turn || 0,
  };
}
