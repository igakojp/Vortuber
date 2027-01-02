// Full-body capture with MediaPipe, turned into a small pose description the avatar understands.
//  - Pose Landmarker (lite / full / heavy): body, shoulders, elbows, rough hands, rough head
//  - Hand Landmarker: 21 points per hand -> optional wrist twist, and the wrist when the body model loses it
//  - Face Landmarker: accurate 3D head rotation
// The model files are served (and kept on disk) by the local server under /mp/.
// Directions are in screen axes: x right, y up, z toward the camera.
// Arm positions: x in shoulder widths from the middle of the chest, y and z in arm lengths from the shoulder.
import { createArmSide } from './armside.js';
import { createPredictor } from './predict.js';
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
const L = { shoulder: 11, elbow: 13, wrist: 15, pinky: 17, index: 19, hip: 23, knee: 25, ankle: 27 };
const R = { shoulder: 12, elbow: 14, wrist: 16, pinky: 18, index: 20, hip: 24, knee: 26, ankle: 28 };

// One Euro filter: smooth when still, quick when moving.
class OneEuro {
  constructor(minCutoff, beta) { this.minCutoff = minCutoff; this.beta = beta; this.x = null; this.dx = 0; this.t = 0; }
  static alpha(cutoff, dt) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }
  filter(x, t) {
    if (this.x != null && t === this.t) return this.x; // already filtered this frame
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
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const avg = (...ps) => ps.reduce((s, p) => [s[0] + p[0] / ps.length, s[1] + p[1] / ps.length, s[2] + p[2] / ps.length], [0, 0, 0]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Arm lengths in shoulder widths, as the body model sees them.
const UPPER_ARM = 0.8, FOREARM = 0.7;
// Where the elbow has to be when only the shoulder and the wrist are known: an elbow hangs down, outward and a little
// back. r: from the shoulder to the wrist, out: -1 or 1, away from the body.
function bendElbow(r, out) {
  const long = clamp(len(r), 0.15, (UPPER_ARM + FOREARM) * 0.995);
  const way = norm(r);
  const along = (UPPER_ARM ** 2 - FOREARM ** 2 + long ** 2) / (2 * long);
  const bend = Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along ** 2));
  const hang = [out * 0.5, -1, -0.35];
  const k = dot(hang, way);
  const side = norm(hang.map((v, j) => v - way[j] * k));
  return way.map((v, j) => v * along + side[j] * bend);
}
const r3 = (v) => Math.round(v * 1000) / 1000;

// One model on its own thread. It takes one picture at a time.
async function startLane(kind, model, options, delegates) {
  let problem = '';
  for (const delegate of delegates) {
    const worker = new Worker(new URL('./track-worker.js', import.meta.url));
    const reply = await new Promise((done) => {
      worker.onmessage = (e) => done(e.data);
      worker.onerror = (e) => done({ error: e.message || 'the tracking thread stopped' });
      worker.postMessage({ start: { kind, model, options, delegate } });
    });
    if (reply.ready) {
      const lane = { busy: false, ms: 0, count: 0, close: () => worker.terminate() };
      let finish = null;
      const end = (data) => {
        lane.busy = false;
        if (data.ms) { lane.count++; lane.ms = lane.ms ? lane.ms + (data.ms - lane.ms) * 0.1 : data.ms; }
        if (finish) finish(data);
      };
      worker.onmessage = (e) => end(e.data);
      worker.onerror = (e) => end({ error: e.message });
      lane.run = (picture, id, now) => {
        lane.busy = true;
        return new Promise((done) => { finish = done; worker.postMessage({ id, picture, now }, [picture]); });
      };
      return lane;
    }
    problem = reply.error;
    worker.terminate();
  }
  throw new Error(problem);
}

export async function createTracker({ quality = 'auto', hands = true, face = true, onStatus = () => {} } = {}) {
  // Body tracking uses the graphics chip. Hands and face use the processor, so they don't hold the body up.
  const LEVELS = ['heavy', 'full', 'lite'];
  let level = quality === 'auto' ? 'heavy' : quality;
  let changing = false;
  let closed = false;
  const poseLane = (q) => startLane('pose', POSE_MODELS[q] || POSE_MODELS.heavy, {
    numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  }, ['GPU', 'CPU']);
  onStatus('Loading the tracking models…');
  const started = await Promise.allSettled([
    poseLane(level),
    hands ? startLane('hand', HAND_MODEL, {
      numHands: 2, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    }, ['CPU', 'GPU']) : null,
    face ? startLane('face', FACE_MODEL, {
      numFaces: 1, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    }, ['CPU', 'GPU']) : null,
  ]);
  const failed = started.find((s) => s.status === 'rejected');
  if (failed) {
    for (const s of started) if (s.value) s.value.close();
    throw failed.reason;
  }
  let [pose, hand, faceLm] = started.map((s) => s.value);

  // On "Automatic", step down to a lighter body model when this PC can't keep up with the webcam.
  async function checkSpeed() {
    const next = LEVELS[LEVELS.indexOf(level) + 1];
    if (quality !== 'auto' || changing || !next || pose.count < 60 || pose.ms < 38) return;
    changing = true;
    try {
      const lighter = await poseLane(next);
      if (closed) { lighter.close(); return; }
      while (pose.busy) await new Promise((r) => setTimeout(r, 2));
      pose.close();
      pose = lighter;
      level = next;
    } catch { quality = level; } // stay on the one that works
    changing = false;
  }

  const settings = { mirror: true, reach: 1.0, follow: 0.6, body: 1, legs: true, twist: false, crouch: false, depth: 1.0, smoothing: 0.5, arms: true, face: !!faceLm };
  const calib = loadCalib();
  const filters = new Map();
  const armState = [0, 1].map(() => ({ on: false, seen: 0, last: null, side: createArmSide(), hw: null, pw: null, noise: 0, hold: false, leftAt: 0, pin: 0, handAt: -1e9, raw: null, rawT: 0, d: [0, 1, 0], elbow: 1, roll: 0, gap: null, hidden: false, awayAt: 0, out: false, aside: false }));
  let faceHeld = null; // the last head angle and distance the face gave
  let headNow = null;
  let bothSeen = 0; // pictures in a row with both hands in view
  let headSrc = { src: '', t: 0 };
  let lastScale = 0.4;
  let lastWrists = null; // [own left, own right] in the picture before, to notice when they get mixed up
  let mixedSince = 0;
  const legOn = [false, false];
  let faceBody = null; // where the shoulders should be, judging by the face
  // Hands and face finish on their own time. Each result remembers which picture it came from.
  let picNo = 0;
  let handNews = null;
  let faceNews = null;
  let handsAt = 0; // when there was a hand in the picture
  let handFor = [null, null]; // the hand on each arm: [screen-left, screen-right]
  const predictor = createPredictor();
  const wristsAt = new Map(); // body points of recent pictures, to compare a hand with the same picture
  // Your normal posture (size, height, distance, lean). Leaning and bouncing are measured from it.
  let base = null;
  let baseStart = 0;
  let baseT = 0;
  let lastResult = null;
  let lastT = -1;
  let lastSeen = 0;
  let crouched = 0; // how far down you are: 0 is standing, 1 would be no legs left

  function filt(key, val, t, beta = 6) {
    let f = filters.get(key);
    const minCutoff = 4 + (0.4 - 4) * clamp(settings.smoothing, 0, 1);
    if (!f) { f = new OneEuro(minCutoff, beta); filters.set(key, f); }
    f.minCutoff = minCutoff;
    f.beta = beta;
    return f.filter(val, t);
  }

  // Follow the normal posture: quickly for the first seconds, then very slowly, so shifting in your chair sorts itself out.
  function updateBase(now, t) {
    if (!base || (!base.fixed && t - baseT > (settings.crouch ? 30000 : 3000))) { base = { ...now, fixed: false }; baseStart = t; }
    const tau = !base.fixed && t - baseStart < 2500 ? 0.5 : 60;
    const k = 1 - Math.exp(-Math.min(0.2, (t - baseT) / 1000) / tau);
    for (const key of ['sw', 'y', 'fz', 'pitch']) {
      if (now[key] == null) continue;
      let step = k;
      if (key === 'y' && settings.crouch && base.y != null && t - baseStart > 2500) {
        // Crouching isn't a new posture, however long it takes. Being higher means that you were down when it started.
        const up = (now.y - base.y) / base.sw;
        if (up < -0.25) step = 0; else if (up > 0.25 && !base.fixed) step = 1 - Math.exp(-Math.min(0.2, (t - baseT) / 1000));
      }
      base[key] = base[key] == null ? now[key] : base[key] + (now[key] - base[key]) * step;
    }
    baseT = t;
    return base;
  }

  // Hands that are close together sometimes swap names for a few pictures. Real hands can't trade places
  // in an instant, so if swapping them back fits much better, do that. Hands that pass each other
  // keep going and hands that clap turn around, so it has to fit better than both.
  function fixMixup(img, world, now) {
    const spot = (i) => [img[i].x, img[i].y];
    const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (Math.min(img[L.wrist].visibility ?? 1, img[R.wrist].visibility ?? 1) < 0.4) return; // one is only a guess
    const was = lastWrists && now - lastWrists.t < 300 ? lastWrists : null;
    const dt = was ? now - was.t : 1;
    if (was) {
      const [l, r] = [spot(L.wrist), spot(R.wrist)];
      const mixed = [0, dt].every((on) => { // where they were, and where they were going
        const [toL, toR] = [[was.l, was.vl], [was.r, was.vr]].map(([p, v]) => p.map((x, j) => x + v[j] * on));
        const same = far(l, toL) + far(r, toR);
        return same > 0.03 && far(l, toR) + far(r, toL) < same * 0.7;
      });
      if (mixed) {
        if (!mixedSince) mixedSince = now;
        if (now - mixedSince < 700) { // if it stays that way, it wasn't a mix-up
          for (const k of ['wrist', 'pinky', 'index']) for (const p of [img, world]) [p[L[k]], p[R[k]]] = [p[R[k]], p[L[k]]];
        } else mixedSince = 0;
      } else mixedSince = 0;
    }
    const [l, r] = [spot(L.wrist), spot(R.wrist)];
    const speed = (p, q, v) => p.map((x, j) => (v[j] + (x - q[j]) / dt) / 2);
    lastWrists = { l, r, t: now, vl: was ? speed(l, was.l, was.vl) : [0, 0], vr: was ? speed(r, was.r, was.vr) : [0, 0] };
  }

  async function detect(video, now = performance.now()) {
    if (!video.videoWidth || video.readyState < 2 || pose.busy) return null;
    if (now <= lastT) now = lastT + 1;
    lastT = now;
    const id = ++picNo;
    const aspect = video.videoWidth / video.videoHeight;
    // Hands that are out of the picture, such as on the keyboard, don't come back from one picture to the next:
    // look for them now and then, and right away when the body model sees a wrist.
    const handsGone = id > 90 && now - handsAt > 1500 && id % 5 !== 0;
    const doHands = hand && settings.arms && !hand.busy && !handsGone;
    const doFace = faceLm && settings.face && !faceLm.busy;
    const lane = pose;
    lane.busy = true; // taken from here on, also while the picture is being copied
    let picture, forHands, forFace;
    try {
      picture = await createImageBitmap(video);
      [forHands, forFace] = await Promise.all([doHands && createImageBitmap(picture), doFace && createImageBitmap(picture)]);
    } catch { lane.busy = false; return lastResult; } // the picture was not ready
    if (forHands) hand.run(forHands, id, now).then((r) => { if (r.result) { handNews = { id, t: now, ...r.result }; if (r.result.img.length) handsAt = now; } });
    if (forFace) faceLm.run(forFace, id, now).then((r) => { if (r.result) faceNews = { t: now, face: r.result.face }; });
    const pr = await lane.run(picture, id, now);
    checkSpeed();
    const img = pr.result && pr.result.img[0];
    const world = pr.result && pr.result.world[0];
    if (!img || !world) {
      // Lost for a moment: hold still. Ducking under the picture takes longer.
      if (lastResult && now - lastSeen < (settings.crouch && crouched > 0.2 ? 10000 : 500)) return lastResult;
      lastResult = null;
      crouched = 0;
      return null;
    }
    lastSeen = now;
    if ([L.wrist, R.wrist].some((i) => (img[i].visibility ?? 1) > 0.3 && img[i].x > -0.02 && img[i].x < 1.02 && img[i].y < 1.02)) handsAt = now;
    fixMixup(img, world, now);
    predictor.clean(img, world, now, aspect, handNews && now - handNews.t < 120 ? handNews.img.map((h) => [h[0].x, h[0].y]) : []);
    wristsAt.set(id, img);
    wristsAt.delete(id - 30);
    const faceData = faceNews && settings.face && now - faceNews.t < 400 ? faceNews.face : null;
    const [imgNext, worldNext] = predictor.ahead(img, world, settings.late ?? Math.min(45, lane.ms), aspect); // where you are by now
    const result = solve(imgNext, worldNext, faceData, aspect, now);
    lastResult = { pose: result, landmarks: result.drawn, hands: result.drawnHands, face: faceData && faceData.img };
    return lastResult;
  }

  function solve(img, world, faceData, aspect, t) {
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
    let shL = P(sides[0].shoulder), shR = P(sides[1].shoulder);
    let wsL = W(sides[0].shoulder), wsR = W(sides[1].shoulder);
    const drawn = img.map((p) => ({ ...p })); // the points the avatar really uses, for the camera box
    const draw = (i, p) => { drawn[i] = { ...drawn[i], x: mirror ? 1 - p[0] / aspect : p[0] / aspect, y: -p[1], visibility: 1 }; };

    // ---- Shoulders cut off by the edge of the picture are only a guess, so work them out from the face ----
    if (faceData && faceData.matrix) {
      // Shoulders are about 36 cm wide and 24 cm below the ears; the face gives the scale.
      const cm = 0.816 / Math.max(10, Math.abs(faceData.matrix[14]));
      const ears = avg(toPic(faceData.img[234]), toPic(faceData.img[454]));
      faceBody = [filt('fbx', ears[0], t, 2), filt('fby', ears[1] - 24 * cm, t, 2), filt('fbw', 18 * cm, t, 2)];
    }
    const shTrust = (i) => clamp((0.98 - img[i].y) / 0.06, 0, 1) * clamp((vis(i) - 0.3) / 0.4, 0, 1);
    const guess = 1 - filt('shtrust', Math.min(shTrust(L.shoulder), shTrust(R.shoulder)), t, 0);
    if (faceBody && guess > 0.01) {
      const mix = (a, b) => a.map((v, j) => v + (b[j] - v) * guess);
      const [fx, fy, half] = faceBody;
      shL = mix(shL, [fx - half, fy, 0]);
      shR = mix(shR, [fx + half, fy, 0]);
      const wm = avg(wsL, wsR);
      wsL = mix(wsL, add(wm, [-0.18, 0, 0]));
      wsR = mix(wsR, add(wm, [0.18, 0, 0]));
      draw(sides[0].shoulder, shL);
      draw(sides[1].shoulder, shR);
    }

    const mid = avg(shL, shR);
    const sv = sub(wsR, wsL);
    const swWorld = Math.max(0.2, len(sv));
    const neutral = calib.body || { yaw: 0, roll: 0 };

    // ---- Size: how big you are in the picture, allowing for a turned body ----
    const turn = Math.atan2(-sv[2], sv[0]);
    const sw = filt('sw', Math.hypot(shR[0] - shL[0], shR[1] - shL[1]) / Math.max(0.6, Math.cos(turn)), t, 2);
    // Distance to the face, in cm. Unlike shoulder width, it doesn't change when the arms go up.
    // Hands in front of the face hide it. Keep what it last said for a while then, and only briefly otherwise.
    const nosePic = toPic(img[NOSE]);
    const covered = armState.some((a) => a.on && a.raw && Math.hypot(a.raw[0] - nosePic[0], a.raw[1] - nosePic[1]) < 1.3 * lastScale);
    const held = faceHeld && t - faceHeld.t < (covered ? 8000 : 700) ? faceHeld : null;
    const fz = faceData && faceData.matrix ? filt('fz', Math.abs(faceData.matrix[14]), t, 0.05) : held && held.fz;

    // ---- Hips: only believed when they are really in the picture ----
    const hipSeen = Math.min(...sides.map((s) => (img[s.hip].y < 1 ? vis(s.hip) : 0)));
    const hipW = filt('hipw', clamp((hipSeen - 0.5) / 0.3, 0, 1), t, 0);
    const hipMid = avg(P(sides[0].hip), P(sides[1].hip));
    const spine = sub(avg(wsL, wsR), avg(W(sides[0].hip), W(sides[1].hip)));
    const spinePitch = Math.atan2(spine[2], Math.max(0.1, spine[1]));

    const b0 = updateBase({ sw, y: mid[1], fz, pitch: hipW > 0.5 ? spinePitch : null }, t);
    const faceScale = fz && b0.fz ? (b0.sw * b0.fz) / fz : sw;
    const scaleImg = clamp((sw + faceScale) / 2, b0.sw * 0.6, b0.sw * 2);
    lastScale = scaleImg;
    const armImg = (1.75 * scaleImg) / settings.reach;
    const armWorld = (1.75 * swWorld) / settings.reach;

    // ---- Body ----
    // Leaning: how far you moved toward the camera, or the real spine angle when the hips are in view.
    let lean;
    if (fz && b0.fz) lean = Math.asin(clamp((1.5 * (b0.fz - fz)) / 65, -0.4, 0.7));
    else lean = Math.asin(clamp(((1.6 / b0.sw) * (1 - b0.sw / sw)) / 1.8, -0.15, 0.7));
    if (b0.pitch != null) lean += (spinePitch - b0.pitch - lean) * hipW;

    // Tilting: the shoulder line, helped by the spine when the hips are in view.
    // One raised arm lifts its shoulder too, so count the shoulder line less then.
    const raised = sides.map((s, i) => (vis(s.wrist) > 0.3 ? clamp((toPic(img[s.wrist])[1] - (i ? shR : shL)[1]) / scaleImg, 0, 1) : 0));
    const lift = filt('lift', Math.abs(raised[0] - raised[1]), t, 1);
    const shoulderRoll = (Math.atan2(shR[1] - shL[1], shR[0] - shL[0]) - neutral.roll) * (1 - 0.5 * lift);
    const spineRoll = Math.atan2(hipMid[0] - mid[0], Math.max(0.05, mid[1] - hipMid[1]));
    const roll = shoulderRoll + (spineRoll - shoulderRoll) * 0.6 * hipW;

    const amount = settings.body;
    const body = {
      x: clamp(((mid[0] - 0.5 * aspect) / armImg) * settings.follow * 1.5, -3, 3),
      y: clamp(((mid[1] - b0.y) / armImg) * amount, -0.35, 0.6),
      roll: clamp(roll * amount, -0.6, 0.6),
      yaw: clamp((turn - neutral.yaw) * 0.8 * amount, -0.9, 0.9),
      pitch: clamp(filt('lean', lean, t, 2) * amount, -0.35, 0.7),
    };
    // Crouching: the shoulders go down further than a nod or a bow brings them. In shoulder widths, and legs are about 2.4.
    const low = settings.crouch ? (b0.y - mid[1]) / scaleImg - 1.4 * (1 - Math.cos(clamp(lean, 0, 1))) : 0;
    crouched = clamp(low * 0.45, 0, 0.8);
    if (settings.crouch) body.y = crouched ? -crouched : Math.max(0, body.y);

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
      faceHeld = { head: headAbs, fz, t };
    } else if (held) headAbs = held.head;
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
    // The two ways of reading the head don't agree exactly, so glide from one to the other.
    if (headSrc.src !== headAbs.src) headSrc = { src: headAbs.src, t };
    const glide = headNow && t - headSrc.t < 1500 ? 0.12 : 1;
    const seenHead = [hy - cal.yaw, hp - cal.pitch, hr];
    headNow = headNow ? headNow.map((v, j) => v + (seenHead[j] - v) * glide) : seenHead;
    const head = {
      yaw: clamp(headNow[0] - body.yaw, -1.0, 1.0),
      pitch: clamp(headNow[1] - body.pitch, -0.9, 0.8),
      roll: clamp(headNow[2] - body.roll, -0.7, 0.7),
    };

    // ---- Hands: pair the detected hands with the body's wrists, picking the closest pairing overall ----
    const then = handNews && !handNews.used && wristsAt.get(handNews.id);
    if (then) {
      handNews.used = true;
      let [h0 = null, h1 = null] = handNews.img.map((lm, i) => ({ img: lm, world: handNews.world[i] }));
      // Two outlines on top of each other are the same hand, seen twice.
      if (h0 && h1) {
        const apart = h0.img.reduce((sum, p, j) => sum + len(sub(toPic(p), toPic(h1.img[j]))) / 21, 0);
        if (apart < 0.3 * len(sub(toPic(h0.img[9]), toPic(h0.img[0])))) h1 = null;
      }
      const maxD = Math.min(0.25 * aspect, 0.9 * scaleImg);
      const gap = (h, i) => {
        if (!h) return maxD + scaleImg;
        const wrist = then[sides[i].wrist];
        const hw = toPic(h.img[0]), pw = toPic(wrist);
        const dd = Math.hypot(pw[0] - hw[0], pw[1] - hw[1]);
        // A wrist the body model can't see is only a guess, so an arm in plain view gets the hand first.
        // And a hand stays with the arm it was on a moment ago.
        const st = armState[i];
        const moved = st.raw && t - st.rawT < 600 ? Math.min(scaleImg, Math.hypot(st.raw[0] - hw[0], st.raw[1] - hw[1])) : 0.5 * scaleImg;
        return dd < maxD ? dd + moved * 2 + (1 - (wrist.visibility ?? 1)) * scaleImg : Infinity;
      };
      let bestCost = Infinity;
      for (const pair of [[h0, h1], [h1, h0], [h0, null], [null, h0], [h1, null], [null, h1], [null, null]]) {
        const total = gap(pair[0], 0) + gap(pair[1], 1);
        if (total < bestCost) { bestCost = total; handFor = pair; }
      }
      handFor.forEach((h, i) => {
        if (!h) return;
        const hw = toPic(h.img[0]), pw = toPic(then[sides[i].wrist]);
        // Remember where both models put the wrist. When the body model's wrist moves differently from the
        // hand (often with the hand in front of the face), it is only noise and shouldn't move the arm.
        const st = armState[i];
        if (st.hw && t - st.handAt < 400) {
          const miss = Math.hypot(...[0, 1].map((j) => hw[j] - st.hw[j] - (pw[j] - st.pw[j]))) / scaleImg;
          st.noise += (miss - st.noise) * 0.3;
        } else st.noise = 0;
        st.hw = hw;
        st.pw = pw;
        st.handAt = t;
      });
    }
    if (!handNews || !settings.arms || t - handNews.t > 400) handFor = [null, null];
    const drawnHands = [];
    // 1 when the wrists are close together, 0 when well apart. Close hands get steadier filtering.
    const wristGap = Math.hypot(...[0, 1].map((j) => toPic(img[L.wrist])[j] - toPic(img[R.wrist])[j])) / scaleImg;
    const close = vis(L.wrist) > 0.3 && vis(R.wrist) > 0.3 ? clamp((1.1 - wristGap) / 0.4, 0, 1) : 0;

    // ---- A hand lost in front of the face hasn't gone anywhere: hold it still until it is seen again ----
    // How far to believe the body model's wrist. Away from the face it's all there is once the hand is out of sight.
    const trust = (st) => Math.max(clamp((0.1 - st.noise) / 0.06, 0, 1), st.overFace ? 0 : clamp((t - st.handAt - 50) / 100, 0, 1));
    armState.forEach((st, i) => {
      const s = sides[i];
      const overFace = st.overFace = !!st.raw && Math.hypot(st.raw[0] - nosePic[0], st.raw[1] - nosePic[1]) < 1.3 * scaleImg;
      st.hold = !handFor[i] && st.on && !!st.hw && !!overFace && t - st.handAt < 2500 && (vis(s.wrist) < 0.6 || trust(st) < 0.5);
      if (!st.hold) { st.leftAt = 0; return; }
      const guess = toPic(img[s.wrist]);
      const left = Math.hypot(guess[0] - st.raw[0], guess[1] - st.raw[1]) > scaleImg;
      if (!left) st.leftAt = 0;
      else if (!st.leftAt) st.leftAt = t;
      else if (t - st.leftAt > 350) { st.hold = false; st.hw = null; st.noise = 0; st.handAt = -1e9; } // really taken away
    });

    // ---- Arms reaching out of the picture ----
    // With the elbow at the edge, the body model makes up a wrist inside the picture, as if the arm were folded.
    // Unless a hand is really seen, the arm then simply goes on straight, along the upper arm.
    armState.forEach((st, i) => {
      const s = sides[i], el = img[s.elbow];
      const edge = st.out ? 0.08 : 0.04; // easier to stay out than to get out, so it doesn't flicker
      const side = el.x < edge || el.x > 1 - edge || (st.out && (img[s.wrist].x < 0 || img[s.wrist].x > 1));
      const below = el.y > 1 - edge && vis(s.wrist) < 0.6;
      const known = vis(s.elbow) > 0.2 || (st.out && st.on);
      const hand = handFor[i] || st.hold || t - st.handAt < 500;
      st.out = !hand && known && el.y < 1.05 && (side || below);
      st.aside = st.out && side;
    });

    // ---- A hand that disappears behind the other hand is still there: keep it beside the one we can see ----
    const seen = sides.map((s, i) => !!handFor[i] || armState[i].hold || (!armState[i].out && vis(s.wrist) > 0.5 && img[s.wrist].y < 1.05));
    armState.forEach((st, i) => {
      const other = armState[1 - i];
      const near = st.gap && Math.hypot(...st.gap.v) < 0.9;
      st.hidden = !seen[i] && seen[1 - i] && !!other.raw && !!near && (st.hidden || (st.on && t - st.gap.t < 500));
      if (!st.hidden) { st.awayAt = 0; return; }
      // The body model's guess staying far from the other hand means the arm was really taken away.
      const guess = toPic(img[sides[i].wrist]);
      const away = Math.hypot(guess[0] - other.raw[0], guess[1] - other.raw[1]) / scaleImg > 1.2;
      if (!away) st.awayAt = 0;
      else if (!st.awayAt) st.awayAt = t;
      else if (t - st.awayAt > 600) { st.hidden = false; st.gap = null; }
    });

    // ---- Arms: [screen-left, screen-right] ----
    const lines = [null, null]; // where each arm's wrist is and which way the arm points
    const arms = [];
    // The hidden hand goes last, because it follows the other one.
    for (const i of armState[0].hidden ? [1, 0] : [0, 1]) arms[i] = solveArm(sides[i], i);
    function solveArm(s, i) {
      const h = handFor[i];
      const st = armState[i];
      if (!settings.arms) { // only the head and the body follow the camera
        Object.assign(st, { on: false, hidden: false, out: false, hold: false, gap: null });
        return { on: false };
      }
      const need = st.on ? 0.2 : 0.35; // easier to keep an arm than to pick it up, so it doesn't flicker
      const wristOk = vis(s.wrist) > need && img[s.wrist].y < 1.05;
      const elbowOk = vis(s.elbow) > need && img[s.elbow].y < 1.05;
      if (!h && !wristOk && !elbowOk && !st.hidden && !st.out && !st.hold) {
        if (st.on && t - st.seen < 400) return st.last; // lost for a moment: hold still
        st.on = false;
        return { on: false };
      }
      const key = `a${i}`;
      const sh = i === 0 ? shL : shR;
      const wsh = i === 0 ? wsL : wsR;
      const we = W(s.elbow), ww = W(s.wrist);
      const e = P(s.elbow);
      let d, end, endZ;
      if (st.hidden) {
        const other = armState[1 - i];
        const g = st.gap;
        const raw = [other.raw[0] + g.v[0] * scaleImg, other.raw[1] + g.v[1] * scaleImg, 0];
        st.raw = raw;
        st.rawT = t;
        draw(s.wrist, raw);
        end = [filt(`${key}x`, raw[0], t, 1.5), filt(`${key}y`, raw[1], t, 1.5), 0];
        endZ = other.z + g.z;
        d = st.d;
        lines[i] = { x: (end[0] - mid[0]) / scaleImg, y: (end[1] - mid[1]) / scaleImg, d };
      } else if (h || wristOk || st.out || st.hold) {
        // The arm lies on the line from the elbow to the wrist, so bending the hand doesn't move it.
        // The hand model knows the wrist better than the body model, so pin the wrist to it, easing in and out.
        const pw = toPic(img[s.wrist]);
        let wz = ww[2];
        // Keep the correction for a moment when the hand model loses the hand, so it doesn't flicker.
        const pinned = st.hw && (h || st.hold || t - st.handAt < 800);
        st.pin = !wristOk ? 1 : st.pin + ((pinned ? 1 : 0) - st.pin) * (pinned ? 0.4 : 0.15);
        // The hand model's wrist, moved on by the body model since then as far as that one can be trusted.
        const sure = trust(st);
        let raw = pw;
        if (st.hold) raw = st.raw;
        else if (st.hw) {
          // The models never agree exactly. When they were far apart, one was wrong, and that says nothing about now.
          const apart = Math.hypot(st.hw[0] - st.pw[0], st.hw[1] - st.pw[1]) / scaleImg;
          const old = (1 - Math.exp(-(t - st.handAt) / 60)) * clamp((apart - 0.2) / 0.2, 0, 1) * sure;
          raw = [0, 1, 2].map((j) => pw[j] + (st.hw[j] + (pw[j] - st.pw[j]) * sure - pw[j]) * (wristOk ? st.pin : 1) * (1 - old));
        }
        if (st.out) {
          const sho = i === 0 ? shL : shR;
          const upper = norm([(e[0] - sho[0]) / scaleImg, (e[1] - sho[1]) / scaleImg, clamp((we[2] - wsh[2]) / swWorld, -0.5, 0.5)]);
          raw = [e[0] + upper[0] * 0.7 * scaleImg, e[1] + upper[1] * 0.7 * scaleImg, 0];
          wz = we[2] + upper[2] * 0.7 * swWorld;
          st.pin = 0;
        }
        st.raw = raw;
        st.rawT = t;
        if (h) {
          // The outline may be a picture or two old; draw it where the wrist is now.
          const hw = toPic(h.img[0]);
          const dx = ((raw[0] - hw[0]) / aspect) * m, dy = hw[1] - raw[1];
          drawnHands.push(h.img.map((p) => ({ x: p.x + dx, y: p.y + dy })));
        }
        const calm = st.hold ? 1 : st.hw && t - st.handAt < 800 ? 1 - sure : 0;
        const beta = armState[1 - i].hidden ? 1.5 : 6 - 4.5 * Math.max(close, calm * 0.7);
        const w = [filt(`${key}x`, raw[0], t, beta), filt(`${key}y`, raw[1], t, beta), 0];
        draw(s.wrist, raw);
        const line = [(w[0] - e[0]) / scaleImg, (w[1] - e[1]) / scaleImg, (wz - we[2]) / swWorld];
        // Depth is the least certain. The more of the forearm shows in the picture, the less it can point at the camera.
        const across = Math.hypot(ww[0] - we[0], ww[1] - we[1]) / swWorld;
        const deep = Math.sqrt(Math.max(0, FOREARM ** 2 - across ** 2));
        line[2] = clamp(line[2], -0.15 - deep * 0.3, 0.15 + deep);
        d = len(line) > 0.05 ? norm(line) : norm(sub(ww, we));
        // An elbow outside of the picture is only a guess. Then the shoulder and the wrist say where it is.
        const el = img[s.elbow];
        const sure2 = st.out ? 1 : clamp((vis(s.elbow) - 0.5) / 0.3, 0, 1) * clamp((0.99 - el.y) / 0.05, 0, 1) * clamp((0.5 - Math.abs(el.x - 0.5)) / 0.04, 0, 1);
        st.elbow = st.on ? st.elbow + (sure2 - st.elbow) * 0.2 : sure2;
        if (st.elbow < 0.99) {
          // In metres, because a hand near the camera looks bigger and further from the shoulder than it is.
          const r = sub(ww, wsh).map((v) => v / swWorld);
          r[2] = clamp(r[2], -0.3, 1.4);
          const worked = norm(sub(r, bendElbow(r, i ? 1 : -1)));
          d = norm(worked.map((v, j) => v + (d[j] - v) * st.elbow));
        }
        d = norm(d.map((v, j) => filt(`${key}d${j}`, v, t, 3)));
        end = w;
        endZ = wz;
        if (st.on && calm > 0) { // a noisy body model also shakes the depth and the tilt
          const ease = 1 - 0.75 * calm;
          d = norm(st.d.map((v, j) => v + (d[j] - v) * ease));
          endZ = st.z + (wz - st.z) * ease;
        }
        lines[i] = { x: (w[0] - mid[0]) / scaleImg, y: (w[1] - mid[1]) / scaleImg, d };
      } else {
        // Only the elbow is in view: carry on from it, trusting the guessed forearm as far as the model does.
        const trust = clamp(vis(s.wrist) / 0.35, 0.3, 1);
        const forearm = norm(sub(ww, we));
        const upper = norm(sub(we, wsh));
        const mix = [0, 1, 2].map((j) => upper[j] * (1 - trust) + forearm[j] * trust);
        d = len(mix) > 0.2 ? norm(mix) : forearm;
        end = [e[0] + d[0] * 0.95 * scaleImg, e[1] + d[1] * 0.95 * scaleImg];
        endZ = we[2] + d[2] * 0.95 * swWorld;
      }

      st.d = d;
      st.z = endZ;

      // Which way the front of the arm faces. With "Turn arms with my wrists" the knuckles decide.
      let side = st.side(d, t);
      if (settings.twist || Math.abs(st.roll) > 0.01) {
        const up = cross(d, side);
        if (settings.twist && h) {
          const HW = (j) => { const v = toWorld(h.world[j]); return [filt(`${key}h${j}x`, v[0], t), filt(`${key}h${j}y`, v[1], t), filt(`${key}h${j}z`, v[2], t)]; };
          const palm = norm(sub(HW(5), HW(17)));
          const [x, y] = [dot(palm, side), dot(palm, up)];
          // Turn there gradually, and the way round that is nearer. Knuckles in line with the arm say nothing.
          if (Math.hypot(x, y) > 0.4) {
            const more = Math.atan2(y, x) - st.roll;
            st.roll += Math.atan2(Math.sin(more), Math.cos(more)) * 0.2;
            st.roll = Math.atan2(Math.sin(st.roll), Math.cos(st.roll));
          }
        } else if (!settings.twist || t - st.handAt > 1500) st.roll *= 0.95; // back to normal without the hand
        side = side.map((v, j) => v * Math.cos(st.roll) + up[j] * Math.sin(st.roll));
      }
      const rel = [
        ((end[0] - mid[0]) / scaleImg) * settings.reach,
        (end[1] - sh[1]) / armImg,
        ((endZ - wsh[2]) / armWorld) * settings.depth,
      ];
      st.on = true;
      st.seen = t;
      // Is the hand itself up where the camera sees it (or raised out of the picture)? If not, it's probably typing.
      const wy = img[s.wrist].y;
      const seen = !!h || st.hold || st.hidden || st.aside || (wristOk && vis(s.wrist) > 0.5 && wy < 0.97) || (elbowOk && wy < 0);
      st.last = { on: true, seen, rel, d: d.map(r3), s: side.map(r3) };
      return st.last;
    }
    bothSeen = seen[0] && seen[1] ? bothSeen + 1 : 0;
    if (bothSeen > 4 && armState[0].raw && armState[1].raw) {
      armState.forEach((st, i) => {
        const other = armState[1 - i];
        st.gap = { v: [0, 1].map((j) => (st.raw[j] - other.raw[j]) / scaleImg), z: st.z - other.z, t };
      });
    }

    // The arm ends a little past the wrist, still on its line.
    const past = 0.3;
    lines.forEach((a, i) => {
      if (!a) return;
      const rel = arms[i].rel;
      rel[0] += a.d[0] * past * settings.reach;
      rel[1] += (a.d[1] * past * settings.reach) / 1.75;
      rel[2] += (a.d[2] * past * settings.reach * settings.depth) / 1.75;
    });
    for (const a of arms) if (a.on) { a.rel[2] = clamp(a.rel[2], -0.8, 1.2); a.rel = a.rel.map(r3); }

    // ---- Legs: [screen-left, screen-right], only when the knees are in the picture ----
    const legs = sides.map((s, i) => {
      const need = legOn[i] ? 0.4 : 0.6;
      const seen = (j) => vis(j) > need && img[j].y < 1;
      legOn[i] = settings.legs && seen(s.hip) && seen(s.knee);
      // Legs don't bend, so crouching pulls them up into the body, and the feet stay on the ground.
      if (!legOn[i]) return crouched ? { on: true, d: norm([(i ? 1 : -1) * 0.3 * crouched, -1, 0]).map(r3), up: r3(crouched) } : { on: false };
      const d = norm(sub(W(seen(s.ankle) ? s.ankle : s.knee), W(s.hip))).map(r3);
      return crouched ? { on: true, d, up: r3(crouched) } : { on: true, d };
    });

    return {
      body: { x: r3(body.x), y: r3(body.y), roll: r3(body.roll), yaw: r3(body.yaw), pitch: r3(body.pitch) },
      head: { yaw: r3(head.yaw), pitch: r3(head.pitch), roll: r3(head.roll) },
      arms,
      legs,
      drawn,
      drawnHands,
      raw: {
        cutOff: guess > 0.5,
        head: { src: headAbs.src, yaw: hy, pitch: hp },
        body: { yaw: turn, roll: Math.atan2(shR[1] - shL[1], shR[0] - shL[0]) },
        base: { sw, y: mid[1], fz, pitch: hipW > 0.5 ? spinePitch : null },
      },
    };
  }

  // Remember how you sit facing the camera, so "straight ahead" is straight ahead.
  function calibrate() {
    if (!lastResult) return false;
    const r = lastResult.pose.raw;
    calib[r.head.src] = { yaw: r.head.yaw, pitch: r.head.pitch };
    calib.body = r.body;
    base = { ...r.base, fixed: true };
    baseT = lastT;
    saveCalib(calib);
    return true;
  }
  function resetCalibration() {
    Object.assign(calib, freshCalib());
    base = null;
    saveCalib(calib);
  }

  onStatus('');
  function close() {
    closed = true;
    for (const lane of [pose, hand, faceLm]) if (lane) lane.close();
  }
  return { detect, settings, close, ready: () => !pose.busy, level: () => level, calibrate, resetCalibration, has: { hands: !!hand, face: !!faceLm } };
}

const freshCalib = () => ({ body: null, face: { yaw: 0, pitch: 0 }, pose: { yaw: 0, pitch: 0.33 } });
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
