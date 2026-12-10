// Avatars. Both kinds share one R6-style rig of pivots:
//   root > hips > legL, legR
//        > torso > head, armL, armR
// Like classic R6 animation, each arm and leg is one rigid part that turns at
// the shoulder or hip. Nothing bends inside a limb and nothing is stretched.
//
// BlockAvatar: built-in placeholder made of boxes.
// GlbAvatar:   loads a .glb from ./avatars and hangs its parts on the same pivots
//              (experimental until the real Vortex male.glb / female.glb are tested).

import {
  Group, Mesh, BoxGeometry, PlaneGeometry, MeshStandardMaterial, MeshBasicMaterial,
  Quaternion, Vector3, Box3, Color,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FaceRenderer } from './face.js';
import { partColors, accessoryItems, addAccessoryPlaceholders } from './outfit.js';
import { applyTemplateUVs, loadItemImage, clothingTexture, PART_CLOTHES } from './clothing.js';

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
    this.anchors = null;      // where accessories go (set by subclasses)
    this.accessories = [];
    this.lookKey = '';
  }

  /**
   * Body colours, shirt and pants, the face picture, and accessory placeholders,
   * from the Vortex outfit (or the manual colours when there is none).
   */
  applyLook(settings) {
    const o = settings.outfit;
    const colors = partColors(settings);
    const items = accessoryItems(o);
    const shirtId = o?.shirt_id || null, pantsId = o?.pant_id || null;
    const faceId = settings.faceMode === 'vortex' ? o?.face_id || null : null;
    const key = JSON.stringify([colors, items, shirtId, pantsId, faceId]);
    if (key === this.lookKey) return;
    this.lookKey = key;

    this.setPartColors(colors, Boolean(o?.body_colors?.length));
    this.face.setSkin(colors.head);
    for (const g of this.accessories) { g.parent?.remove(g); disposeTree(g); }
    this.accessories = this.anchors ? addAccessoryPlaceholders(items, this.anchors) : [];

    // Pictures load in the background; a newer look cancels an older one.
    if (shirtId || pantsId) {
      Promise.all([loadItemImage(shirtId), loadItemImage(pantsId)]).then(([shirt, pants]) => {
        if (this.lookKey !== key || (!shirt && !pants)) return;
        const tex = Object.fromEntries(Object.keys(PART_CLOTHES)
          .map((part) => [part, clothingTexture(part, colors[part], shirt, pants)]));
        this.setPartTextures(tex);
      });
    } else {
      this.setPartTextures(null);
    }
    this.face.setStill(null);
    if (faceId) loadItemImage(faceId).then((img) => { if (this.lookKey === key) this.face.setStill(img); });
  }

  setPartColors() {}
  setPartTextures() {}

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
      const idleArm = new Quaternion().setFromAxisAngle(Z, s * (0.05 + breath * 0.01))
        .multiply(qTmp2.setFromAxisAngle(X, swing));
      const pivot = p['arm' + side.toUpperCase()];
      if (pivot) blendInto(pivot.quaternion, idleArm, arm, w[key]);
    }

    // --- legs (idle unless full body tracking) ---
    for (const side of ['l', 'r']) {
      const key = side === 'l' ? 'legL' : 'legR';
      const leg = pose?.legs?.[side];
      const pivot = p['leg' + side.toUpperCase()];
      if (pivot) blendInto(pivot.quaternion, IDLE, leg, w[key]);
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

  dispose() { disposeTree(this.root); }
}

function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose?.();
    const m = o.material;
    (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); });
  });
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
  constructor() {
    super();
    // One material per body part, so each can take its Vortex body colour.
    this.mats = Object.fromEntries(['head', 'torso', 'armL', 'armR', 'legL', 'legR']
      .map((k) => [k, new MeshStandardMaterial({ color: 0xcccccc, roughness: 0.8 })]));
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
    // Legs: one rigid block each. R6 hip joint: outer top edge of the leg.
    for (const [S, s] of [['L', 1], ['R', -1]]) {
      const leg = block(0.98, 2, 0.98, this.mats['leg' + S], -1);
      applyTemplateUVs(leg.geometry, 'limb' + S);
      leg.position.x = -s * 0.5;
      pivot('leg' + S, hips, s * 1, 0).add(leg);
    }
    const torso = pivot('torso', hips, 0, 0);
    const torsoBlock = block(2, 2, 1, this.mats.torso, 1);
    applyTemplateUVs(torsoBlock.geometry, 'torso');
    torso.add(torsoBlock);
    const head = pivot('head', torso, 0, 2);
    const hm = this.mats.head;
    head.add(block(1.25, 1.25, 1.25, [hm, hm, hm, hm, faceMat, hm], 0.65));
    // Arms: one rigid block each. R6 shoulder joint: on the arm's inner face,
    // half a stud below its top (so arms swing out from the torso like R6).
    for (const [S, s] of [['L', 1], ['R', -1]]) {
      const arm = block(0.98, 2, 0.98, this.mats['arm' + S], -0.5);
      applyTemplateUVs(arm.geometry, 'limb' + S);
      arm.position.x = s * 0.5;
      pivot('arm' + S, torso, s * 1, 1.5).add(arm);
    }
    this.anchors = {
      head: { pivot: head, top: new Vector3(0, 1.275, 0), front: new Vector3(0, 0.65, 0.625), size: 1.25 },
      torso: { pivot: torso, back: new Vector3(0, 1.2, -0.5), front: new Vector3(0, 1.6, 0.5), size: 2 },
    };
  }

  setPartColors(colors) {
    this.colors = colors;
    for (const [k, mat] of Object.entries(this.mats)) mat.color = new Color(colors[k]);
  }

  /** Shirt/pants textures per part (null: plain body colours). */
  setPartTextures(textures) {
    for (const [k, mat] of Object.entries(this.mats)) {
      if (k === 'head') continue;
      mat.map?.dispose();
      mat.map = textures?.[k] || null;
      mat.color = new Color(mat.map ? '#ffffff' : this.colors?.[k] || '#cccccc'); // colour is in the texture
      mat.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------------------
// GLB avatar (experimental)
// ---------------------------------------------------------------------------

// Name candidates for each rig part (lowercase, spaces/underscores removed).
// Override with avatars/rig-map.json, e.g. { "head": "MyHeadNode", ... }.
const DEFAULT_NAMES = {
  head: ['head'],
  torso: ['torso', 'uppertorso', 'chest'],
  hips: ['lowertorso', 'hips', 'pelvis'],
  armL: ['leftarm', 'larm', 'leftupperarm', 'arml'],
  armR: ['rightarm', 'rarm', 'rightupperarm', 'armr'],
  legL: ['leftleg', 'lleg', 'leftupperleg', 'legl'],
  legR: ['rightleg', 'rleg', 'rightupperleg', 'legr'],
};
const PARENT = { hips: 'root', torso: 'hips', head: 'torso', armL: 'torso', armR: 'torso', legL: 'hips', legR: 'hips' };
// Where the joint sits on each part's bounding box: [x, y] fraction (0 = min, 1 = max).
// Arms and legs use the R6 joints: shoulders on the arm's inner face, a quarter of the way
// down (half a stud on a 2-stud arm); hips on the leg's outer top edge. +x is the avatar's left.
const JOINT = {
  hips: [0.5, 1], torso: [0.5, 0], head: [0.5, 0],
  armL: [0, 0.75], armR: [1, 0.75], legL: [1, 1], legR: [0, 1],
};
const norm = (s) => s.toLowerCase().replace(/[\s_\-.:]/g, '');

export class GlbAvatar extends RigBase {
  static async load(url, rigMap) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const map = rigMap || {};
    // glTF models face +z, but Blockbench (used for the Vortex bodies) puts the front at -z.
    const facing = map.facing || (/blockbench/i.test(gltf.parser?.json?.asset?.generator || '') ? '-z' : '+z');
    return new GlbAvatar(gltf.scene, map, facing);
  }

  constructor(scene, rigMap, facing = '+z') {
    super();
    this.report = { found: [], missing: [] };

    // Turn the model to face the camera (+z).
    const turned = new Group();
    turned.add(scene);
    if (facing === '-z') turned.rotation.y = Math.PI;
    turned.updateMatrixWorld(true);

    // Find the parts: first by name (R6 names or avatars/rig-map.json), then by shape.
    const nodes = [];
    scene.traverse((o) => { if (o.name) nodes.push(o); });
    const parts = {};
    for (const key of Object.keys(DEFAULT_NAMES)) {
      const wanted = rigMap[key] ? [norm(rigMap[key])] : DEFAULT_NAMES[key];
      let hit = null; // earlier names in the list win
      for (const name of wanted) { hit = nodes.find((n) => norm(n.name) === name); if (hit) break; }
      if (hit) { parts[key] = hit; this.report.found.push(`${key} = ${hit.name}`); }
    }
    if (!parts.torso) Object.assign(parts, findPartsByShape(scene, this.report));

    // Vortex body files have no head: add a plain one (the face is drawn on it).
    if (parts.torso && !parts.head) {
      parts.head = makeHead(parts.torso, turned);
      this.report.found.push('head = added (the model has none)');
    }
    for (const key of ['torso', 'armL', 'armR', 'legL', 'legR']) if (!parts[key]) this.report.missing.push(key);
    if (!parts.torso) {
      throw new Error(`Could not find the torso in this model. Missing: ${this.report.missing.join(', ')}. ` +
        'Add the node names to avatars/rig-map.json.');
    }

    // Scale the model so it is about 5.2 units tall, like the block avatar, feet at y = 0.
    const box = new Box3().setFromObject(turned);
    const size = box.getSize(new Vector3());
    const scale = size.y > 0 ? 5.2 / size.y : 1;
    const holder = new Group();
    holder.scale.setScalar(scale);
    holder.position.set(-(box.min.x + size.x / 2) * scale, -box.min.y * scale, -(box.min.z + size.z / 2) * scale);
    holder.add(turned);
    this.root.add(holder);
    this.root.updateMatrixWorld(true);

    // Make a pivot at each joint and hang the part (with everything attached to it) from it.
    const boxes = {};
    for (const [key, node] of Object.entries(parts)) boxes[key] = new Box3().setFromObject(node);
    const order = ['hips', 'torso', 'head', 'armL', 'armR', 'legL', 'legR'];
    this.pivots.root = this.root;
    for (const key of order) {
      const node = parts[key];
      if (!node) continue;
      const b = boxes[key];
      const [fx, fy] = JOINT[key];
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
    this.breathBase = this.pivots.torso.position.y;

    // Meshes of each body part, with their own material copies for body colours.
    this.partMeshes = {};
    for (const key of ['head', 'torso', 'armL', 'armR', 'legL', 'legR']) {
      const list = [];
      parts[key]?.traverse((o) => {
        if (!o.isMesh) return;
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
        o.userData.baseColors = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => m.color?.clone());
        o.userData.baseMaps = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => m.map || null);
        list.push(o);
      });
      this.partMeshes[key] = list;
    }

    // Where accessory placeholders go.
    const local = (pivot, x, y, z) => pivot.worldToLocal(new Vector3(x, y, z));
    const hb0 = boxes.head, tb = boxes.torso;
    const hc = hb0.getCenter(new Vector3()), tc = tb.getCenter(new Vector3());
    this.root.updateMatrixWorld(true);
    this.anchors = {
      head: {
        pivot: this.pivots.head, size: hb0.max.x - hb0.min.x,
        top: local(this.pivots.head, hc.x, hb0.max.y, hc.z),
        front: local(this.pivots.head, hc.x, hc.y, hb0.max.z),
      },
      torso: {
        pivot: this.pivots.torso, size: tb.max.x - tb.min.x,
        back: local(this.pivots.torso, tc.x, tc.y + (tb.max.y - tb.min.y) * 0.1, tb.min.z),
        front: local(this.pivots.torso, tc.x, tb.max.y - (tb.max.y - tb.min.y) * 0.2, tb.max.z),
      },
    };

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

/** Vortex body colours tint each part; without an outfit the model keeps its own colours. */
GlbAvatar.prototype.setPartColors = function setPartColors(colors, fromOutfit) {
  for (const [key, meshes] of Object.entries(this.partMeshes || {})) {
    for (const mesh of meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m, i) => {
        if (!m.color) return;
        if (fromOutfit && colors[key]) m.color.set(colors[key]);
        else if (mesh.userData.baseColors?.[i]) m.color.copy(mesh.userData.baseColors[i]);
      });
    }
  }
};

/**
 * Shirt/pants textures. This assumes the model's UVs follow the Vortex clothing
 * template (to be checked with the real male.glb / female.glb).
 */
GlbAvatar.prototype.setPartTextures = function setPartTextures(textures) {
  for (const [key, meshes] of Object.entries(this.partMeshes || {})) {
    if (key === 'head') continue;
    for (const mesh of meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m, i) => {
        if (textures?.[key]) { m.map = textures[key]; m.color?.set('#ffffff'); }
        else m.map = mesh.userData.baseMaps?.[i] || null;
        m.needsUpdate = true;
      });
    }
  }
};

/**
 * Finds R6 parts by where they are, for models whose part names say nothing
 * (like Vortex's R7Body_1..5). The avatar's left is +x after turning.
 */
function findPartsByShape(scene, report) {
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (!meshes.length) return {};
  const info = meshes.map((m) => {
    const b = new Box3().setFromObject(m);
    return { m, b, c: b.getCenter(new Vector3()), s: b.getSize(new Vector3()) };
  });
  const all = new Box3(); info.forEach((i) => all.union(i.b));
  const width = all.max.x - all.min.x;
  const midX = (all.min.x + all.max.x) / 2;
  const central = info.filter((i) => Math.abs(i.c.x - midX) < width * 0.12);
  if (!central.length) return {};
  const torso = central.reduce((a, b) => (b.s.x > a.s.x ? b : a));         // widest middle part
  const above = central.filter((i) => i !== torso && i.c.y > torso.b.max.y - 1e-6);
  const head = above.length ? above.reduce((a, b) => (b.c.y > a.c.y ? b : a)) : null;
  const sides = info.filter((i) => !central.includes(i));
  const pick = (list, left) => list.filter((i) => (left ? i.c.x > midX : i.c.x < midX))
    .reduce((a, b) => (!a || b.s.y * b.s.x > a.s.y * a.s.x ? b : a), null)?.m;
  const arms = sides.filter((i) => i.c.y >= torso.b.min.y);
  const legs = sides.filter((i) => i.c.y < torso.b.min.y);
  const parts = { torso: torso.m, armL: pick(arms, true), armR: pick(arms, false), legL: pick(legs, true), legR: pick(legs, false) };
  if (head) parts.head = head.m;
  for (const [k, v] of Object.entries(parts)) if (v) report.found.push(`${k} = ${v.name || 'unnamed'} (by position)`);
  return parts;
}

/** A plain head on top of the torso, sized like an R6 head (0.6 of the torso width). */
function makeHead(torsoNode, parent) {
  const tb = new Box3().setFromObject(torsoNode);
  const w = (tb.max.x - tb.min.x) * 0.6;
  const head = new Mesh(new BoxGeometry(w, w, w), new MeshStandardMaterial({ color: 0xf2c9a0, roughness: 0.8 }));
  head.name = 'VorTuberHead';
  parent.add(head);
  parent.updateMatrixWorld(true);
  head.position.copy(parent.worldToLocal(new Vector3((tb.min.x + tb.max.x) / 2, tb.max.y + w / 2, (tb.min.z + tb.max.z) / 2)));
  return head;
}

function isDescendant(o, ancestor) {
  for (let p = o.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}
