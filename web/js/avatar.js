// Avatars. Both kinds share one rig of pivots:
//   root > hips > legL/legR (upper > lower)
//        > torso > neck(head), shoulderL/shoulderR (upper > lower)
// Every limb is two solid blocks that turn at the joint; nothing is stretched.
//
// BlockAvatar: built-in placeholder made of boxes.
// GlbAvatar:   loads a .glb from ./avatars and hangs its parts on the same pivots
//              (experimental until the real Vortex model is tested).

import {
  Group, Mesh, BoxGeometry, PlaneGeometry, MeshStandardMaterial, MeshBasicMaterial,
  Quaternion, Vector3, Box3, Color,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FaceRenderer } from './face.js';

const qTmp = new Quaternion();
const qTmp2 = new Quaternion();
const IDLE = new Quaternion();
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

function approach(cur, target, rate, dt) { return cur + (target - cur) * (1 - Math.exp(-rate * dt)); }

/** Shared rig + animation logic. Subclasses fill in `this.pivots`. */
class RigBase {
  constructor() {
    this.root = new Group();
    this.face = new FaceRenderer();
    this.pivots = {};
    this.weights = { face: 0, body: 0, armL: 0, armR: 0, legL: 0, legR: 0 };
    this.time = 0;
    this.nextBlink = 2;
    this.blinkUntil = 0;
    this.breathBase = 0;
  }

  setColors() {}

  /**
   * pose: solved + smoothed pose (see solver.js), settings: user settings.
   * Blends between tracking and idle animation per body part.
   */
  update(pose, settings, dt) {
    this.time += dt;
    const t = this.time;
    const tr = pose?.tracked || {};
    for (const k of Object.keys(this.weights)) {
      this.weights[k] = approach(this.weights[k], tr[k] ? 1 : 0, tr[k] ? 8 : 2.5, dt);
    }
    const idle = settings.idle;
    const p = this.pivots;
    const w = this.weights;

    // --- breathing: move (not scale) the upper body a little ---
    const breath = idle ? Math.sin(t * 1.6) : 0;
    if (p.torso) p.torso.position.y = this.breathBase + breath * 0.025;

    // --- torso ---
    const idleTorso = qTmp.setFromAxisAngle(Z, idle ? Math.sin(t * 0.5) * 0.015 : 0);
    if (p.torso) blendInto(p.torso.quaternion, idleTorso, pose?.torso, w.body);

    // --- head (pose.head is in avatar space; make it relative to the torso) ---
    if (p.head) {
      const idleHead = new Quaternion().setFromAxisAngle(Y, idle ? Math.sin(t * 0.37) * 0.06 : 0)
        .multiply(qTmp2.setFromAxisAngle(X, idle ? Math.sin(t * 0.53) * 0.03 + breath * 0.01 : 0));
      const world = new Quaternion();
      if (pose?.head) world.fromArray(pose.head);
      const torsoInv = p.torso ? p.torso.quaternion.clone().invert() : new Quaternion();
      const tracked = torsoInv.multiply(world);
      p.head.quaternion.copy(idleHead).slerp(tracked, w.face);
    }

    // --- arms ---
    for (const side of ['l', 'r']) {
      const s = side === 'l' ? 1 : -1;
      const key = side === 'l' ? 'armL' : 'armR';
      const arm = pose?.arms?.[side];
      const swing = idle ? Math.sin(t * 0.8 + (s > 0 ? 0 : 1.3)) * 0.03 : 0;
      const idleUpper = new Quaternion().setFromAxisAngle(Z, s * (0.08 + breath * 0.01))
        .multiply(qTmp2.setFromAxisAngle(X, swing));
      const idleLower = new Quaternion().setFromAxisAngle(X, -0.1); // slight forward bend
      if (p['upperArm' + side.toUpperCase()]) blendInto(p['upperArm' + side.toUpperCase()].quaternion, idleUpper, arm?.upper, w[key]);
      if (p['lowerArm' + side.toUpperCase()]) blendInto(p['lowerArm' + side.toUpperCase()].quaternion, idleLower, arm?.lower, w[key]);
    }

    // --- legs (idle unless full body tracking) ---
    for (const side of ['l', 'r']) {
      const key = side === 'l' ? 'legL' : 'legR';
      const leg = pose?.legs?.[side];
      const S = side.toUpperCase();
      if (p['upperLeg' + S]) blendInto(p['upperLeg' + S].quaternion, IDLE, leg?.upper, w[key]);
      if (p['lowerLeg' + S]) blendInto(p['lowerLeg' + S].quaternion, IDLE, leg?.lower, w[key]);
    }

    // --- face ---
    const f = { ...(pose?.face || { blinkL: 0, blinkR: 0, mouth: 0, smile: 0, browL: 0, browR: 0, lookX: 0, lookY: 0 }) };
    if (w.face < 0.5 && idle) {
      // Tracking lost: blink by itself every few seconds.
      if (t > this.nextBlink) { this.blinkUntil = t + 0.13; this.nextBlink = t + 2.5 + Math.random() * 3.5; }
      const b = t < this.blinkUntil ? 1 : 0;
      f.blinkL = f.blinkR = b;
      f.lookX = f.lookY = 0;
      f.browL = f.browR = 0;
      f.smile = 0;
      f.mouth = pose?.face?.mouth ?? 0; // microphone may still move the mouth
    }
    this.face.update(f);
  }

  dispose() {
    this.root.traverse((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); });
    });
  }
}

function blendInto(target, idleQ, trackedArr, weight) {
  if (!trackedArr || weight <= 0.001) { target.copy(idleQ); return; }
  qTmp2.fromArray(trackedArr);
  target.copy(idleQ).slerp(qTmp2, weight);
}

// ---------------------------------------------------------------------------
// Built-in block avatar (placeholder until the Vortex model is available)
// ---------------------------------------------------------------------------

export class BlockAvatar extends RigBase {
  constructor(colors) {
    super();
    this.mats = {
      skin: new MeshStandardMaterial({ color: colors.skin, roughness: 0.8 }),
      shirt: new MeshStandardMaterial({ color: colors.shirt, roughness: 0.85 }),
      pants: new MeshStandardMaterial({ color: colors.pants, roughness: 0.85 }),
    };
    this.face.setSkin(colors.skin);
    const faceMat = new MeshBasicMaterial({ map: this.face.texture, toneMapped: false });
    const block = (w, h, d, mat, y) => {
      const m = new Mesh(new BoxGeometry(w, h, d), mat);
      m.position.y = y;
      return m;
    };
    const pivot = (name, parent, x, y, z = 0) => {
      const g = new Group(); g.name = name; g.position.set(x, y, z); parent.add(g);
      this.pivots[name] = g; return g;
    };

    const hips = pivot('hips', this.root, 0, 2);
    // Legs: two blocks each, turning at the knee
    for (const [S, x] of [['L', 0.5], ['R', -0.5]]) {
      const up = pivot('upperLeg' + S, hips, x, 0);
      up.add(block(0.96, 0.99, 0.96, this.mats.pants, -0.5));
      const low = pivot('lowerLeg' + S, up, 0, -1);
      low.add(block(0.96, 0.99, 0.96, this.mats.pants, -0.5));
    }
    const torso = pivot('torso', hips, 0, 0);
    torso.add(block(2, 2, 1, this.mats.shirt, 1));
    const head = pivot('head', torso, 0, 2);
    const headMats = [this.mats.skin, this.mats.skin, this.mats.skin, this.mats.skin, faceMat, this.mats.skin];
    head.add(block(1.25, 1.25, 1.25, headMats, 0.65));
    // Arms: shoulder at the top outer edge of the torso
    for (const [S, x] of [['L', 1.5], ['R', -1.5]]) {
      const up = pivot('upperArm' + S, torso, x, 1.98);
      up.add(block(0.96, 0.99, 0.96, this.mats.shirt, -0.5));
      const low = pivot('lowerArm' + S, up, 0, -1);
      low.add(block(0.96, 0.99, 0.96, this.mats.skin, -0.5));
    }
  }

  setColors(colors) {
    this.mats.skin.color = new Color(colors.skin);
    this.mats.shirt.color = new Color(colors.shirt);
    this.mats.pants.color = new Color(colors.pants);
    this.face.setSkin(colors.skin);
  }
}

// ---------------------------------------------------------------------------
// GLB avatar (experimental)
// ---------------------------------------------------------------------------

// Name candidates for each rig part (lowercase, spaces/underscores removed).
// Override with avatars/rig-map.json, e.g. { "head": "MyHeadNode", ... }.
const DEFAULT_NAMES = {
  head: ['head'],
  torso: ['uppertorso', 'torso', 'chest', 'body'],
  hips: ['lowertorso', 'hips', 'pelvis'],
  upperArmL: ['leftupperarm', 'upperarml', 'leftarm', 'larm', 'leftshoulder'],
  lowerArmL: ['leftlowerarm', 'lowerarml', 'leftforearm', 'forearml'],
  upperArmR: ['rightupperarm', 'upperarmr', 'rightarm', 'rarm', 'rightshoulder'],
  lowerArmR: ['rightlowerarm', 'lowerarmr', 'rightforearm', 'forearmr'],
  upperLegL: ['leftupperleg', 'upperlegl', 'leftleg', 'lleg', 'leftthigh'],
  lowerLegL: ['leftlowerleg', 'lowerlegl', 'leftshin', 'leftcalf'],
  upperLegR: ['rightupperleg', 'upperlegr', 'rightleg', 'rleg', 'rightthigh'],
  lowerLegR: ['rightlowerleg', 'lowerlegr', 'rightshin', 'rightcalf'],
};
const PARENT = {
  hips: 'root', torso: 'hips', head: 'torso',
  upperArmL: 'torso', lowerArmL: 'upperArmL', upperArmR: 'torso', lowerArmR: 'upperArmR',
  upperLegL: 'hips', lowerLegL: 'upperLegL', upperLegR: 'hips', lowerLegR: 'upperLegR',
};
// Where the joint sits on each part's bounding box: [x, y] fraction (0.5 = middle, 1 = top)
const JOINT = { hips: [0.5, 1], torso: [0.5, 0], head: [0.5, 0] };
const norm = (s) => s.toLowerCase().replace(/[\s_\-.:]/g, '');

export class GlbAvatar extends RigBase {
  static async load(url, rigMap) {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new GlbAvatar(gltf.scene, rigMap || {});
  }

  constructor(scene, rigMap) {
    super();
    this.report = { found: [], missing: [] };
    scene.updateMatrixWorld(true);

    // Scale the model so it is about 5.2 units tall, like the block avatar, feet at y = 0.
    const box = new Box3().setFromObject(scene);
    const size = box.getSize(new Vector3());
    const scale = size.y > 0 ? 5.2 / size.y : 1;
    const holder = new Group();
    holder.scale.setScalar(scale);
    holder.position.set(-(box.min.x + size.x / 2) * scale, -box.min.y * scale, -(box.min.z + size.z / 2) * scale);
    holder.add(scene);
    this.root.add(holder);
    this.root.updateMatrixWorld(true);

    // Find the parts.
    const nodes = [];
    scene.traverse((o) => { if (o.name) nodes.push(o); });
    const parts = {};
    for (const key of Object.keys(DEFAULT_NAMES)) {
      const wanted = rigMap[key] ? [norm(rigMap[key])] : DEFAULT_NAMES[key];
      const hit = nodes.find((n) => wanted.includes(norm(n.name)));
      if (hit) { parts[key] = hit; this.report.found.push(`${key} = ${hit.name}`); } else this.report.missing.push(key);
    }
    if (!parts.torso || !parts.head) {
      throw new Error(`Could not find the head and torso in this model. Missing: ${this.report.missing.join(', ')}. ` +
        'Add their node names to avatars/rig-map.json.');
    }

    // Make a pivot at each joint and hang the part (with everything attached to it) from it.
    const boxes = {};
    for (const [key, node] of Object.entries(parts)) boxes[key] = new Box3().setFromObject(node);
    const order = ['hips', 'torso', 'head', 'upperArmL', 'lowerArmL', 'upperArmR', 'lowerArmR',
      'upperLegL', 'lowerLegL', 'upperLegR', 'lowerLegR'];
    this.pivots.root = this.root;
    for (const key of order) {
      const node = parts[key];
      if (!node) continue;
      const b = boxes[key];
      const [fx, fy] = JOINT[key] || [0.5, 1]; // limbs turn at the top
      const joint = new Vector3(
        b.min.x + (b.max.x - b.min.x) * fx,
        b.min.y + (b.max.y - b.min.y) * fy,
        (b.min.z + b.max.z) / 2,
      );
      const pivot = new Group(); pivot.name = 'pivot:' + key;
      let parentKey = PARENT[key];
      while (parentKey !== 'root' && !this.pivots[parentKey]) parentKey = PARENT[parentKey];
      const parent = this.pivots[parentKey] || this.root;
      parent.updateMatrixWorld(true);
      pivot.position.copy(parent.worldToLocal(joint.clone()));
      parent.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(node); // keeps the part exactly where it was
      this.pivots[key] = pivot;
    }
    if (!this.pivots.lowerArmL && this.pivots.upperArmL) this.report.missing.push('(left arm will not bend)');
    if (!this.pivots.lowerArmR && this.pivots.upperArmR) this.report.missing.push('(right arm will not bend)');
    this.breathBase = this.pivots.torso.position.y;

    // Hats, hair and accessories that are not parts: follow the nearest part.
    const partSet = new Set(Object.values(parts));
    const loose = [];
    holder.traverse((o) => {
      if (o.isMesh && ![...partSet].some((p) => p === o || isDescendant(o, p))) loose.push(o);
    });
    for (const mesh of loose) {
      const c = new Box3().setFromObject(mesh).getCenter(new Vector3());
      let best = 'torso', bestD = Infinity;
      for (const [key, b] of Object.entries(boxes)) {
        const d = b.distanceToPoint(c);
        if (d < bestD) { bestD = d; best = key; }
      }
      this.pivots[best].attach(mesh);
    }

    // Face decal on the front of the head.
    const hb = boxes.head;
    const hw = hb.max.x - hb.min.x, hh = hb.max.y - hb.min.y;
    this.face.transparent = true;
    const faceSize = Math.min(hw, hh) * 0.9;
    const plane = new Mesh(new PlaneGeometry(faceSize, faceSize),
      new MeshBasicMaterial({ map: this.face.texture, transparent: true, toneMapped: false }));
    plane.position.copy(this.pivots.head.worldToLocal(new Vector3(
      (hb.min.x + hb.max.x) / 2, (hb.min.y + hb.max.y) / 2, hb.max.z + 0.01)));
    this.pivots.head.add(plane);
  }
}

function isDescendant(o, ancestor) {
  for (let p = o.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}
