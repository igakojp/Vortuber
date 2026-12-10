// Run with: npm install && npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { solve, solveFace, Smoother, emptyPose, P } from '../web/js/solver.js';

const DOWN = new Vector3(0, -1, 0);
const opts = { mirror: false, elbows: true, wrists: false, fullBody: false, calibration: null };

// Build MediaPipe-style landmarks from avatar-space points (+x = subject's left, +y up, +z to camera).
function mp(v, visibility = 1) { return { x: v[0], y: -v[1], z: -v[2], visibility }; }

function body(overrides = {}) {
  const pts = Array.from({ length: 33 }, () => [0, 0, 0]);
  pts[P.lShoulder] = [0.2, 0.5, 0];  pts[P.rShoulder] = [-0.2, 0.5, 0];
  pts[P.lElbow] = [0.2, 0.2, 0];     pts[P.rElbow] = [-0.2, 0.2, 0];
  pts[P.lWrist] = [0.2, -0.1, 0];    pts[P.rWrist] = [-0.2, -0.1, 0];
  pts[P.lHip] = [0.1, 0, 0];         pts[P.rHip] = [-0.1, 0, 0];
  Object.assign(pts, overrides);
  const world = pts.map((p) => mp(p));
  return { worldLandmarks: [world], landmarks: [world.map((l) => ({ ...l }))] };
}

const dirOf = (q) => DOWN.clone().applyQuaternion(new Quaternion().fromArray(q));
const near = (v, e, msg) => assert.ok(v.distanceTo(new Vector3(...e)) < 1e-3, `${msg}: got ${v.toArray().map((n) => n.toFixed(3))}`);

test('arms hanging down give the rest pose', () => {
  const out = solve({ pose: body(), face: null, width: 640, height: 480 }, opts);
  assert.ok(out.tracked.body && out.tracked.armL && out.tracked.armR);
  near(dirOf(out.arms.l.upper), [0, -1, 0], 'left upper');
  near(dirOf(out.arms.r.lower), [0, -1, 0], 'right lower');
  near(dirOf(out.torso), [0, -1, 0], 'torso');
});

test('left arm raised sideways points the avatar arm to +x', () => {
  const out = solve({ pose: body({ [P.lElbow]: [0.5, 0.5, 0], [P.lWrist]: [0.8, 0.5, 0] }), width: 640, height: 480 }, opts);
  near(dirOf(out.arms.l.upper), [1, 0, 0], 'left upper');
  near(dirOf(out.arms.l.lower), [0, -1, 0], 'left lower (straight)');
});

test('forearm bent towards the camera', () => {
  const out = solve({ pose: body({ [P.lWrist]: [0.2, 0.2, 0.3] }), width: 640, height: 480 }, opts);
  near(dirOf(out.arms.l.lower), [0, 0, 1], 'left lower');
});

test('elbows off: one straight limb from shoulder to wrist', () => {
  const out = solve({ pose: body({ [P.lWrist]: [0.2, 0.2, 0.3] }), width: 640, height: 480 }, { ...opts, elbows: false });
  near(dirOf(out.arms.l.upper), [0, -0.3, 0.3].map((n) => n / Math.hypot(0.3, 0.3)), 'upper');
  near(dirOf(out.arms.l.lower), [0, -1, 0], 'lower stays straight');
});

test('mirror mode moves the raised arm to the other side', () => {
  const out = solve({ pose: body({ [P.lElbow]: [0.5, 0.5, 0], [P.lWrist]: [0.8, 0.5, 0] }), width: 640, height: 480 },
    { ...opts, mirror: true });
  near(dirOf(out.arms.r.upper), [-1, 0, 0], 'avatar right arm');
  near(dirOf(out.arms.l.upper), [0, -1, 0], 'avatar left arm rests');
});

test('arms not visible are not tracked', () => {
  const b = body();
  b.landmarks[0][P.lElbow].visibility = 0.1;
  const out = solve({ pose: b, width: 640, height: 480 }, opts);
  assert.equal(out.tracked.armL, false);
  assert.equal(out.tracked.armR, true);
});

function faceLandmarks(yaw = 0) {
  // Image coordinates (0..1). Head turned by `yaw` around the vertical axis.
  const lms = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const put = (i, ax, ay, az) => {
    const x = ax * Math.cos(yaw) + az * Math.sin(yaw);
    const z = -ax * Math.sin(yaw) + az * Math.cos(yaw);
    lms[i] = { x: 0.5 + x, y: 0.5 - ay, z: -z }; // avatar space -> image space
  };
  put(263, 0.1, 0, 0);  // left eye outer (subject's left = +x)
  put(33, -0.1, 0, 0);  // right eye outer
  put(10, 0, 0.15, 0);  // forehead
  put(152, 0, -0.15, 0); // chin
  return lms;
}

test('head facing the camera is identity; turning left turns towards +x', () => {
  const straight = solve({ face: { faceLandmarks: [faceLandmarks(0)], faceBlendshapes: [] }, width: 100, height: 100 }, opts);
  near(new Vector3(0, 0, 1).applyQuaternion(new Quaternion().fromArray(straight.head)), [0, 0, 1], 'forward');
  const turned = solve({ face: { faceLandmarks: [faceLandmarks(0.5)], faceBlendshapes: [] }, width: 100, height: 100 }, opts);
  const fwd = new Vector3(0, 0, 1).applyQuaternion(new Quaternion().fromArray(turned.head));
  assert.ok(fwd.x > 0.4, `nose should point to +x, got ${fwd.x}`);
  const mirrored = solve({ face: { faceLandmarks: [faceLandmarks(0.5)], faceBlendshapes: [] }, width: 100, height: 100 }, { ...opts, mirror: true });
  const fwdM = new Vector3(0, 0, 1).applyQuaternion(new Quaternion().fromArray(mirrored.head));
  assert.ok(fwdM.x < -0.4, `mirrored nose should point to -x, got ${fwdM.x}`);
});

test('blendshapes map to the right eye, and mirror swaps them', () => {
  const cats = [{ categoryName: 'eyeBlinkLeft', score: 0.9 }, { categoryName: 'jawOpen', score: 0.5 }];
  const f = solveFace(cats, false);
  assert.equal(f.blinkL, 0.9); assert.equal(f.blinkR, 0);
  assert.ok(f.mouth > 0.7);
  const m = solveFace(cats, true);
  assert.equal(m.blinkR, 0.9); assert.equal(m.blinkL, 0);
});

test('smoother moves towards the target and zero smoothing is instant', () => {
  const s = new Smoother();
  const a = emptyPose(); a.tracked.face = true;
  s.update(a, 0.5, 1 / 30);
  const b = structuredClone(a); b.face.smile = 1;
  const half = s.update(b, 0.5, 1 / 30).face.smile;
  assert.ok(half > 0 && half < 1);
  assert.equal(new Smoother().update(a, 0, 1 / 30) && s.update(b, 0, 1 / 30).face.smile, 1);
});
