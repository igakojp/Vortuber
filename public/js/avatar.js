// Loads a Vortex avatar (body, colors, clothes, face, accessories) and poses it from tracking data.
// Vortex bodies have a simple rig: HumanoidRootPart > Torso > Head / Right Arm / Left Arm / Right Leg / Left Leg.
// The arms are "floating": each arm piece lies along the line from your elbow to your wrist,
// so it is free to leave the shoulder. That keeps the hands on target even though Vortex arms are short and stiff.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { createKeyboard, makeReflections, keyName, EFFECT_USES } from './keyboard.js';
import { createMouse } from './mouse.js';
import { createCounter, createSparks } from './rhythm.js';
import { createGlitch } from './glitch.js';
import { createChair } from './chair.js';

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

export const faceUrl = (id) => `${API}/api/clothing/image/${id}?r=2`; // the picture of a Vortex item

function loadTexture(id) {
  return new Promise((resolve) => {
    texLoader.load(faceUrl(id), (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.anisotropy = 16;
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

// Only what decides how the avatar looks. The same outfit always gives the same text.
export function tidyOutfit(o) {
  const ids = Array.isArray(o.accessory_ids) ? o.accessory_ids : [];
  return { body_type: o.body_type === 'female' ? 'female' : 'male', body_colors: Array.isArray(o.body_colors) && o.body_colors.length >= 6 ? o.body_colors.slice(0, 6) : DEFAULT_COLORS,
    shirt_id: o.shirt_id ?? null, pant_id: o.pant_id ?? null, face_id: o.face_id ?? null, accessory_ids: [...ids].sort((a, b) => a - b) };
}

export async function searchUsers(q) {
  const res = await fetch(`${API}/api/users/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) return [];
  const list = await res.json();
  return (Array.isArray(list) ? list : []).filter((u) => Number.isInteger(u.id));
}

// Colors stay as they are, but very bright ones level off gently, so that white things keep their shape.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `
  vec3 CustomToneMapping( vec3 color ) {
    float top = max( color.r, max( color.g, color.b ) );
    return top > 0.7 ? color * ( ( 1.0 - 0.3 * exp( ( 0.7 - top ) / 0.3 ) ) / top ) : color;
  }`);

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const lerp = (a, b, t) => a + (b - a) * t;

// Moves now[key] to a goal like a spring that never overshoots: it picks up speed and slows down, instead of jumping
// off at full speed whenever the goal changes. speed keeps how fast each value moves.
function glide(now, speed, key, goal, w, dt) {
  const off = now[key] - goal, v = speed[key] || 0, e = Math.exp(-w * dt), s = (v + w * off) * dt;
  now[key] = goal + (off + s) * e;
  speed[key] = (v - w * s) * e;
}
const glideTo = (now, speed, goal, w, dt) => { for (const key of ['x', 'y', 'z']) glide(now, speed, key, goal[key], w, dt); };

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
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: transparent, premultipliedAlpha: true, preserveDrawingBuffer: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const around = new THREE.Group(); // turns the whole avatar, for VR
  scene.add(around);
  const reflections = makeReflections(renderer);
  scene.environment = reflections;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xa9adb8, 1.3));
  const sun = (strength, x, y, z) => {
    const light = new THREE.DirectionalLight(0xffffff, strength);
    light.target.position.set(0, 3.5, 0.5);
    light.position.set(x, y, z).setLength(12).add(light.target.position);
    scene.add(light, light.target);
    return light;
  };
  const key = sun(1.9, 1.5, 2.4, 3);
  sun(0.45, -2, 0.5, 1); // fills the other side
  sun(0.8, -1.5, 2, -3); // from behind: a thin bright edge that sets it apart from the background
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 5.5, bottom: -5.5, near: 2, far: 22 });
  key.shadow.normalBias = 0.03;
  key.shadow.bias = -0.0008;
  key.shadow.radius = 4;
  // What the lit keys throw on the avatar.
  const spills = [0, 1, 2].map(() => { const light = new THREE.PointLight(0xffffff, 0, 5, 1.6); scene.add(light); return light; });

  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
  const view = { framing: 'full', zoom: 1, lift: 0, across: 0, shift: 0, group: false, smoothing: 0.5, home: null };
  // shift: to the side for someone in a group, 1 is half of a 16:9 picture. across: you moved everything that far to the right.
  // home: the framing and zoom of the one whose avatar it is. What the body does follows those, so it's the same on every PC.
  let clockBy = 0; // added to the time here, for the avatar of a friend
  const clockNow = () => Date.now() + clockBy;

  let avatar = null; // { group, bones, rest, armLen, sides }
  let loadGen = 0;

  // Live (smoothed) pose and the latest target pose.
  const restArm = () => ({ on: false, rel: null, d: new THREE.Vector3(0, -1, 0), s: new THREE.Vector3(0, 0, 1), speed: { rel: {}, d: {}, s: {} } });
  let target = null;
  let tracked = null; // what the camera or VR says. target is the same, unless the avatar glitches.
  let glitch = null; // { at, wild, poseAt } while that is on
  let broken = null; // the pose while it is broken. In between it is fine for a few seconds.
  const live = { bodyX: 0, bodyY: 0, roll: 0, yaw: 0, pitch: 0, legs: [new THREE.Quaternion(), new THREE.Quaternion()], legsTo: [new THREE.Quaternion(), new THREE.Quaternion()], up0: 0, up1: 0, turn: 0, swing: 0, swingSpeed: 0, talk: 0, free: 1, sit: 0, chair: 0, hYaw: 0, hPitch: 0, hRoll: 0, busy: 0, glance: 0, look: 0, tap: 0, arms: [restArm(), restArm()] };
  const speed = {}; // of the values in live

  let sharp = 0; // draw at least this many lines
  let record = null; // { size, onPicture } while recording: the picture has exactly that size then
  function resize() {
    const [w, h] = record ? record.size : [canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height];
    const most = Math.sqrt((4096 * 2304) / (w * h)); // more is too much for the graphics card
    const normal = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(record ? 1 : Math.max(normal, Math.min(sharp / h, most)));
    renderer.setSize(w, h, false);
    aspect = w / h;
    placeCamera();
  }

  function setSharp(lines) {
    if (lines === sharp) return;
    sharp = lines;
    resize();
  }

  // Draws at exactly this size and calls onPicture after every picture. null goes back to the size on the screen.
  function capture(size, onPicture) {
    record = size && { size, onPicture };
    resize();
  }

  let aspect = 1;
  let seen = 8.6; // how much of the world fits in the picture, from top to bottom
  function placeCamera() {
    camera.aspect = aspect;
    const upper = view.framing === 'upper';
    const centerY = (upper ? 4.1 : 3.3) + view.lift;
    const height = (upper ? 4.6 : 8.6) / view.zoom;
    const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // A group needs the width of a 16:9 picture. In a narrower one everything gets smaller, so they stand just as far apart.
    const fits = Math.min(1, aspect / (view.group && !record ? 16 / 9 : 0.62));
    seen = height / fits;
    const dist = seen / 2 / halfTan;
    camera.position.set(0, centerY, dist);
    camera.lookAt(0, centerY, 0);
    // Moves the picture instead of the camera, so the avatar still faces the viewers.
    // A recording only has you in it, so there you stay in the middle.
    const aside = (record ? 0 : (view.shift * (16 / 9) * fits) / aspect) + view.across / ((seen * aspect) / 2);
    if (aside) camera.setViewOffset(2000, 1000, -aside * 1000, 0, 2000, 1000); else if (camera.view) camera.clearViewOffset();
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  function setView(v) {
    Object.assign(view, v);
    placeCamera();
    setKeyboard(desk);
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
      node.castShadow = node.receiveShadow = true;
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
        mat.envMapIntensity = 0.4;
        mat.shadowSide = THREE.DoubleSide; // no light comes through where the arms touch the body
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
        n.castShadow = n.receiveShadow = true;
        for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
          m.envMapIntensity = m.metalness > 0.5 ? 1.2 : 0.4;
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
    const armPoints = { rarm: [], larm: [] };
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
        const arm = bone && (bone === bones.rarm ? armPoints.rarm : bone === bones.larm ? armPoints.larm : null);
        if (arm) arm.push(v.clone());
      }
    });

    // Points of things worn in front of the belly, which the keyboard has to stay clear of.
    const worn = [];
    for (const acc of accessories) {
      acc.scene.traverse((n) => {
        const pos = n.isMesh && n.geometry.attributes.position;
        for (let i = 0; pos && i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(n.matrixWorld);
          if (v.z > 0.6 && v.y > 1 && v.y < 3.3) worn.push(v.clone());
        }
      });
    }

    // How far things worn on the back stick out, for the back of the chair.
    let behind = boxes.get(bones.torso)?.min.z ?? -0.5;
    for (const acc of accessories) {
      acc.scene.traverse((n) => {
        const pos = n.isMesh && n.geometry.attributes.position;
        for (let i = 0; pos && i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(n.matrixWorld);
          if (v.y > 1.6 && v.y < 5.2 && Math.abs(v.x) < 1.2) behind = Math.min(behind, v.z);
        }
      });
    }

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
    // The arm's "fingertip" for typing: the inner back corner of its hand end, seen from the middle of that end.
    sides.forEach((side, i) => {
      const way = new THREE.Vector3(i ? -1 : 1, -1.6, -1);
      const far = armPoints[side.key].reduce((a, b) => (b.dot(way) > a.dot(way) ? b : a));
      side.finger = far.clone().sub(side.hand);
      // The middle of the same edge lies on the mouse.
      way.x *= -1;
      const other = armPoints[side.key].reduce((a, b) => (b.dot(way) > a.dot(way) ? b : a));
      side.palm = far.clone().add(other).multiplyScalar(0.5).sub(side.hand);
    });

    // The body bends at the hips: the bottom middle of the torso. Each leg hangs from its own top.
    const torsoBox = bones.torso && boxes.get(bones.torso);
    const hip = torsoBox ? torsoBox.getCenter(new THREE.Vector3()).setY(torsoBox.min.y) : new THREE.Vector3(0, 2, 0);
    const legs = ['rleg', 'lleg'].filter((k) => bones[k] && boxes.get(bones[k])).map((k) => {
      const box = boxes.get(bones[k]);
      return { key: k, top: box.getCenter(new THREE.Vector3()).setY(box.max.y), long: box.max.y - box.min.y, thick: box.max.z - box.min.z };
    }).sort((a, b) => a.top.x - b.top.x); // [screen-left, screen-right]

    // How far forward a hand must be to pass in front of the body, and where the head ends.
    const size = (b) => (b && boxes.get(b) ? boxes.get(b).getSize(new THREE.Vector3()) : new THREE.Vector3(1, 1, 1));
    const front = (Math.max(size(bones.torso).z, size(bones.head).z) + armWidth) / 2;
    const headTop = bones.head && boxes.get(bones.head) ? boxes.get(bones.head).max.y : Infinity;

    if (avatar) around.remove(avatar.group);
    around.add(group);
    avatar = { group, bones, rest, armLen, armWidth, front, headTop, worn, behind, sides, hip, legs, type, headMats, face };
    showFace();
    live.arms = [restArm(), restArm()];
    setKeyboard(desk);
    makeChair();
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
  function placeBody(legPose, k, idle) {
    const { hip, legs, group } = avatar;
    const hipNow = hip.clone().add(group.position);
    const ground = hipNow.clone().setY(hipNow.y - idle.y); // breathing doesn't lift the legs
    placeBone('torso', hip, hipNow, new THREE.Quaternion().setFromEuler(new THREE.Euler(live.pitch + idle.pitch, live.yaw, live.roll + idle.roll, 'YXZ')));
    const pelvis = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, live.yaw * 0.5, live.roll * 0.25 * (1 - live.sit), 'YXZ'));
    legs.forEach((leg, i) => {
      const want = legPose && legPose[i];
      const goal = want && want.on
        ? new THREE.Quaternion().setFromUnitVectors(DOWN, V(want.d).normalize()).multiply(pelvis)
        : pelvis;
      live.legsTo[i].slerp(goal, k); // twice, so that they start and stop gently
      live.legs[i].slerp(live.legsTo[i], k);
      // Legs don't bend. In VR they slide up into the body instead, so that the feet end up in the right place.
      const top = ground.clone().add(leg.top.clone().sub(hip).applyQuaternion(pelvis));
      top.addScaledVector(DOWN.clone().applyQuaternion(live.legs[i]), -live[`up${i}`] * leg.long);
      if (live.sit < 0.001) { placeBone(leg.key, leg.top, top, live.legs[i]); return; }
      // Sitting, they point forward and lie under the body.
      const h = leg.thick / 2, way = i ? 1 : -1;
      const forward = new THREE.Vector3(way * 0.11, -0.13 + 0.035 * Math.sin((clockNow() % 1e8) / 1100 + i * 1.3), 1).normalize();
      const sitting = pelvis.clone().multiply(new THREE.Quaternion().setFromUnitVectors(DOWN, forward));
      const under = ground.clone().add(leg.top.clone().sub(hip).add(new THREE.Vector3(0, -h, -h)).applyQuaternion(pelvis));
      placeBone(leg.key, leg.top, top.lerp(under, live.sit), live.legs[i].clone().slerp(sitting, live.sit));
    });
  }
  // Vortex bodies are much wider than people. Between the shoulders, stretch the movement so the middle of
  // your chest is the middle of the avatar; past the shoulders, use arm lengths (an arm is 1.75 shoulder widths).
  function handX(x, half, L) {
    const a = Math.abs(x);
    return Math.sign(x) * (a < 0.5 ? a * 2 * half : half + ((a - 0.5) / 1.75) * L);
  }

  // Where both hands should go, in world space. An arm that is not tracked gives null.
  function handGoals(arms, shoulders) {
    const { armLen: L, front, headTop, sides } = avatar;
    if (sides.length < 2) return [null, null];
    const midX = (shoulders[0].x + shoulders[1].x) / 2;
    const half = (sides[1].x - sides[0].x) / 2;
    return shoulders.map((sh, i) => {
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
  }

  function setPose(p) { tracked = p; }

  // at: when it started, or null when it is off. wild: how far it goes, 1 is normal.
  // seed: which glitch it is. Without one, the start decides.
  function setGlitch(at, wild = 1, seed = at) { glitch = at == null ? null : { at, wild, seed, poseAt: glitch?.seed === seed ? glitch.poseAt : createGlitch(seed) }; }
  function glitched() {
    if (!glitch) return null;
    const { framing, zoom } = view.home || view;
    const half = ((framing === 'upper' ? 4.6 : 8.6) / zoom / 2) * (16 / 9); // not the size of this window, so it's the same everywhere
    return glitch.poseAt(Date.now() - glitch.at, { wild: glitch.wild, armLen: avatar.armLen, half, holdsOn: desk.on });
  }

  // ---- Sitting ----
  const LOWER = 0.2; // sitting, the body is a little lower
  const seat = { on: false, type: 'gaming', color: '#7c4dd6' };
  let chair = null, chairMade = '';
  function setSeat(want) { Object.assign(seat, want); makeChair(); }
  function makeChair() {
    if (!avatar?.legs.length) return;
    const how = { type: seat.type, color: seat.color, seat: avatar.hip.y - LOWER - avatar.legs[0].thick, back: Math.max(-2, avatar.behind) - 0.06 };
    const wanted = JSON.stringify(how);
    if (wanted === chairMade) return;
    chairMade = wanted;
    if (chair) { around.remove(chair.group); chair.dispose(); }
    chair = seat.type === 'none' ? null : createChair(how, reflections);
    if (chair) { chair.group.visible = false; around.add(chair.group); }
  }

  // ---- Keyboard: a hand the camera doesn't see types on it ----
  const LEAN = 0.5;
  const desk = {
    on: false, size: 1, side: 0, height: 0, turned: false, form: 'full', language: 'us', pad: undefined, hidden: false,
    effect: 'still', color: '#ffffff', color2: '#101828', speed: 1, bright: 1, glow: true, strip: false, mouse: false, mouseLeft: false, mouseArm: 'type', mouseArea: 'all', mouseEffect: 'still',
    mouseBuild: {}, mouseLook: {}, mouseLight: null, mouseNumbers: false, // see mouse.js
    counter: false, hype: false, // see rhythm.js
    caseColor: '#28292c', keyColor: '#1d1e20', sideColor: '#1d1e20', enterColor: '#1d1e20',
  };
  const MODEL = ['form', 'language', 'pad'];
  const LOOK = ['effect', 'mouseEffect', 'mouseLook', 'color', 'color2', 'speed', 'bright', 'glow', 'strip', 'caseColor', 'keyColor', 'sideColor', 'enterColor'];
  const pick = (names) => JSON.stringify(names.map((n) => desk[n]));
  let made = ''; // which keyboard `board` is, and how it was last painted
  let painted = '';
  let board = null;
  let counter = null; // what counts the keys of a small keypad
  let sparks = null;
  let taps = []; // when keys were pressed in the last second
  let tapped = 0;
  let mouse = null;
  let mouseMade = ''; // which mouse it is
  let mouseOwn = null; // its own light, when it isn't the keyboard's
  // on: the hand belongs on the mouse, unless it is typing. holds: it got there, so the mouse moves. travel: how much it moved just now.
  // x, y: where the mouse should be on its pad (0 to 1), at: where it is. push: extra movement while a game holds the pointer still.
  const pointer = { on: true, x: 0.5, y: 0.5, push: [0, 0], place: '', usedAt: -1e9, movedAt: -1e9,
    holds: false, at: [0.5, 0.5], travel: 0 };
  const REST_AFTER = 1000; // ms without typing before the hand goes back to the mouse
  const mouseHand = () => (desk.turned === desk.mouseLeft ? 0 : 1); // on the screen: 0 is left
  // mouseArm: 'type' also types, 'camera' follows the camera or else rests on the mouse, 'mouse' never leaves the mouse.
  // With only 9 or 2 keys there is no need for it, so then the other hand has the keys.
  const neverTypes = (i) => desk.mouse && (desk.mouseArm !== 'type' || ['9', '2'].includes(desk.form)) && i === mouseHand();
  const neverTracked = (i) => desk.on && desk.mouse && desk.mouseArm === 'mouse' && i === mouseHand();
  const typists = [0, 1].map(() => ({ grip: 'finger', typing: false, seenAt: -1e9, held: [], key: null, at: -1e9, tip: new THREE.Vector3() }));

  function setKeyboard(want) {
    const turned = want && want.turned !== undefined && want.turned !== desk.turned;
    const hadMouse = desk.mouse;
    Object.assign(desk, want || { on: false });
    if (desk.mouse && !hadMouse) pointer.on = true;
    if (desk.on && made !== pick(MODEL)) {
      if (board) { if (mouse) mouse.group.removeFromParent(); sparks?.mesh.removeFromParent(); counter?.dispose(); counter = null; scene.remove(board.group); board.dispose(); for (const p of typists) { p.held = []; p.key = null; } }
      board = createKeyboard({ ...desk, reflections });
      scene.add(board.group);
      made = pick(MODEL);
      painted = '';
    }
    if (!board) return;
    const wanted = JSON.stringify([desk.mouseBuild, desk.mouseLeft]);
    if (desk.mouse && mouseMade !== wanted) {
      const old = mouse;
      mouse = createMouse(reflections, desk.mouseBuild, desk.mouseLeft, old);
      if (old) { old.group.removeFromParent(); old.dispose(); }
      mouseMade = wanted;
      painted = '';
    }
    const light = desk.mouseLight;
    mouseOwn = light && { a: new THREE.Color(light.color), b: new THREE.Color(light.color2), speed: light.speed, bright: light.bright };
    if (mouse) {
      if (!mouse.group.parent) board.group.add(mouse.group);
      mouse.group.visible = desk.mouse;
      mouse.group.position.set((board.halfWidth + 12 + mouse.pad.width / 2) * (desk.mouseLeft ? -1 : 1), -17, (board.half - mouse.pad.depth / 2) * (mouse.tablet && desk.turned ? -1 : 1)); // level with the edge at the body
      mouse.face?.(desk.turned);
      Object.assign(mouse.from, { x: mouse.group.position.x + board.corner.x, z: mouse.group.position.z + board.corner.z });
      board.span(desk.mouse ? mouse.from.x - mouse.pad.width / 2 : 0, desk.mouse ? mouse.from.x + mouse.pad.width / 2 : 0);
      if (!desk.mouse || !desk.on) mouse.release();
    }
    if (painted !== pick(LOOK)) { board.paint(desk); if (mouse) mouse.paint(desk); painted = pick(LOOK); }
    if (!(desk.counter && board.small) && counter) { counter.group.removeFromParent(); counter.dispose(); counter = null; }
    if (desk.counter && board.small) {
      if (!counter) { counter = createCounter(reflections, board.keys, { width: board.halfWidth * 2, corner: board.corner }); board.group.add(counter.group); }
      counter.face(desk.turned);
      counter.group.position.set(0, -11, (desk.turned ? 1 : -1) * (board.half + 4 + counter.depth / 2)); // on the viewers' side
      counter.paint(desk, board.keys.map((k) => (desk.hidden ? '' : keyName(k.code, desk.language))), (EFFECT_USES[desk.effect] || '').includes('a'));
    }
    if (desk.hype && !sparks) sparks = createSparks();
    if (sparks && sparks.mesh.parent !== board.group) board.group.add(sparks.mesh);
    if (!desk.on) { counter?.release(performance.now()); taps = []; }
    if (!desk.on || turned) { board.release(); for (const p of typists) { p.held = []; p.key = null; } }
    // It faces the avatar, or the viewer when turned around. Either way it leans toward the camera, so the keys
    // can be seen, and the letters are in front of the body, not the middle of the keyboard.
    const g = board.group;
    const scale = (5.2 / 452) * desk.size;
    g.visible = desk.on;
    g.scale.setScalar(scale);
    g.rotation.set(LEAN, desk.turned ? 0 : Math.PI, 0, 'XYZ');
    const y = ((view.home || view).framing === 'upper' ? 2.5 : 2.2) + desk.height;
    const half = board.half * scale;
    // As close to the body as it goes without cutting through anything worn in front.
    let near = 0.75;
    const under = (z) => y + half * Math.sin(LEAN) - (z - near) * Math.tan(LEAN) - 0.3;
    while (near < 1.6 && avatar && avatar.worn.some((p) => p.z > near && p.y > under(p.z))) near += 0.05;
    // With a mouse next to it, the keyboard itself is in the middle, so the hand can reach both.
    const aside = desk.mouse ? 0 : board.aside * scale;
    // A tablet is about as wide as the body, so the two stand in front of it together.
    const apart = desk.mouse && mouse?.tablet && board.small ? (mouseHand() ? -1 : 1) * 0.5 * (mouse.pad.width + 12) * scale * 0.72 : 0;
    g.position.set((desk.turned ? aside : -aside) + apart + desk.side, y, near + half * Math.cos(LEAN));
    g.updateMatrixWorld(true);
    spills.forEach((light, i) => light.position.set((i - 1) * board.halfWidth * 0.66, -30, 0).applyMatrix4(g.matrixWorld));
  }

  function pressKey(code, down) {
    // Mice with many side buttons send the keys 1 to =.
    const side = desk.mouseNumbers && desk.mouse && mouse ? parseInt(code, 16) - 2 : -1;
    if (side >= 0 && side < mouse?.sides) return useMouse({ type: 'click', button: `n${side}`, down });
    const key = board && desk.on && board.find(code, desk.hidden);
    if (!key) return;
    const now = performance.now();
    const again = key.down;
    board.press(key, down, now);
    counter?.press(board.keys.indexOf(key), down, now);
    if (mouse?.tablet && board.small) {
      if (down && !again) mouse.tap(now, tapped);
      mouse.hold(board.keys.some((k) => k.down), now);
    }
    if (down && !again && desk.hype) {
      taps.push(now);
      tapped++;
      const fast = taps.filter((t) => now - t < 1000).length, at = board.touch(key, new THREE.Vector3());
      const color = board.lightAt(key, desk.effect);
      if (color.r + color.g + color.b < 0.3) color.set(desk.keyColor).lerp(new THREE.Color('#ffffff'), 0.4);
      sparks?.burst(at.x, at.y + 2, at.z, color, fast > 9 ? 5 : fast > 5 ? 3 : 2, fast > 9 ? 1.25 : 0.85);
    }
    if (!down) { for (const p of typists) p.held = p.held.filter((k) => k !== key); return; }
    // Each hand has its own half. Space goes to the hand that didn't type last, and one free hand does it all.
    let i = key.hand === 'any' ? (typists[0].at < typists[1].at ? 0 : 1) : (key.hand === 'left') === desk.turned ? 0 : 1;
    // The hand on the mouse stays there while it is being used, and for the space bar.
    const now2 = now - pointer.usedAt < 250 || (mouse && mouse.busy);
    if (pointer.on && i === mouseHand() && (now2 || key.hand === 'any') && typists[1 - i].typing) i = 1 - i;
    if (!typists[i].typing && typists[1 - i].typing) i = 1 - i;
    if (neverTypes(i)) i = 1 - i; // the other hand does it all, also when the camera sees it and it can't reach the key
    if (i === mouseHand()) pointer.on = false;
    const p = typists[i];
    p.held = [...p.held.filter((k) => k !== key), key];
    p.key = key;
    p.at = now;
    live.tap = 1;
  }

  function useMouse(m) {
    if (!mouse || !desk.on || !desk.mouse) return;
    const now = performance.now();
    if (m.type !== 'mouse') {
      const hue = m.type === 'click' && !m.down ? 0 : board.hit(...mouse.spot(), now);
      if (m.type === 'click') mouse.click(m.button, m.down, now, hue); else mouse.scroll(m.by, now, hue);
      pointer.on = true;
      pointer.usedAt = now;
      return;
    }
    const [x, y] = desk.mouseArea === 'one' ? m.one : m.all;
    // A game keeps the pointer in one place. The hand still moves then, and slowly comes back.
    const place = m.all.join();
    const same = place === pointer.place;
    if (same) for (const i of [0, 1]) pointer.push[i] = THREE.MathUtils.clamp(pointer.push[i] + m.move[i] * 0.0006, -0.5, 0.5);
    pointer.place = place;
    pointer.x = x;
    pointer.y = y;
    // Grab it right away, but not when typing only shakes the desk a little.
    pointer.travel = (now - pointer.movedAt < 200 ? pointer.travel : 0) + Math.max(Math.hypot(...m.move), same ? 0 : 3);
    const typed = Math.max(typists[0].at, typists[1].at);
    if (pointer.travel > (now - typed < 500 ? 30 : 2)) { pointer.on = true; pointer.usedAt = now; }
    pointer.movedAt = now;
  }

  // A typing arm lies on the line from the shoulder to the key, with its hand end on the key. It touches the key
  // with its inner back corner, so you can see which one it is.
  const SHOULDER_IN = 0.4; // the joint sits this far down from the top of the arm
  function typeKeys(shoulders, dt, now) {
    if (!board || !desk.on) { for (const p of typists) p.typing = false; return [null, null]; }
    board.step(dt, now);
    counter?.step(dt, now);
    sparks?.step(dt);
    if (mouse && desk.mouse) {
      // The hand rests on the mouse: once the camera loses it, and a moment after the last key.
      const resting = !typists[mouseHand()].held.length && now - Math.max(typists[0].at, typists[1].at) > REST_AFTER;
      if (!typists[mouseHand()].typing || resting || neverTypes(mouseHand())) pointer.on = true;
      if (!pointer.on) pointer.holds = false;
      for (const i of [0, 1]) pointer.push[i] *= Math.exp(-dt * 1.6);
      // It only moves once a hand is on it. A hand the camera sees is somewhere else, so then it moves by itself.
      if (pointer.holds || !typists[mouseHand()].typing) pointer.at = [pointer.x, pointer.y].map((v, i) => THREE.MathUtils.clamp(v + pointer.push[i], 0, 1));
      mouse.step(dt, ...pointer.at, (light) => board.lightAt(light, desk.mouseEffect, mouseOwn));
    }
    const scale = board.group.scale.x;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(board.group.quaternion);
    const bodyUp = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(live.pitch, live.yaw, live.roll, 'YXZ'));
    const spots = typists.map((p, i) => {
      const a = target && target.arms && target.arms[i];
      if (a && a.on && a.seen !== false && !neverTracked(i)) p.seenAt = now;
      const was = p.typing;
      p.typing = now - p.seenAt > 300 || !!broken; // while it is broken, both hands hang on to the desk
      if (!p.typing) { p.held = []; p.key = null; return null; }
      p.fresh = !was;
      const grip = desk.mouse && pointer.on && i === mouseHand() ? 'palm' : 'finger';
      if (grip !== p.grip) { // another part of the arm touches now: start from where that part is
        const turn = frameFrom(live.arms[i].d, live.arms[i].s).multiply(REST_FRAME_INV);
        const { finger, palm } = avatar.sides[i];
        p.tip.add((grip === 'palm' ? palm.clone().sub(finger) : finger.clone().sub(palm)).applyMatrix4(turn));
        p.grip = grip;
      }
      if (grip === 'palm') return { spot: mouse.group.localToWorld(mouse.palm(new THREE.Vector3())), down: true, mouse: true };
      const holding = p.held[p.held.length - 1];
      const key = holding || (now - p.at < 900 && p.key) || board.rest[desk.turned ? i : 1 - i];
      const spot = board.group.localToWorld(board.touch(key, new THREE.Vector3()));
      return { spot, down: !!holding || now - p.at < 110 };
    });
    // Keep the arms out of each other: the one that isn't pressing makes room.
    if (spots[0] && spots[1]) {
      const over = 0.45 - (spots[1].spot.x - spots[0].spot.x);
      if (over > 0 && board.small && spots[0].down && spots[1].down) { // on a small one both go a little to their own side
        spots[0].spot.x -= over / 2;
        spots[1].spot.x += over / 2;
      } else if (over > 0) {
        const move = neverTypes(0) ? 1 : neverTypes(1) ? 0 : spots[0].down === spots[1].down ? (typists[0].at < typists[1].at ? 0 : 1) : spots[0].down ? 1 : 0;
        spots[move].spot.x += move ? over : -over;
        if (over > 0.05) spots[move].down = false;
      }
    }
    return spots.map((s, i) => {
      if (!s) { board.shade(i, null); return null; }
      const p = typists[i];
      const inward = i ? -1 : 1; // toward the middle of the screen
      // Keep the end of the arm level with the keyboard, tipped a little toward its inner corner.
      const frontOf = (d) => {
        const across = new THREE.Vector3().crossVectors(up, d).normalize();
        return new THREE.Vector3().crossVectors(d, across).addScaledVector(across, inward * 0.2);
      };
      const a = live.arms[i];
      const cornerOf = (d, s) => avatar.sides[i][p.grip].clone().applyMatrix4(frameFrom(d, s).multiply(REST_FRAME_INV));
      if (p.fresh) p.tip.copy(shoulders[i]).add(a.rel || new THREE.Vector3(0, -avatar.armLen, 0)).add(cornerOf(a.d, a.s));
      // The hand moves over the keys and up and down separately, so it hops from key to key: up on the way, then
      // straight down on the next one. While nothing is typed it floats just above the keys.
      const settling = now - p.seenAt < 1000; // the camera only just lost this hand
      const away = p.tip.clone().sub(s.spot);
      let high = away.dot(up);
      away.addScaledVector(up, -high);
      const idle = now - p.at > 1500;
      const wait = idle ? 7 + 1.6 * Math.sin((clockNow() % 1e8) / 850 + i * 1.9) : 12;
      const goal = (s.down || broken ? 0 : wait * scale) + Math.min(0.4, away.length() * 0.35);
      high += (goal - high) * (1 - Math.exp(-dt * (settling ? 9 : s.down ? 42 : idle ? 7 : 20)));
      away.multiplyScalar(Math.exp(-dt * (settling ? 9 : s.mouse ? (pointer.holds ? 60 : 24) : s.down ? 32 : 13)));
      p.tip.copy(s.spot).add(away).addScaledVector(up, high);
      if (s.mouse && away.length() < 0.25) pointer.holds = true;
      // Where the corner is depends on the direction, and the direction on where the corner is: a few rounds settle it.
      const joint = shoulders[i].clone().addScaledVector(bodyUp, -SHOULDER_IN);
      const d = p.tip.clone().sub(joint).normalize();
      for (let n = 0; n < 4; n++) {
        const corner = cornerOf(d, frontOf(d));
        d.copy(p.tip).sub(corner).sub(joint).normalize();
      }
      const k = settling ? 1 - Math.exp(-dt * 9) : 1;
      a.d.lerp(d, k).normalize();
      a.s.lerp(frontOf(d), k).normalize();
      const hand = p.tip.clone().sub(cornerOf(a.d, a.s));
      board.shade(i, s.mouse ? null : board.group.worldToLocal(hand.clone()).setY(high / scale));
      return hand;
    });
  }

  // ---- Talking face: a second Vortex face shown while the player speaks ----
  let talkId = null;
  let talkTex = null;
  let talking = false;

  // Expressions replace both faces. Without a talking face of its own, one keeps its normal face while talking.
  let expressions = []; // { id, face, talk }
  let expression = null; // the id of the one that is on
  const pictures = new Map(); // face -> texture, loaded ahead so switching is instant

  function showFace() {
    if (!avatar) return;
    const look = expressions.find((x) => x.id === expression);
    const map = (look && ((talking && pictures.get(look.talk)) || pictures.get(look.face))) || (talking && talkTex ? talkTex : avatar.face);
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

  function setExpressions(list) {
    expressions = list;
    const used = new Set(list.flatMap((x) => [x.face, x.talk]).filter((f) => f != null));
    for (const face of used) {
      if (pictures.has(face)) continue;
      pictures.set(face, null);
      loadTexture(face).then((tex) => {
        if (!tex) { pictures.delete(face); return; } // try again next time
        if (!pictures.has(face)) { tex.dispose(); return; } // removed meanwhile
        renderer.initTexture(tex);
        pictures.set(face, tex);
        showFace();
      });
    }
    showFace();
    for (const [face, tex] of pictures) if (!used.has(face)) { pictures.delete(face); if (tex) tex.dispose(); }
  }

  function setExpression(id) {
    expression = id;
    showFace();
  }

  function setTalking(on) {
    if (on === talking) return;
    talking = on;
    showFace();
  }

  function step(dt) {
    if (!avatar) return;
    // Higher smoothing = slower follow.
    const calmW = -20 * Math.log(Math.max(0.001, view.smoothing * 0.9));
    broken = glitched();
    target = broken || tracked;
    const w = glitch ? Math.max(calmW, 24) : calmW; // a glitch is quick, however smooth the rest is
    const t = target;
    const L = avatar.armLen;
    const follow = (key, goal) => glide(live, speed, key, goal, w, dt);

    follow('bodyX', t ? t.body.x * L : 0);
    follow('bodyY', t ? (t.body.y || 0) * L : 0);
    follow('pitch', t ? t.body.pitch || 0 : live.busy * 0.05);
    follow('roll', t ? t.body.roll : live.busy * (typists[0].at > typists[1].at ? 0.02 : -0.02));
    follow('yaw', t ? t.body.yaw : 0);
    for (const i of [0, 1]) follow(`up${i}`, (t && t.legs && t.legs[i] && t.legs[i].up) || 0);
    // After turning around a few times, it takes the short way back.
    const turnTo = t && t.turn && !desk.on ? t.turn : 0;
    if (Math.abs(live.turn - turnTo) > Math.PI * 1.5) live.turn -= Math.round((live.turn - turnTo) / (2 * Math.PI)) * 2 * Math.PI;
    follow('turn', turnTo);
    glide(live, speed, 'sit', seat.on && !broken ? 1 : 0, 9, dt);
    glide(live, speed, 'chair', seat.on ? 1 : 0, 12, dt);
    around.rotation.y = 0; // everything below is worked out as if it faces the viewers
    around.position.set(0, 0, 0);
    around.updateMatrixWorld(true);
    // Without a camera the avatar types by itself: it looks down at the keys and moves along a little.
    const now = performance.now();
    const alone = desk.on && board && !t;
    const slow = 1 - Math.exp(-dt * 4);
    const lastTap = Math.max(typists[0].at, typists[1].at);
    live.busy = lerp(live.busy, alone && now - lastTap < 1200 ? 1 : 0, slow);
    live.glance = lerp(live.glance, alone ? (desk.hype && board.small ? 0.12 : now - lastTap < 4000 ? 1 : 0.35) : 0, slow);
    live.look = lerp(live.look, alone && now - lastTap < 4000 ? THREE.MathUtils.clamp((typists[0].tip.x + typists[1].tip.x) / 2, -2, 2) : 0, slow);
    live.tap *= Math.exp(-dt * 13);
    follow('hYaw', t ? t.head.yaw : live.look * 0.13);
    follow('hPitch', t ? t.head.pitch : live.glance * 0.16 + live.busy * live.tap * 0.05);
    follow('hRoll', t ? t.head.roll : 0);

    // Signs of life while there is no camera to follow: it breathes, looks around a little and nods along while talking.
    live.free = lerp(live.free, t ? 0 : 1, slow);
    live.talk = lerp(live.talk, talking ? 1 : 0, 1 - Math.exp(-dt * 8));
    const clock = (clockNow() % 1e8) / 1000; // the same in the preview, in OBS and at friends
    const breath = Math.sin(clock * 1.7) * live.free;
    const calm = live.free * (1 - live.busy);
    const speech = live.talk * live.free;
    const idle = {
      y: breath * 0.018 + speech * 0.02 * Math.abs(Math.sin(clock * 6.1)),
      pitch: breath * 0.007,
      roll: calm * 0.006 * Math.sin(clock * 0.53),
      hYaw: calm * 0.05 * (Math.sin(clock * 0.37) + 0.5 * Math.sin(clock * 0.91 + 1)) + speech * 0.03 * Math.sin(clock * 2.3),
      hPitch: -breath * 0.012 + speech * 0.045 * Math.sin(clock * 6.1) * (0.6 + 0.4 * Math.sin(clock * 1.9)),
      hRoll: calm * 0.018 * Math.sin(clock * 0.47 + 2) + speech * 0.022 * Math.sin(clock * 3.1 + 1),
    };
    // It gets into it when a song is fast: nods along, bounces and sways.
    taps = taps.filter((t) => now - t < 1000);
    live.hype = lerp(live.hype || 0, desk.on && desk.hype ? THREE.MathUtils.smoothstep(taps.length, 2, 12) : 0, 1 - Math.exp(-dt * 2.5));
    if (live.hype > 0.001) {
      const beat = clock * Math.PI * 2.9, much = live.hype * (t ? 0.45 : 1), nod = Math.abs(Math.sin(beat));
      idle.hPitch += much * (0.13 * nod - 0.05);
      idle.hRoll += much * 0.045 * Math.sin(beat);
      idle.y += much * 0.05 * nod;
      idle.roll += much * 0.018 * Math.sin(beat);
    }
    // Arms that hang down swing a little when the body moves.
    const swingTo = THREE.MathUtils.clamp(-(speed.bodyX || 0) * 0.06 - live.roll * 0.3, -0.35, 0.35);
    for (let n = 0; n < 4; n++) { live.swingSpeed += ((swingTo - live.swing) * 60 - live.swingSpeed * 6) * (dt / 4); live.swing += live.swingSpeed * (dt / 4); }

    const { bones, rest } = avatar;
    if (bones.root && rest.root) bones.root.position.copy(rest.root.pos);
    avatar.group.position.set(live.bodyX, live.bodyY * (1 - 0.7 * live.sit) + idle.y - live.busy * live.tap * 0.025 - LOWER * live.sit, 0);
    if (chair) { // it rolls and turns along, and stays where it is when the avatar glitches off it
      chair.group.visible = live.chair > 0.01;
      chair.group.scale.setScalar(Math.max(0.01, live.chair));
      if (!broken) { chair.group.position.x = live.bodyX; chair.top.rotation.y = live.yaw * 0.5; }
    }
    placeBody(t && t.legs, 1 - Math.exp(-w * dt), idle);
    turnBone('head', new THREE.Euler(live.hPitch + idle.hPitch, live.hYaw + idle.hYaw, live.hRoll + idle.hRoll, 'YXZ'));
    avatar.group.updateMatrixWorld(true);

    const shoulders = avatar.sides.map((side) => (bones.torso ? side.shoulderLocal.clone().applyMatrix4(bones.torso.matrixWorld) : side.shoulder.clone()));
    const goals = handGoals(t && t.arms && t.arms.map((a, i) => (neverTracked(i) ? null : a)), shoulders);
    const typing = typeKeys(shoulders, dt, now);
    avatar.sides.forEach((side, i) => {
      const a = live.arms[i];
      const want = t && t.arms && t.arms[i];
      const shoulderNow = shoulders[i];
      const aside = Math.sin(live.roll); // along the body, which an arm can't swing into
      const swing = i ? Math.max(live.swing, aside) : Math.min(live.swing, aside);
      const hang = new THREE.Vector3(swing + (i ? 1 : -1) * 0.02 * (1 + breath), -1, 0).normalize();
      const restRel = hang.clone().multiplyScalar(L);
      const goalRel = goals[i] ? goals[i].clone().sub(shoulderNow) : restRel;
      const goalD = want && want.on ? V(want.d) : hang;
      const goalS = want && want.on ? V(want.s) : new THREE.Vector3(0, 0, 1);
      if (!a.rel) a.rel = restRel.clone();
      if (typing[i]) {
        a.rel.copy(typing[i]).sub(shoulderNow);
        a.speed = { rel: {}, d: {}, s: {} };
        placeArm(side, typing[i], a.d, a.s);
        return;
      }
      const wa = want && want.on ? w : w * 0.5; // drift back to the side more gently
      glideTo(a.rel, a.speed.rel, goalRel, wa, dt);
      glideTo(a.d, a.speed.d, goalD, wa, dt);
      glideTo(a.s, a.speed.s, goalS, wa, dt);
      a.d.normalize();
      a.s.normalize();
      placeArm(side, shoulderNow.add(a.rel), a.d, a.s);
    });
    around.rotation.y = live.turn; // around its own middle
    around.position.set(live.bodyX * (1 - Math.cos(live.turn)), 0, live.bodyX * Math.sin(live.turn));
    around.updateMatrixWorld(true);

    const colors = desk.on && board ? board.spill() : null;
    spills.forEach((light, i) => { light.intensity = colors ? 1.2 : 0; if (colors) light.color.copy(colors[i]); });
  }

  let last = performance.now();
  let running = true;
  function setRunning(on) { running = on; }
  function loop(now) {
    requestAnimationFrame(loop);
    if (!running) { last = now; return; }
    if (maxFps && now - last < 1000 / maxFps - 4) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    step(dt);
    renderer.render(scene, camera);
    if (record) record.onPicture();
  }
  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(loop);

  return { loadUser, loadOutfit, setPose, setView, setTalkFace, setTalking, setExpressions, setExpression, setGlitch, setSeat, setKeyboard, pressKey, useMouse, setRunning, setClock: (by) => { clockBy = by; }, setMaxFps: (n) => { maxFps = n; }, resize, setSharp, capture, perPixel: () => seen / (canvas.clientHeight || 1), get loaded() { return !!avatar; } };
}
