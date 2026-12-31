// Full-body capture with MediaPipe, turned into a small pose description the avatar understands.
//  - Pose Landmarker (lite / full / heavy): body, shoulders, elbows, rough hands, rough head
//  - Hand Landmarker: 21 points per hand -> palm direction, wrist twist, precise hand position
//  - Face Landmarker: accurate 3D head rotation
// The model files are served (and kept on disk) by the local server under /mp/.
// Directions are in screen axes: x right, y up, z toward the camera. Arm positions are in "arm lengths".
const LIB = '/mp/lib';
const MODEL = '/mp/models';
const POSE_MODELS = {
  lite: `${MODEL}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
  full: `${MODEL}/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
  heavy: `${MODEL}/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`,
};
const HAND_MODEL = `${MODEL}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`;
const FACE_MODEL = `${MODEL}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`;

// Pose landmark numbers (the person's own left/right).
const NOSE = 0, L_EYE = 2, R_EYE = 5, L_EAR = 7, R_EAR = 8;
const L = { shoulder: 11, elbow: 13, wrist: 15, pinky: 17, index: 19 };
const R = { shoulder: 12, elbow: 14, wrist: 16, pinky: 18, index: 20 };

// One Euro filter: smooth when still, quick when moving.
class OneEuro {
  constructor(minCutoff, beta) { this.minCutoff = minCutoff; this.beta = beta; this.x = null; this.dx = 0; this.t = 0; }
  static alpha(cutoff, dt) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }
  filter(x, t) {
    if (this.x == null || t - this.t > 500) { this.x = x; this.t = t; this.dx = 0; return x; }
    const dt = Math.max(1e-3, (t - this.t) / 1000);
    this.t = t;
    const dx = (x - this.x) / dt;
    this.dx += OneEuro.alpha(1, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (x - this.x);
    return this.x;
  }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const avg = (...ps) => ps.reduce((s, p) => [s[0] + p[0] / ps.length, s[1] + p[1] / ps.length, s[2] + p[2] / ps.length], [0, 0, 0]);
const r3 = (v) => Math.round(v * 1000) / 1000;

export async function createTracker({ quality = 'heavy', hands = true, face = true, onStatus = () => {} } = {}) {
  onStatus('Loading the tracking library…');
  const vision = await import(`${LIB}/vision_bundle.mjs`);
  const fileset = await vision.FilesetResolver.forVisionTasks(`${LIB}/wasm`);
  async function make(Task, modelAssetPath, opts) {
    try { return await Task.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate: 'GPU' }, runningMode: 'VIDEO', ...opts }); }
    catch { return Task.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate: 'CPU' }, runningMode: 'VIDEO', ...opts }); }
  }
  onStatus('Loading the body model…');
  const pose = await make(vision.PoseLandmarker, POSE_MODELS[quality] || POSE_MODELS.heavy, {
    numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  onStatus('Loading the hand model…');
  const hand = hands ? await make(vision.HandLandmarker, HAND_MODEL, {
    numHands: 2, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  }) : null;
  onStatus('Loading the face model…');
  const faceLm = face ? await make(vision.FaceLandmarker, FACE_MODEL, {
    numFaces: 1, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: true,
    minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  }) : null;

  const settings = { mirror: true, reach: 1.0, follow: 0.6, twist: true, depth: 1.0, smoothing: 0.5, hands: !!hand, face: !!faceLm };
  const calib = loadCalib();
  const filters = new Map();
  let swImg = null;
  let lastResult = null;
  let lastT = -1;

  function filt(key, val, t, beta = 6) {
    let f = filters.get(key);
    const minCutoff = 4 + (0.4 - 4) * clamp(settings.smoothing, 0, 1);
    if (!f) { f = new OneEuro(minCutoff, beta); filters.set(key, f); }
    f.minCutoff = minCutoff;
    return f.filter(val, t);
  }

  function detect(video, now = performance.now()) {
    if (!video.videoWidth || video.readyState < 2) return null;
    if (now <= lastT) now = lastT + 1;
    lastT = now;
    const pr = pose.detectForVideo(video, now);
    const hr = hand && settings.hands ? hand.detectForVideo(video, now) : null;
    const fr = faceLm && settings.face ? faceLm.detectForVideo(video, now) : null;
    const img = pr.landmarks && pr.landmarks[0];
    const world = pr.worldLandmarks && pr.worldLandmarks[0];
    if (!img || !world) { lastResult = null; return null; }
    const aspect = video.videoWidth / video.videoHeight;
    const handList = hr && hr.landmarks ? hr.landmarks.map((lm, i) => ({ img: lm, world: hr.worldLandmarks[i] })) : [];
    const faceData = fr && fr.faceLandmarks && fr.faceLandmarks.length ? {
      img: fr.faceLandmarks[0],
      matrix: fr.facialTransformationMatrixes && fr.facialTransformationMatrixes[0] ? fr.facialTransformationMatrixes[0].data : null,
    } : null;
    const result = solve(img, world, handList, faceData, aspect, now);
    lastResult = { pose: result, landmarks: img, hands: handList.map((h) => h.img), face: faceData && faceData.img };
    return lastResult;
  }

  function solve(img, world, handList, faceData, aspect, t) {
    const mirror = settings.mirror;
    const m = mirror ? -1 : 1;
    // Picture points: aspect-correct, mirrored, y up. World points: metres, mirrored, y up, z toward camera.
    const toPic = (p) => [(mirror ? 1 - p.x : p.x) * aspect, -p.y, 0];
    const toWorld = (p) => [p.x * m, -p.y, -p.z];
    const P = (i) => { const v = toPic(img[i]); return [filt(`px${i}`, v[0], t), filt(`py${i}`, v[1], t), 0]; };
    const W = (i) => { const v = toWorld(world[i]); return [filt(`wx${i}`, v[0], t), filt(`wy${i}`, v[1], t), filt(`wz${i}`, v[2], t)]; };
    const vis = (i) => (img[i].visibility ?? 1);

    // Screen-left person side: with the mirror on, that's the person's own left.
    const sides = mirror ? [L, R] : [R, L];
    const shL = P(sides[0].shoulder), shR = P(sides[1].shoulder);
    const wsL = W(sides[0].shoulder), wsR = W(sides[1].shoulder);
    const sw = Math.hypot(shR[0] - shL[0], shR[1] - shL[1]);
    swImg = swImg == null ? sw : swImg + (Math.max(sw, swImg * 0.85) - swImg) * 0.05;
    const scaleImg = calib.sw || swImg;
    const swWorld = Math.max(0.2, len(sub(wsR, wsL)));
    const armImg = (1.75 * scaleImg) / settings.reach;
    const armWorld = (1.75 * swWorld) / settings.reach;

    // ---- Body ----
    const mid = avg(shL, shR);
    const sv = sub(wsR, wsL);
    const body = {
      x: clamp(((mid[0] - 0.5 * aspect) / armImg) * settings.follow * 1.5, -3, 3),
      roll: clamp(Math.atan2(shR[1] - shL[1], shR[0] - shL[0]), -0.6, 0.6),
      yaw: clamp(Math.atan2(-sv[2], sv[0]) * 0.8, -0.8, 0.8),
    };

    // ---- Head ----
    let headAbs = null;
    if (faceData && faceData.matrix) {
      // Columns of the face's rotation: x (across the face), y (up the face), z (out of the face).
      const d = faceData.matrix;
      let f = [d[8], d[9], d[10]];
      let u = [d[4], d[5], d[6]];
      if (f[2] < 0) f = f.map((x) => -x);
      if (u[1] < 0) u = u.map((x) => -x);
      f = norm(f); u = norm(u);
      headAbs = {
        yaw: Math.atan2(f[0], f[2]) * (mirror ? -1 : 1),
        pitch: Math.atan2(-f[1], Math.hypot(f[0], f[2])),
        roll: Math.atan2(-u[0], u[1]) * (mirror ? -1 : 1),
        src: 'face',
      };
    }
    if (!headAbs) {
      const earL = W(mirror ? L_EAR : R_EAR), earR = W(mirror ? R_EAR : L_EAR);
      const ev = sub(earR, earL);
      const eyeL = P(mirror ? L_EYE : R_EYE), eyeR = P(mirror ? R_EYE : L_EYE);
      const nose = P(NOSE);
      const earMid = avg(P(mirror ? L_EAR : R_EAR), P(mirror ? R_EAR : L_EAR));
      const eyeSpan = Math.max(1e-3, Math.hypot(eyeR[0] - eyeL[0], eyeR[1] - eyeL[1]) * 2);
      headAbs = {
        yaw: Math.atan2(-ev[2], ev[0]),
        pitch: ((earMid[1] - nose[1]) / eyeSpan) * 2.2,
        roll: Math.atan2(eyeR[1] - eyeL[1], eyeR[0] - eyeL[0]),
        src: 'pose',
      };
    }
    const cal = calib[headAbs.src] || { yaw: 0, pitch: 0 };
    const hy = filt('hyaw', headAbs.yaw, t, 2), hp = filt('hpitch', headAbs.pitch, t, 2), hr = filt('hroll', headAbs.roll, t, 2);
    const head = {
      yaw: clamp(hy - cal.yaw - body.yaw, -1.0, 1.0),
      pitch: clamp(hp - cal.pitch, -0.8, 0.8),
      roll: clamp(hr - body.roll, -0.7, 0.7),
    };

    // ---- Hands: match each detected hand to the nearest pose wrist ----
    const handFor = [null, null];
    for (const h of handList) {
      const hw = toPic(h.img[0]);
      let best = -1, bestD = 0.25 * aspect;
      sides.forEach((s, i) => {
        const pw = toPic(img[s.wrist]);
        const dd = Math.hypot(pw[0] - hw[0], pw[1] - hw[1]);
        if (dd < bestD && !handFor[i]) { bestD = dd; best = i; }
      });
      if (best >= 0) handFor[best] = h;
    }

    // ---- Arms: [screen-left, screen-right] ----
    const arms = sides.map((s, i) => {
      const h = handFor[i];
      const on = !!h || (vis(s.wrist) > 0.5 && vis(s.elbow) > 0.3 && img[s.wrist].y < 1.05);
      if (!on) return { on: false };
      const key = `a${i}`;
      const sh = i === 0 ? shL : shR;
      const wsh = i === 0 ? wsL : wsR;
      // Where the end of the arm goes: the knuckles (hand model) or the pose's hand points.
      let handPic;
      if (h) {
        const k = avg(toPic(h.img[5]), toPic(h.img[9]), toPic(h.img[13]), toPic(h.img[17]));
        handPic = [filt(`${key}kx`, k[0], t), filt(`${key}ky`, k[1], t), 0];
      } else {
        handPic = avg(P(s.wrist), P(s.index), P(s.pinky));
      }
      const whand = avg(W(s.wrist), W(s.index), W(s.pinky));
      const forearm = norm(sub(W(s.wrist), W(s.elbow)));
      let d = forearm;
      let side = [0, 0, 1];
      if (h) {
        const HW = (j) => { const v = toWorld(h.world[j]); return [filt(`${key}h${j}x`, v[0], t), filt(`${key}h${j}y`, v[1], t), filt(`${key}h${j}z`, v[2], t)]; };
        const hp = h.world.map((_, j) => HW(j));
        const palmDir = norm(sub(hp[9], hp[0]));
        d = norm(add(forearm, palmDir)); // the arm piece is forearm + hand, so it points between the two
        side = norm(sub(hp[5], hp[17])); // across the knuckles: sets the arm's twist
      } else {
        const knuckles = sub(W(s.index), W(s.pinky));
        if (len(knuckles) > 1e-4) side = norm(knuckles);
      }
      const rel = [
        (handPic[0] - sh[0]) / armImg,
        (handPic[1] - sh[1]) / armImg,
        clamp(((whand[2] - wsh[2]) / armWorld) * settings.depth, -0.8, 1.2),
      ];
      return { on: true, rel: rel.map(r3), d: d.map(r3), s: (settings.twist ? side : [0, 0, 1]).map(r3) };
    });

    return {
      body: { x: r3(body.x), roll: r3(body.roll), yaw: r3(body.yaw) },
      head: { yaw: r3(head.yaw), pitch: r3(head.pitch), roll: r3(head.roll) },
      arms,
      raw: { head: { src: headAbs.src, yaw: hy, pitch: hp }, sw },
    };
  }

  // Remember how you look facing the camera, so "straight ahead" is straight ahead.
  function calibrate() {
    if (!lastResult) return false;
    const r = lastResult.pose.raw;
    calib[r.head.src] = { yaw: r.head.yaw, pitch: r.head.pitch };
    calib.sw = r.sw;
    saveCalib(calib);
    return true;
  }
  function resetCalibration() {
    Object.assign(calib, freshCalib());
    saveCalib(calib);
  }

  onStatus('');
  return { detect, settings, calibrate, resetCalibration, has: { hands: !!hand, face: !!faceLm } };
}

const freshCalib = () => ({ sw: 0, face: { yaw: 0, pitch: 0 }, pose: { yaw: 0, pitch: 0.33 } });
function loadCalib() {
  try {
    const c = JSON.parse(localStorage.getItem('vortuber:calib2') || '{}');
    return { ...freshCalib(), ...c };
  } catch { return freshCalib(); }
}
function saveCalib(c) { try { localStorage.setItem('vortuber:calib2', JSON.stringify(c)); } catch {} }

// Lines to draw over the camera preview.
export const SKELETON = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24]];
export const HAND_LINES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
