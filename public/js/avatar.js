// Loads a Vortex avatar (body, colors, clothes, face, accessories) and poses it from tracking data.
// Vortex bodies have a simple rig: HumanoidRootPart > Torso > Head / Right Arm / Left Arm / Right Leg / Left Leg.
// The arms are "floating": each arm piece lies along the line from your elbow to your wrist,
// so it is free to leave the shoulder. That keeps the hands on target even though Vortex arms are short and stiff.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';

const API = '/vortex';
const BASE_YAW = Math.PI; // Vortex models face -Z; turn them toward the camera

// Vortex material names -> which body color slot they use, and which take clothing pictures.
const COLOR_SLOT = {
  'Material.002': 0, // head
  'Material.001': 1, 'Material.003': 1, // torso
  'Material.004': 2, // left arm
  'Material.005': 3, // right arm
  'Material.007': 4, // left leg
  'Material.008': 5, // right leg
};
const SHIRT_MATS = new Set(['Material.001', 'Material.003', 'Material.004', 'Material.005']);
const PANT_MATS = new Set(['Material.007', 'Material.008']);
const HEAD_MAT = 'Material.002';
const DEFAULT_COLORS = ['#f4d03f', '#1f6fd0', '#f4d03f', '#f4d03f', '#8de02f', '#8de02f'];

const PARTS = {
  root: /humanoidrootpart/i,
  torso: /^torso$/i,
  head: /^head$/i,
  rarm: /^right.?arm$/i,
  larm: /^left.?arm$/i,
  rleg: /^right.?leg$/i,
  lleg: /^left.?leg$/i,
};

// Clothing pictures are painted over the body color using their own transparency.
const clothShader = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    #ifdef USE_MAP
      vec4 texel = texture2D(map, vMapUv);
      diffuseColor.rgb = mix(diffuseColor.rgb, texel.rgb, texel.a);
      diffuseColor.a = 1.0;
    #endif`);
};
// The face picture only goes on the front of the head (the model's vertex color marks the front).
const faceShader = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '');
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    #ifdef USE_MAP
      vec4 texel = texture2D(map, vec2(1.0 - vMapUv.x, vMapUv.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, texel.rgb, texel.a * vColor.r);
      diffuseColor.a = 1.0;
    #endif`);
};

const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

function loadTexture(id) {
  return new Promise((resolve) => {
    texLoader.load(`${API}/api/clothing/image/${id}?r=2`, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.anisotropy = 4;
      resolve(tex);
    }, undefined, () => resolve(null));
  });
}

async function loadAccessories(ids) {
  if (!ids.length) return [];
  const res = await fetch(`${API}/api/meshes?ids=${ids.join(',')}`);
  if (!res.ok) return [];
  const data = await res.json();
  const out = [];
  for (const id of ids) {
    const entry = data[id];
    if (!entry || !entry.data) continue;
    const bin = atob(entry.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    try { out.push(await gltfLoader.parseAsync(bytes.buffer, '')); } catch { /* skip broken item */ }
  }
  return out;
}

export async function fetchOutfit(userId) {
  const res = await fetch(`${API}/api/users/${Number(userId)}/outfit`);
  if (!res.ok) throw new Error(res.status === 404 ? 'No Vortex user with that ID' : `Vortex answered ${res.status}`);
  return res.json();
}

export async function searchUsers(q) {
  const res = await fetch(`${API}/api/users/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) return [];
  const list = await res.json();
  return (Array.isArray(list) ? list : []).filter((u) => Number.isInteger(u.id));
}

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const lerp = (a, b, t) => a + (b - a) * t;

// An orthonormal frame from a "down" direction d and a "side" hint s (s is made perpendicular to d).
function frameFrom(d, s) {
  const dn = d.clone().normalize();
  let sn = s.clone().sub(dn.clone().multiplyScalar(s.dot(dn)));
  if (sn.lengthSq() < 1e-6) {
    sn = Math.abs(dn.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    sn.sub(dn.clone().multiplyScalar(sn.dot(dn)));
  }
  sn.normalize();
  const c = new THREE.Vector3().crossVectors(sn, dn);
  return new THREE.Matrix4().makeBasis(sn, dn, c);
}
const REST_FRAME = frameFrom(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1));
const REST_FRAME_INV = REST_FRAME.clone().transpose();

export function createStage(canvas, { transparent = true, maxFps = 0 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: transparent, premultipliedAlpha: false, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(1.5, 2, 3);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5);
  fill.position.set(-2, 0.5, 1);
  scene.add(fill);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
  const view = { framing: 'full', zoom: 1, lift: 0, smoothing: 0.5 };

  let avatar = null; // { group, bones, rest, armLen, sides }
  let loadGen = 0;

  // Live (smoothed) pose and the latest target pose.
  const restArm = () => ({ on: false, rel: null, d: new THREE.Vector3(0, -1, 0), s: new THREE.Vector3(0, 0, 1) });
  let target = null;
  const live = { bodyX: 0, bodyY: 0, roll: 0, yaw: 0, pitch: 0, legs: [new THREE.Quaternion(), new THREE.Quaternion()], hYaw: 0, hPitch: 0, hRoll: 0, arms: [restArm(), restArm()] };

  function resize() {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    placeCamera();
  }

  function placeCamera() {
    const upper = view.framing === 'upper';
    const centerY = (upper ? 4.1 : 3.3) + view.lift;
    const height = (upper ? 4.6 : 8.6) / view.zoom;
    const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(height / 2 / halfTan, (height * 0.62) / 2 / (halfTan * camera.aspect));
    camera.position.set(0, centerY, dist);
    camera.lookAt(0, centerY, 0);
  }

  function setView(v) {
    Object.assign(view, v);
    placeCamera();
  }

  async function loadOutfit(outfit) {
    const gen = ++loadGen;
    const type = outfit.body_type === 'female' ? 'female' : 'male';
    const colors = Array.isArray(outfit.body_colors) && outfit.body_colors.length >= 6 ? outfit.body_colors : DEFAULT_COLORS;
    const accIds = Array.isArray(outfit.accessory_ids) ? outfit.accessory_ids : [];
    const [gltf, shirt, pant, face, accessories] = await Promise.all([
      gltfLoader.loadAsync(`${API}/assets/${type}.glb`),
      outfit.shirt_id != null ? loadTexture(outfit.shirt_id) : null,
      outfit.pant_id != null ? loadTexture(outfit.pant_id) : null,
      outfit.face_id != null ? loadTexture(outfit.face_id) : null,
      loadAccessories(accIds).catch(() => []),
    ]);
    if (gen !== loadGen) return;

    const group = new THREE.Group();
    const body = gltf.scene;
    body.rotation.y = BASE_YAW;
    group.add(body);

    const headMats = [];
    const seen = new Set();
    body.traverse((node) => {
      if (!node.isMesh) return;
      node.frustumCulled = false; // skinned parts move far from their rest bounds
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        if (seen.has(mat.uuid)) continue;
        seen.add(mat.uuid);
        const slot = COLOR_SLOT[mat.name];
        if (slot != null) mat.color.set(colors[slot]);
        if (SHIRT_MATS.has(mat.name) || PANT_MATS.has(mat.name)) {
          mat.vertexColors = false;
          mat.transparent = false;
          mat.map = SHIRT_MATS.has(mat.name) ? shirt : pant;
          mat.onBeforeCompile = clothShader;
        } else if (mat.name === HEAD_MAT) {
          mat.vertexColors = true;
          mat.transparent = false;
          mat.map = face;
          mat.onBeforeCompile = faceShader;
          headMats.push(mat);
        } else {
          mat.vertexColors = false;
          mat.map = null;
        }
        mat.needsUpdate = true;
      }
    });

    // Find the rig.
    let skinned = null;
    body.traverse((n) => { if (n.isSkinnedMesh && !skinned) skinned = n; });
    const allBones = skinned ? skinned.skeleton.bones : [];
    const bones = {};
    for (const [k, re] of Object.entries(PARTS)) bones[k] = allBones.find((b) => re.test(b.name.replace(/_/g, ' ')));
    group.updateMatrixWorld(true);

    // Accessories sit in the same space as the body; each follows the bone of the nearest body point.
    for (const acc of accessories) {
      const obj = acc.scene;
      obj.rotation.y = BASE_YAW;
      obj.traverse((n) => {
        if (!n.isMesh) return;
        n.frustumCulled = false;
        for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
          if (!m.transparent) continue;
          m.transparent = false;
          m.depthWrite = true;
          m.alphaTest = 0.5;
          m.needsUpdate = true;
        }
      });
      group.add(obj);
    }
    group.updateMatrixWorld(true);

    // Measure every body part at rest (world space), per bone.
    const boxes = new Map();
    const v = new THREE.Vector3();
    body.traverse((m) => {
      if (!m.isSkinnedMesh) return;
      const si = m.geometry.attributes.skinIndex;
      const sw = m.geometry.attributes.skinWeight;
      const pos = m.geometry.attributes.position;
      if (!si || !sw) return;
      for (let i = 0; i < pos.count; i++) {
        let top = 0;
        for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, top)) top = k;
        const bone = m.skeleton.bones[si.getComponent(i, top)];
        m.getVertexPosition(i, v);
        m.localToWorld(v);
        if (!boxes.has(bone)) boxes.set(bone, new THREE.Box3());
        boxes.get(bone).expandByPoint(v);
      }
    });

    for (const acc of accessories) {
      const obj = acc.scene;
      const center = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
      let best = Infinity;
      let bone = bones.torso || allBones[0];
      for (const [b, box] of boxes) {
        const d = box.distanceToPoint(center);
        if (d < best) { best = d; bone = b; }
      }
      if (bone) bone.attach(obj);
    }

    const rest = {};
    for (const [k, b] of Object.entries(bones)) {
      if (!b) continue;
      const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
      rest[k] = {
        q: b.quaternion.clone(),
        pos: b.position.clone(),
        parentQ: pq,
        parentQInv: pq.clone().invert(),
        worldPos: b.getWorldPosition(new THREE.Vector3()),
        worldQ: b.getWorldQuaternion(new THREE.Quaternion()),
        worldScale: b.getWorldScale(new THREE.Vector3()),
      };
    }
    const torsoRestInv = bones.torso ? bones.torso.matrixWorld.clone().invert() : new THREE.Matrix4();

    // Arms: which one is on the left of the screen, where its hand end and shoulder end are.
    let armLen = 2;
    let armWidth = 1;
    const sides = [];
    for (const k of ['rarm', 'larm']) {
      const b = bones[k];
      const box = b && boxes.get(b);
      if (!box) continue;
      const c = box.getCenter(new THREE.Vector3());
      armLen = box.max.y - box.min.y;
      armWidth = box.max.x - box.min.x;
      sides.push({
        key: k,
        x: c.x,
        hand: new THREE.Vector3(c.x, box.min.y, c.z),
        shoulder: new THREE.Vector3(c.x, box.max.y, c.z),
        // shoulder point in torso-local space, so it follows the torso when it leans
        shoulderLocal: new THREE.Vector3(c.x, box.max.y, c.z).applyMatrix4(torsoRestInv),
      });
    }
    sides.sort((a, b) => a.x - b.x); // [screen-left, screen-right]

    // The body bends at the hips: the bottom middle of the torso. Each leg hangs from its own top.
    const torsoBox = bones.torso && boxes.get(bones.torso);
    const hip = torsoBox ? torsoBox.getCenter(new THREE.Vector3()).setY(torsoBox.min.y) : new THREE.Vector3(0, 2, 0);
    const legs = ['rleg', 'lleg'].filter((k) => bones[k] && boxes.get(bones[k])).map((k) => {
      const box = boxes.get(bones[k]);
      return { key: k, top: box.getCenter(new THREE.Vector3()).setY(box.max.y) };
    }).sort((a, b) => a.top.x - b.top.x); // [screen-left, screen-right]

    // How far forward a hand must be to pass in front of the body, and where the head ends.
    const size = (b) => (b && boxes.get(b) ? boxes.get(b).getSize(new THREE.Vector3()) : new THREE.Vector3(1, 1, 1));
    const front = (Math.max(size(bones.torso).z, size(bones.head).z) + armWidth) / 2;
    const headTop = bones.head && boxes.get(bones.head) ? boxes.get(bones.head).max.y : Infinity;

    if (avatar) scene.remove(avatar.group);
    scene.add(group);
    avatar = { group, bones, rest, armLen, armWidth, front, headTop, sides, hip, legs, type, headMats, face };
    showFace();
    live.arms = [restArm(), restArm()];
    resize();
  }

  async function loadUser(userId) {
    const outfit = await fetchOutfit(userId);
    await loadOutfit(outfit);
    return outfit;
  }

  // Turn a bone by a rotation given in world (screen) axes, on top of its rest pose.
  function turnBone(key, euler) {
    const b = avatar.bones[key];
    const r = avatar.rest[key];
    if (!b || !r) return;
    const e = new THREE.Quaternion().setFromEuler(euler);
    const local = r.parentQInv.clone().multiply(e).multiply(r.parentQ);
    b.quaternion.copy(local.multiply(r.q));
  }

  // Turn a body part by q (world axes) around a point of it, and put that point at `to`.
  const tmpM = new THREE.Matrix4();
  function placeBone(key, point, to, q) {
    const b = avatar.bones[key];
    const r = avatar.rest[key];
    if (!b || !r) return;
    const worldQ = q.clone().multiply(r.worldQ);
    const worldPos = to.clone().add(r.worldPos.clone().sub(point).applyQuaternion(q));
    b.parent.updateWorldMatrix(true, false);
    tmpM.compose(worldPos, worldQ, r.worldScale);
    tmpM.premultiply(new THREE.Matrix4().copy(b.parent.matrixWorld).invert());
    tmpM.decompose(b.position, b.quaternion, b.scale);
  }

  // Place an arm in world space: its hand end at `hand`, pointing along d, twisted by s.
  function placeArm(side, hand, d, s) {
    const rot = frameFrom(d, s).multiply(REST_FRAME_INV);
    placeBone(side.key, side.hand, hand, new THREE.Quaternion().setFromRotationMatrix(rot));
  }

  // The torso bends at the hips. The legs stay under it, turning only partly, unless they are tracked.
  const DOWN = new THREE.Vector3(0, -1, 0);
  function placeBody(legPose, k) {
    const { hip, legs, group } = avatar;
    const hipNow = hip.clone().add(group.position);
    placeBone('torso', hip, hipNow, new THREE.Quaternion().setFromEuler(new THREE.Euler(live.pitch, live.yaw, live.roll, 'YXZ')));
    const pelvis = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, live.yaw * 0.5, live.roll * 0.25, 'YXZ'));
    legs.forEach((leg, i) => {
      const want = legPose && legPose[i];
      const goal = want && want.on
        ? new THREE.Quaternion().setFromUnitVectors(DOWN, V(want.d).normalize()).multiply(pelvis)
        : pelvis;
      live.legs[i].slerp(goal, k);
      placeBone(leg.key, leg.top, hipNow.clone().add(leg.top.clone().sub(hip).applyQuaternion(pelvis)), live.legs[i]);
    });
  }
  // Vortex bodies are much wider than people. Between the shoulders, stretch the movement so the middle of
  // your chest is the middle of the avatar; past the shoulders, use arm lengths (an arm is 1.75 shoulder widths).
  function handX(x, half, L) {
    const a = Math.abs(x);
    return Math.sign(x) * (a < 0.5 ? a * 2 * half : half + ((a - 0.5) / 1.75) * L);
  }

  // Where both hands should go, in world space. An arm that is not tracked gives null.
  function handGoals(arms, shoulders, crossed) {
    const { armLen: L, armWidth, front, headTop, sides } = avatar;
    if (sides.length < 2) return [null, null];
    const midX = (shoulders[0].x + shoulders[1].x) / 2;
    const half = (sides[1].x - sides[0].x) / 2;
    const goals = shoulders.map((sh, i) => {
      const a = arms && arms[i];
      if (!a || !a.on) return null;
      const x = handX(a.rel[0], half, L);
      const g = new THREE.Vector3(midX + x, sh.y + a.rel[1] * L, sh.z + a.rel[2] * L);
      // Keep hands that cross the body in front of it.
      const inside = THREE.MathUtils.smoothstep(half - Math.abs(x), 0, half * 0.5);
      const below = 1 - THREE.MathUtils.smoothstep(g.y, headTop, headTop + 0.6);
      g.z = Math.max(g.z, lerp(g.z, sh.z + front, inside * below));
      return g;
    });
    // Side by side, the two arms touch instead of sinking into each other. End to end, they may meet.
    if (goals[0] && goals[1]) {
      // Push mostly sideways, and keep each hand on its side until the arms are clearly crossed. Otherwise
      // the smallest wobble would throw touching hands from one side to the other.
      const apart = goals[1].clone().sub(goals[0]);
      const order = crossed ? -1 : 1;
      const between = apart.clone();
      apart.set(order * Math.max(apart.x * order, 0.5 * armWidth), apart.y * 0.5, apart.z * 0.5).normalize();
      const facing = Math.min(1, Math.abs(V(arms[0].d).sub(V(arms[1].d)).dot(apart)) / 2);
      const push = (armWidth * (1 - facing) - between.dot(apart)) / 2;
      if (push > 0) { goals[0].addScaledVector(apart, -push); goals[1].addScaledVector(apart, push); }
    }
    return goals;
  }

  function setPose(p) { target = p; }

  // ---- Talking face: a second Vortex face shown while the player speaks ----
  let talkId = null;
  let talkTex = null;
  let talking = false;

  function showFace() {
    if (!avatar) return;
    const map = talking && talkTex ? talkTex : avatar.face;
    for (const mat of avatar.headMats) {
      if (mat.map === map) continue;
      if (!mat.map !== !map) mat.needsUpdate = true; // the shader differs with and without a picture
      mat.map = map;
    }
  }

  async function setTalkFace(id) {
    if (id === talkId) return;
    talkId = id;
    const tex = id == null ? null : await loadTexture(id);
    if (id !== talkId) return; // another face was picked meanwhile
    if (tex) renderer.initTexture(tex); // upload now, so the first word doesn't stutter
    talkTex = tex;
    showFace();
  }

  function setTalking(on) {
    if (on === talking) return;
    talking = on;
    showFace();
  }

  function step(dt) {
    if (!avatar) return;
    const k = 1 - Math.pow(Math.max(0.001, view.smoothing * 0.9), dt * 10); // higher smoothing = slower follow
    const t = target;
    const L = avatar.armLen;

    live.bodyX = lerp(live.bodyX, t ? t.body.x * L : 0, k);
    live.bodyY = lerp(live.bodyY, t ? (t.body.y || 0) * L : 0, k);
    live.pitch = lerp(live.pitch, t ? t.body.pitch || 0 : 0, k);
    live.roll = lerp(live.roll, t ? t.body.roll : 0, k);
    live.yaw = lerp(live.yaw, t ? t.body.yaw : 0, k);
    live.hYaw = lerp(live.hYaw, t ? t.head.yaw : 0, k);
    live.hPitch = lerp(live.hPitch, t ? t.head.pitch : 0, k);
    live.hRoll = lerp(live.hRoll, t ? t.head.roll : 0, k);

    const { bones, rest } = avatar;
    if (bones.root && rest.root) bones.root.position.copy(rest.root.pos);
    avatar.group.position.set(live.bodyX, live.bodyY, 0);
    placeBody(t && t.legs, k);
    turnBone('head', new THREE.Euler(live.hPitch, live.hYaw, live.hRoll, 'YXZ'));
    avatar.group.updateMatrixWorld(true);

    const shoulders = avatar.sides.map((side) => (bones.torso ? side.shoulderLocal.clone().applyMatrix4(bones.torso.matrixWorld) : side.shoulder.clone()));
    const goals = handGoals(t && t.arms, shoulders, t && t.crossed);
    avatar.sides.forEach((side, i) => {
      const a = live.arms[i];
      const want = t && t.arms && t.arms[i];
      const shoulderNow = shoulders[i];
      const restRel = new THREE.Vector3(0, -L, 0);
      const goalRel = goals[i] ? goals[i].clone().sub(shoulderNow) : restRel;
      const goalD = want && want.on ? V(want.d) : new THREE.Vector3(0, -1, 0);
      const goalS = want && want.on ? V(want.s) : new THREE.Vector3(0, 0, 1);
      if (!a.rel) a.rel = restRel.clone();
      const ka = want && want.on ? k : k * 0.5; // drift back to the side more gently
      a.rel.lerp(goalRel, ka);
      a.d.lerp(goalD, ka).normalize();
      a.s.lerp(goalS, ka).normalize();
      placeArm(side, shoulderNow.add(a.rel), a.d, a.s);
    });
    avatar.group.updateMatrixWorld(true);
  }

  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    if (maxFps && now - last < 1000 / maxFps - 4) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    step(dt);
    renderer.render(scene, camera);
  }
  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(loop);

  return { loadUser, loadOutfit, setPose, setView, setTalkFace, setTalking, resize, get loaded() { return !!avatar; } };
}
