// Turns a VR headset, controllers and body trackers into the same pose description the camera makes (see tracker.js).
// SteamVR's directions: metres, x right, y up, and a device looks along -z. The pose uses screen directions: x right,
// y up, z toward the viewers, and the player faces the viewers.
// Two controllers are enough. Trackers add what they are worn on: hips, chest, elbows, knees and feet.
import * as THREE from '../vendor/three/three.module.js';

const { clamp } = THREE.MathUtils;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);
const r3 = (v) => Math.round(v * 1000) / 1000;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const turned = (yaw) => new THREE.Quaternion().setFromAxisAngle(UP, yaw);
const lookOf = (q) => V3(0, 0, -1).applyQuaternion(q);
const ease = (dt, seconds) => 1 - Math.exp(-dt / seconds);

// Where a player faces. Looking straight up or down, the top of the head tells it instead.
function yawOf(q) {
  const f = lookOf(q);
  if (Math.abs(f.y) > 0.9) f.copy(UP).applyQuaternion(q).multiplyScalar(f.y < 0 ? 1 : -1);
  return Math.atan2(-f.x, -f.z);
}

// Body sizes in metres, for someone whose eyes are 1.6 m high.
const SHOULDERS = 0.36; // between the joints
const ARM = 1.75 * SHOULDERS; // from the shoulder to the end of the hand, as in tracker.js
const UPPER_ARM = 0.29;
const HIPS_UP = 0.85; // how high the hips are
const HIP_SIDE = 0.09;
const ANKLE_UP = 0.08;

export const SPOT_NAMES = { hip: 'hips', chest: 'chest', elbowL: 'left elbow', elbowR: 'right elbow', kneeL: 'left knee', kneeR: 'right knee', footL: 'left foot', footR: 'right foot' };
const SPOT_OF = { waist: 'hip', chest: 'chest', left_elbow: 'elbowL', right_elbow: 'elbowR', left_knee: 'kneeL', right_knee: 'kneeR', left_foot: 'footL', right_foot: 'footR', left_ankle: 'footL', right_ankle: 'footR' };

export function createVr() {
  const settings = { mirror: true, reach: 1, depth: 1, arms: true, follow: 0.6, body: 1, legs: true, twist: false, turn: false };
  let tall = 0; // how high the eyes are while standing (or sitting) up straight
  let fixed = false; // tall comes from calibrating
  let worn = new Map(); // tracker number -> { spot, turn, joint }: how it sits on the body
  let uprightAt = 0;
  let bodyYaw = null; // where the chest faces
  let front = 0; // the direction that faces the viewers
  let turns = 0; // all turning since then, so it can go around more than once
  let base = null; // where the player stands when in the middle
  let under = null; // without a hip tracker: where the hips probably are
  let lastT = 0;
  let last = null; // what was read last, for calibrating
  const sides = [V3(0, 0, 1), V3(0, 0, 1)];
  const hands = [null, null];

  function forget() { worn = new Map(); tall = 0; fixed = false; uprightAt = 0; bodyYaw = null; base = under = null; turns = 0; last = null; }

  // Trackers without a role in SteamVR: judge by where they are on someone who stands up straight.
  function guessSpot(d, head, yaw, taken) {
    const at = d.p.clone().sub(head.p).applyQuaternion(turned(-yaw));
    const high = d.p.y / tall;
    const side = at.x < 0 ? 'L' : 'R';
    const spot = high < 0.17 ? `foot${side}` : high < 0.42 ? `knee${side}` : Math.abs(at.x) > 0.2 ? `elbow${side}` : high < 0.7 ? 'hip' : 'chest';
    return taken.has(spot) ? null : spot;
  }

  // Remember how each tracker is worn, from someone who stands up straight and looks ahead.
  function learn(devices, head, all) {
    const yaw = yawOf(head.q);
    const size = sizeOf();
    const middle = neckOf(head, size);
    if (all) worn = new Map();
    const roles = new Map(devices.filter((d) => d.kind === 3).map((d) => [d, SPOT_OF[d.type.replace(/^.*tracker_/, '')]]));
    const taken = new Set([...worn.values()].map((w) => w.spot));
    for (const spot of roles.values()) if (spot) taken.add(spot);
    for (const [d, role] of roles) {
      if (worn.has(d.id) || /(handed|camera|keyboard|shoulder|wrist)$/.test(d.type)) continue;
      const spot = role || (tall > 1.25 ? guessSpot(d, head, yaw, taken) : null);
      if (!spot) continue;
      taken.add(spot);
      const out = (spot.endsWith('L') ? -1 : 1) * HIP_SIDE * size;
      const joint = spot === 'hip' ? V3(middle.x, HIPS_UP * size, middle.z)
        : spot.startsWith('foot') ? V3(out, 0, 0).applyQuaternion(turned(yaw)).add(V3(middle.x, ANKLE_UP * size, middle.z)) : d.p.clone();
      const back = d.q.clone().invert();
      worn.set(d.id, { spot, turn: back.clone().multiply(turned(yaw)), joint: joint.sub(d.p).applyQuaternion(back) });
    }
  }

  const sizeOf = () => (tall > 1.25 ? clamp(tall / 1.6, 0.75, 1.25) : 1);
  // The middle between the shoulders hangs under the back of the head.
  const neckOf = (head, size, up = UP) => V3(0, -0.08, 0.09).multiplyScalar(size).applyQuaternion(head.q).add(head.p).addScaledVector(up, -0.14 * size);

  // devices: [{ id, kind, hand, used, type, p: [x, y, z], q: [x, y, z, w] }]. Gives a pose, or null while nobody wears the headset.
  function solve(list, t) {
    const devices = list.map((d) => ({ ...d, p: V3(...d.p), q: new THREE.Quaternion(...d.q).normalize() }));
    const head = devices.find((d) => d.kind === 1);
    if (!head || !head.used) { last = null; uprightAt = 0; return null; }
    if (t - lastT > 2000) { bodyYaw = null; base = under = null; hands[0] = hands[1] = null; }
    const dt = clamp((t - lastT) / 1000, 0, 0.1);
    lastT = t;
    last = { devices, head };

    // ---- How tall the player is, and how the trackers are worn, until it is calibrated ----
    if (!fixed) tall += (head.p.y - tall) * (!tall ? 1 : ease(dt, head.p.y > tall ? 0.3 : 60));
    const straight = Math.abs(lookOf(head.q).y) < 0.35 && head.p.y > tall * 0.95;
    if (!straight) uprightAt = 0; else uprightAt ||= t;
    if (straight && t - uprightAt > 1500) learn(devices, head, false);

    const size = sizeOf();
    const spots = {};
    for (const d of devices) {
      const w = worn.get(d.id);
      if (w) spots[w.spot] = { p: d.p, q: d.q.clone().multiply(w.turn), joint: w.joint.clone().applyQuaternion(d.q).add(d.p) };
    }
    const { hip, chest } = spots;

    // ---- Which controller is in which hand ----
    const held = devices.filter((d) => d.kind === 2 && d.used);
    const mine = [held.find((d) => d.hand === 1) || null, held.find((d) => d.hand === 2) || null]; // the player's own [left, right]
    const loose = held.filter((d) => !mine.includes(d) && d.hand < 3);
    const headYaw = yawOf(head.q);
    for (const d of loose) {
      const right = d.p.clone().sub(head.p).applyQuaternion(turned(-headYaw)).x > 0 ? 1 : 0;
      if (!mine[right]) mine[right] = d; else mine[1 - right] ||= d;
    }

    // ---- Where the chest faces: from trackers, or between the head and the hands ----
    let want;
    if (hip || chest) {
      const f = V3();
      for (const s of [hip, chest]) if (s) f.add(V3(0, 0, -1).applyAxisAngle(UP, yawOf(s.q)));
      want = Math.atan2(-f.x, -f.z);
    } else {
      want = headYaw;
      if (mine[0] && mine[1]) {
        const ahead = mine[0].p.clone().add(mine[1].p).multiplyScalar(0.5).sub(neckOf(head, size)).setY(0);
        const off = wrap(Math.atan2(-ahead.x, -ahead.z) - headYaw);
        if (ahead.length() > 0.2 && Math.abs(off) < 1.6) want += off * 0.5;
      }
    }
    if (bodyYaw === null) { bodyYaw = want; if (base === null) front = want; turns = 0; }
    const away = wrap(want - bodyYaw);
    const step = hip || chest ? away : away * ease(dt, Math.abs(away) > 0.6 ? 0.15 : 0.5);
    bodyYaw = wrap(bodyYaw + step);
    turns += step;

    // Without "turn all the way around", the viewers' side slowly comes along, and right away when it gets too far.
    if (!settings.turn) {
      let back = turns * ease(dt, 4);
      if (Math.abs(turns - back) > 0.9) back = turns - Math.sign(turns) * 0.9;
      turns -= back;
      front = wrap(front + back);
    }

    // ---- Into screen directions ----
    const m = settings.mirror ? -1 : 1;
    const facing = settings.turn ? bodyYaw : front; // with turning, the whole avatar turns, and the pose stays as seen from its front
    const toScreen = (v, yaw = facing) => { const a = v.clone().applyQuaternion(turned(-yaw)); return V3(-a.x * m, a.y, -a.z); };
    const quatOf = (q) => { // how something is turned, as the avatar sees it
      const z = toScreen(lookOf(q)), y = toScreen(UP.clone().applyQuaternion(q));
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3().crossVectors(y, z), y, z));
    };

    // ---- Body: it goes from the hips to the neck ----
    const along = hip ? neckOf(head, size, V3()).sub(hip.joint).normalize() : chest ? UP.clone().applyQuaternion(chest.q) : UP;
    const neck = neckOf(head, size, along);
    if (!under) under = neck.clone();
    under.lerp(neck, ease(dt, 0.8));
    const hips = hip ? hip.joint : V3(under.x, 0, under.z);
    if (!base) base = hips.clone();
    const spine = toScreen(hip ? neck.clone().sub(hips) : V3(neck.x - under.x, 0.5 * size, neck.z - under.z));
    const yaw = settings.turn ? 0 : wrap(bodyYaw - front) * m;
    const alongBody = spine.clone().applyQuaternion(turned(-yaw));
    let pitch = Math.atan2(alongBody.z, Math.max(0.05, alongBody.y));
    let roll = Math.atan2(-alongBody.x, Math.hypot(alongBody.y, alongBody.z));
    if (chest && !hip) { const e = new THREE.Euler().setFromQuaternion(quatOf(chest.q), 'YXZ'); pitch = e.x; roll = e.z; }
    if (!hip && !chest) { pitch *= 0.6; roll *= 0.6; }
    const most = hip || chest ? 1.4 : 0.35;

    // Lower hips mean shorter legs, so that the feet stay on the ground.
    const down = hip ? (HIPS_UP * size - hips.y) / (HIPS_UP * size) : (tall - head.p.y) / (HIPS_UP * size) - (1 - Math.cos(pitch)) * 0.6;
    const drop = clamp(down * settings.body, -0.6, 0.85);
    base.lerp(hips, ease(dt, 12)); // walking to another place slowly becomes the middle
    const moved = toScreen(hips.clone().sub(base), front);
    const body = {
      x: clamp((moved.x / (ARM * size)) * settings.follow * 1.5, -3, 3),
      y: Math.abs(drop) < 0.01 ? 0 : -drop,
      yaw: clamp(yaw * settings.body, -1.2, 1.2),
      pitch: clamp(pitch * settings.body, -most, most),
      roll: clamp(roll * settings.body, -most, most),
    };

    // ---- Head, as it is turned on the body ----
    const torso = new THREE.Quaternion().setFromEuler(new THREE.Euler(body.pitch, body.yaw, body.roll, 'YXZ'));
    const e = new THREE.Euler().setFromQuaternion(torso.invert().multiply(quatOf(head.q)), 'YXZ');
    const headPose = { yaw: r3(clamp(e.y, -1.4, 1.4)), pitch: r3(clamp(e.x, -1.2, 1.2)), roll: r3(clamp(e.z, -0.9, 0.9)) };

    // ---- Arms: [screen-left, screen-right] ----
    const own = settings.mirror ? [0, 1] : [1, 0]; // which of the player's own hands that is
    const across = turned(bodyYaw);
    const arms = own.map((o, i) => {
      const c = mine[o];
      if (!settings.arms) { hands[i] = null; return { on: false }; }
      if (!c) { // out of sight for a moment: hold still
        if (hands[i] && t - hands[i].t < 400) return hands[i].pose;
        hands[i] = null;
        return { on: false };
      }
      const shoulder = V3((o ? 1 : -1) * (SHOULDERS / 2) * size, 0, 0).applyQuaternion(across).add(neck);
      const tracked = spots[o ? 'elbowR' : 'elbowL'];
      const elbow = tracked ? tracked.p : bendElbow(shoulder, c.p, size, o ? 1 : -1, across);
      const d = toScreen(c.p.clone().sub(elbow));
      if (d.length() < 0.03) d.set(0, -1, 0); else d.normalize();
      // Which way the front of the arm faces. It carries over and settles toward the viewers, or follows the controller.
      const flat = (v) => v.addScaledVector(d, -v.dot(d));
      const wanted = settings.twist ? flat(toScreen(UP.clone().applyQuaternion(c.q))) : flat(sides[i].clone()).addScaledVector(flat(V3(0, 0, 1)), 0.1);
      if (wanted.length() > 0.05) sides[i].copy(wanted).normalize();
      const far = toScreen(c.p.clone().sub(shoulder)).multiplyScalar(settings.reach / (ARM * size));
      const x = (toScreen(c.p.clone().sub(neck)).x / (SHOULDERS * size)) * settings.reach;
      const pose = { on: true, seen: true, rel: [x, far.y, clamp(far.z * settings.depth, -1.2, 1.2)].map(r3), d: d.toArray().map(r3), s: sides[i].toArray().map(r3) };
      hands[i] = { pose, t };
      return pose;
    });
    const crossed = arms[0].on && arms[1].on && arms[1].rel[0] - arms[0].rel[0] < -0.25;

    // ---- Legs: from the hips to the feet, or else to the knees. up: how much shorter the leg looks ----
    const legs = own.map((o) => {
      const side = o ? 'R' : 'L';
      const foot = spots[`foot${side}`], knee = spots[`knee${side}`];
      if (!settings.legs) return { on: true, d: [0, -1, 0], up: r3(Math.max(0, drop)) };
      const joint = V3((o ? 1 : -1) * HIP_SIDE * size, 0, 0).applyQuaternion(hip ? hip.q : across)
        .add(hip ? hips : V3(under.x, HIPS_UP * size * (1 - drop), under.z));
      if (foot) {
        const leg = toScreen(foot.joint.clone().sub(joint));
        const length = leg.length();
        if (length < 0.05) return { on: true, d: [0, -1, 0], up: 0.85 };
        return { on: true, d: leg.normalize().toArray().map(r3), up: r3(clamp(1 - length / ((HIPS_UP - ANKLE_UP) * size), 0, 0.85)) };
      }
      if (knee && hip) return { on: true, d: toScreen(knee.p.clone().sub(joint)).normalize().toArray().map(r3), up: 0 };
      return { on: true, d: [0, -1, 0], up: r3(Math.max(0, drop)) };
    });

    for (const key in body) body[key] = r3(body[key]);
    return { body, head: headPose, arms, crossed, legs, turn: settings.turn ? r3(turns * m) : 0 };
  }

  // The elbow isn't tracked, but the lengths of both halves of the arm are known. It points down, outward and a little back.
  function bendElbow(shoulder, hand, size, out, across) {
    const upper = UPPER_ARM * size, fore = ARM * size - upper;
    const line = hand.clone().sub(shoulder);
    const long = clamp(line.length(), 0.12 * size, (upper + fore) * 0.999);
    line.normalize();
    const along = (upper * upper - fore * fore + long * long) / (2 * long);
    // Arms differ in length, so one that is nearly stretched counts as straight.
    const bend = Math.sqrt(Math.max(0, upper * upper - along * along)) * (1 - THREE.MathUtils.smoothstep(long / (upper + fore), 0.8, 0.94));
    const way = V3(out * 0.5, -1, 0.35).applyQuaternion(across);
    way.addScaledVector(line, -way.dot(line));
    if (way.length() < 0.05) way.set(out, 0, 0).applyQuaternion(across);
    return shoulder.clone().addScaledVector(line, along).addScaledVector(way.normalize(), bend);
  }

  // The player stands up straight and looks ahead: that is the front, the middle, and how the trackers are worn.
  function calibrate() {
    if (!last) return false;
    tall = last.head.p.y;
    fixed = true;
    learn(last.devices, last.head, true);
    bodyYaw = front = yawOf(last.head.q);
    turns = 0;
    base = under = null;
    return true;
  }

  // What is in use, in words.
  function seen() {
    if (!last) return '';
    const held = last.devices.filter((d) => d.kind === 2 && d.used).length;
    const trackers = last.devices.filter((d) => d.kind === 3);
    const named = trackers.map((d) => SPOT_NAMES[worn.get(d.id)?.spot]).filter(Boolean);
    const rest = trackers.length - named.length;
    return ['Headset', held && `${held} controller${held > 1 ? 's' : ''}`, named.length && `trackers on your ${named.join(', ')}`, rest && `${rest} tracker${rest > 1 ? 's' : ''} not used yet`].filter(Boolean).join(', ');
  }

  return { solve, settings, calibrate, forget, seen };
}
