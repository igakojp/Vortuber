// Turns MediaPipe results into an avatar pose.
//
// Avatar space (three.js): +x = the avatar's own left, +y = up,
// +z = towards the viewer. Every limb hangs along -y at rest.
// The avatar is R6-style: head, torso, and four rigid limbs that turn at the
// shoulders and hips, like classic R6 animations.
//
// Output pose (all rotations are quaternions [x, y, z, w]):
//   head:  head rotation in avatar space
//   torso: torso rotation in avatar space
//   arms.l / arms.r: whole arm, relative to the torso (R6: arms do not bend)
//   legs.l / legs.r: whole leg, relative to the hips  (R6: legs do not bend)
//   face:  { blinkL, blinkR, mouth, smile, browL, browR, lookX, lookY }  (0..1 / -1..1)
//   tracked: { face, body, armL, armR, legL, legR }

import { Quaternion, Vector3, Matrix4 } from 'three';

const DOWN = new Vector3(0, -1, 0);
const IDENTITY = [0, 0, 0, 1];

// MediaPipe pose landmark indices
export const P = {
  nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lPinky: 17, rPinky: 18, lIndex: 19, rIndex: 20, lHip: 23, rHip: 24,
  lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
};
// Pairs swapped by mirror mode (indices 1..32 come in left/right pairs)
const POSE_PAIRS = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16],
  [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]];

const VIS = 0.5; // minimum landmark visibility

const tmpM = new Matrix4();
const qa = new Quaternion();
const qb = new Quaternion();

function vec(lm) { return new Vector3(lm.x, -lm.y, -lm.z); }
function visible(lms, ...idx) { return idx.every((i) => (lms[i]?.visibility ?? 1) >= VIS); }
function arr(q) { return [q.x, q.y, q.z, q.w]; }
function quatFromBasis(x, y) {
  // Builds a rotation whose x/y axes match the given directions (orthonormalised).
  const xx = x.clone().normalize();
  const zz = new Vector3().crossVectors(xx, y).normalize();
  const yy = new Vector3().crossVectors(zz, xx).normalize();
  tmpM.makeBasis(xx, yy, zz);
  return new Quaternion().setFromRotationMatrix(tmpM);
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Mirrors pose world landmarks: flips x and swaps left/right. */
export function mirrorPoseLandmarks(lms) {
  const out = lms.map((l) => ({ ...l, x: -l.x }));
  for (const [a, b] of POSE_PAIRS) {
    if (a < out.length && b < out.length) [out[a], out[b]] = [out[b], out[a]];
  }
  return out;
}

/** Head rotation from normalised face landmarks (needs the video size for aspect). */
export function solveHead(faceLms, width, height, mirror) {
  const p = (i) => new Vector3(
    (mirror ? 1 - faceLms[i].x : faceLms[i].x) * width,
    -faceLms[i].y * height,
    -faceLms[i].z * width,
  );
  // 33 = right eye outer corner, 263 = left eye outer corner, 10 = forehead, 152 = chin
  let right = p(33), left = p(263);
  if (mirror) [right, left] = [left, right];
  const xAxis = left.sub(right);
  const yAxis = p(10).sub(p(152));
  return quatFromBasis(xAxis, yAxis);
}

/** Torso rotation from pose world landmarks. */
export function solveTorso(lms) {
  const ls = vec(lms[P.lShoulder]), rs = vec(lms[P.rShoulder]);
  const xAxis = ls.clone().sub(rs);
  let up = new Vector3(0, 1, 0);
  if (visible(lms, P.lHip, P.rHip)) {
    const midS = ls.clone().add(rs).multiplyScalar(0.5);
    const midH = vec(lms[P.lHip]).add(vec(lms[P.rHip])).multiplyScalar(0.5);
    up = midS.sub(midH);
  }
  return quatFromBasis(xAxis, up);
}

/**
 * R6-style limb: one rigid block that turns at the shoulder or hip, aimed from the
 * joint (a) to the end of the limb (c: wrist or ankle). If the end is hidden, the
 * middle point (b: elbow or knee) is used instead. Returns a quaternion or null.
 */
export function solveLimb(lms, a, b, c, parentInv, opts, handIdx) {
  if (!visible(lms, a)) return null;
  const end = visible(lms, c) ? c : visible(lms, b) ? b : -1;
  if (end < 0) return null;
  const dir = vec(lms[end]).sub(vec(lms[a])).normalize().applyQuaternion(parentInv);
  const q = new Quaternion().setFromUnitVectors(DOWN, dir);

  // Wrist rotation: twist the whole arm by the angle of the index->pinky line.
  if (opts.wrists && handIdx && end === c && visible(lms, handIdx[0], handIdx[1])) {
    const across = vec(lms[handIdx[0]]).sub(vec(lms[handIdx[1]]))
      .applyQuaternion(parentInv).applyQuaternion(q.clone().invert());
    across.y = 0;
    if (across.lengthSq() > 1e-8) {
      const angle = clamp(Math.atan2(across.x, across.z), -1.6, 1.6);
      q.multiply(qa.setFromAxisAngle(new Vector3(0, 1, 0), angle));
    }
  }
  return q;
}

function bs(categories) {
  const m = {};
  for (const c of categories || []) m[c.categoryName] = c.score;
  return (k) => m[k] ?? 0;
}

/** Face values from MediaPipe blendshapes. */
export function solveFace(categories, mirror) {
  const g = bs(categories);
  let blinkL = g('eyeBlinkLeft'), blinkR = g('eyeBlinkRight');
  let browL = clamp(g('browOuterUpLeft') + g('browInnerUp') * 0.5 - g('browDownLeft'), -1, 1);
  let browR = clamp(g('browOuterUpRight') + g('browInnerUp') * 0.5 - g('browDownRight'), -1, 1);
  // +x is the avatar's left. Left eye looking "out" and right eye looking "in" both point there.
  let lookX = ((g('eyeLookOutLeft') - g('eyeLookInLeft')) + (g('eyeLookInRight') - g('eyeLookOutRight'))) / 2;
  const lookY = (g('eyeLookUpLeft') + g('eyeLookUpRight') - g('eyeLookDownLeft') - g('eyeLookDownRight')) / 2;
  if (mirror) {
    [blinkL, blinkR] = [blinkR, blinkL];
    [browL, browR] = [browR, browL];
    lookX = -lookX;
  }
  return {
    blinkL, blinkR, browL, browR,
    lookX: clamp(lookX * 1.5, -1, 1),
    lookY: clamp(lookY * 1.5, -1, 1),
    mouth: clamp(g('jawOpen') * 1.6, 0, 1),
    smile: clamp((g('mouthSmileLeft') + g('mouthSmileRight')) / 2 * 1.3, 0, 1),
  };
}

/**
 * Full solve.
 * @param {object} input { face: FaceLandmarkerResult|null, pose: PoseLandmarkerResult|null, width, height }
 * @param {object} opts  { mirror, wrists, fullBody, calibration }
 */
export function solve(input, opts) {
  const out = emptyPose();
  const cal = opts.calibration;

  // --- body ---
  const world = input.pose?.worldLandmarks?.[0];
  const norm = input.pose?.landmarks?.[0];
  if (world && norm && visible(norm, P.lShoulder, P.rShoulder)) {
    // Copy visibility from image landmarks (more reliable) onto world landmarks.
    let lms = world.map((l, i) => ({ ...l, visibility: norm[i]?.visibility ?? 0 }));
    if (opts.mirror) lms = mirrorPoseLandmarks(lms);

    const torso = solveTorso(lms);
    if (cal?.torso) torso.premultiply(qb.fromArray(cal.torso).invert());
    out.torso = arr(torso);
    out.tracked.body = true;

    const torsoInv = solveTorso(lms).invert(); // raw frame: arms relative to the real body
    const armL = solveLimb(lms, P.lShoulder, P.lElbow, P.lWrist, torsoInv, opts, [P.lIndex, P.lPinky]);
    const armR = solveLimb(lms, P.rShoulder, P.rElbow, P.rWrist, torsoInv, opts, [P.rIndex, P.rPinky]);
    if (armL) { out.arms.l = arr(armL); out.tracked.armL = true; }
    if (armR) { out.arms.r = arr(armR); out.tracked.armR = true; }

    if (opts.fullBody) {
      const id = new Quaternion();
      const legL = solveLimb(lms, P.lHip, P.lKnee, P.lAnkle, id, opts, null);
      const legR = solveLimb(lms, P.rHip, P.rKnee, P.rAnkle, id, opts, null);
      if (legL) { out.legs.l = arr(legL); out.tracked.legL = true; }
      if (legR) { out.legs.r = arr(legR); out.tracked.legR = true; }
    }
  }

  // --- face ---
  const faceLms = input.face?.faceLandmarks?.[0];
  if (faceLms && faceLms.length > 263) {
    const head = solveHead(faceLms, input.width, input.height, opts.mirror);
    if (cal?.head) head.premultiply(qb.fromArray(cal.head).invert());
    out.head = arr(head);
    out.face = solveFace(input.face.faceBlendshapes?.[0]?.categories, opts.mirror);
    out.tracked.face = true;
  }
  return out;
}

/** Raw (uncalibrated) head and torso, used by the "Calibrate" button. */
export function solveNeutral(input, mirror) {
  const res = {};
  const world = input.pose?.worldLandmarks?.[0];
  if (world) res.torso = arr(solveTorso(mirror ? mirrorPoseLandmarks(world) : world));
  const faceLms = input.face?.faceLandmarks?.[0];
  if (faceLms) res.head = arr(solveHead(faceLms, input.width, input.height, mirror));
  return res;
}

export function emptyPose() {
  return {
    head: [...IDENTITY],
    torso: [...IDENTITY],
    arms: { l: [...IDENTITY], r: [...IDENTITY] },
    legs: { l: [...IDENTITY], r: [...IDENTITY] },
    face: { blinkL: 0, blinkR: 0, mouth: 0, smile: 0, browL: 0, browR: 0, lookX: 0, lookY: 0 },
    tracked: { face: false, body: false, armL: false, armR: false, legL: false, legR: false },
  };
}

// ---------------------------------------------------------------------------
// Smoothing: exponential filter with a time constant set by the slider.
// ---------------------------------------------------------------------------

export class Smoother {
  constructor() { this.state = null; }

  /** amount: 0..1 slider; dt: seconds since last frame. Untracked parts keep their last value. */
  update(pose, amount, dt) {
    if (!this.state) { this.state = structuredClone(pose); return this.state; }
    const tau = amount * 0.25;              // seconds
    const a = tau <= 0 ? 1 : 1 - Math.exp(-dt / tau);
    const aFast = tau <= 0 ? 1 : 1 - Math.exp(-dt / (tau * 0.3)); // blinks and mouth
    const s = this.state;
    const slerp = (dst, src) => {
      qa.fromArray(dst); qb.fromArray(src);
      if (qa.dot(qb) < 0) { qb.x = -qb.x; qb.y = -qb.y; qb.z = -qb.z; qb.w = -qb.w; }
      qa.slerp(qb, a);
      dst[0] = qa.x; dst[1] = qa.y; dst[2] = qa.z; dst[3] = qa.w;
    };
    const t = pose.tracked;
    if (t.face) {
      slerp(s.head, pose.head);
      for (const k of Object.keys(s.face)) {
        if (k === 'mouth') continue;
        const f = k.startsWith('blink') ? aFast : a;
        s.face[k] += (pose.face[k] - s.face[k]) * f;
      }
    }
    // The mouth can also come from the microphone, so it is always followed.
    s.face.mouth += (pose.face.mouth - s.face.mouth) * aFast;
    if (t.body) slerp(s.torso, pose.torso);
    for (const side of ['l', 'r']) {
      const key = side === 'l' ? 'L' : 'R';
      if (t['arm' + key]) slerp(s.arms[side], pose.arms[side]);
      if (t['leg' + key]) slerp(s.legs[side], pose.legs[side]);
    }
    s.tracked = { ...t };
    return s;
  }

  reset() { this.state = null; }
}

/** Rounds every number so pose messages stay small. */
export function compactPose(pose) {
  return JSON.parse(JSON.stringify(pose, (k, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)));
}
