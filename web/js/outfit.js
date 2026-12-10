// Vortex outfits: body colours and accessories.
//
// An outfit comes from https://playvortex.io/api/users/<id>/outfit (through the
// local server, which checks and caches it). Item pictures and models cannot be
// downloaded yet, so accessories are drawn as simple placeholder shapes in the
// right place, and shirts/pants/faces are listed but not drawn yet.

import { Group, Mesh, BoxGeometry, CylinderGeometry, MeshStandardMaterial } from 'three';

// Assumed order of body_colors (the classic R6 order). Change here if Vortex differs.
export const BODY_COLOR_PARTS = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'];

/** Colour for each body part: the outfit's body colours, or the manual colours. */
export function partColors(settings) {
  const bc = settings.outfit?.body_colors;
  if (Array.isArray(bc) && bc.length === 6) {
    return Object.fromEntries(BODY_COLOR_PARTS.map((p, i) => [p, bc[i]]));
  }
  const c = settings.colors;
  return { head: c.skin, torso: c.shirt, armL: c.skin, armR: c.skin, legL: c.pants, legR: c.pants };
}

/** Items of the outfit that are 3D accessories (everything except shirt, pants and face). */
export function accessoryItems(outfit) {
  if (!outfit) return [];
  const ids = new Set(outfit.accessory_ids || []);
  return (outfit.items || []).filter((it) => ids.has(it.id) || !['shirt', 'pant', 'face'].includes(it.type));
}

const TYPE_COLORS = {
  hat: 0x8e5bd6, hair: 0x6b4a2b, face_accessory: 0x222222, back_accessory: 0xd68a2e,
};

/**
 * Placeholder shapes for accessories.
 * anchors: { head: { pivot, top: Vector3, front: Vector3, size }, torso: { pivot, back: Vector3, front: Vector3, size } }
 * Returns the groups that were added (so they can be removed later).
 */
export function addAccessoryPlaceholders(items, anchors) {
  const added = [];
  let hatLevel = 0;
  for (const it of items) {
    const g = new Group();
    g.name = `placeholder:${it.type}:${it.id}`;
    g.userData = { itemId: it.id, itemName: it.name, placeholder: true };
    const mat = new MeshStandardMaterial({ color: TYPE_COLORS[it.type] ?? 0x4fa3a5, roughness: 0.6 });
    const box = (w, h, d, x, y, z) => { const m = new Mesh(new BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); };
    const H = anchors.head, T = anchors.torso, s = H.size;

    if (it.type === 'hat') {
      const brim = new Mesh(new CylinderGeometry(0.62 * s, 0.62 * s, 0.06 * s, 24), mat);
      brim.position.y = 0.03 * s;
      g.add(brim);
      box(0.72 * s, 0.42 * s, 0.72 * s, 0, 0.27 * s, 0);
      g.position.copy(H.top).setY(H.top.y + 0.05 * s + hatLevel * 0.5 * s);
      hatLevel++;
      H.pivot.add(g);
    } else if (it.type === 'hair') {
      box(1.08 * s, 0.22 * s, 1.08 * s, 0, 0.06 * s, 0);          // on top
      box(1.08 * s, 0.6 * s, 0.14 * s, 0, -0.25 * s, -0.5 * s);   // down the back
      g.position.copy(H.top);
      H.pivot.add(g);
    } else if (it.type === 'face_accessory') {
      box(0.36 * s, 0.16 * s, 0.06 * s, 0.22 * s, 0, 0);
      box(0.36 * s, 0.16 * s, 0.06 * s, -0.22 * s, 0, 0);
      box(0.9 * s, 0.04 * s, 0.05 * s, 0, 0.05 * s, 0);
      g.position.copy(H.front).add({ x: 0, y: 0.14 * s, z: 0.04 * s });
      H.pivot.add(g);
    } else if (it.type === 'back_accessory') {
      box(0.6 * T.size, 0.6 * T.size, 0.25 * T.size, 0, 0, -0.125 * T.size);
      g.position.copy(T.back);
      T.pivot.add(g);
    } else {
      // Unknown type (neck, waist, shoulder, ...): small marker on the chest.
      box(0.25 * T.size, 0.25 * T.size, 0.1 * T.size, 0, 0, 0.05 * T.size);
      g.position.copy(T.front);
      T.pivot.add(g);
    }
    added.push(g);
  }
  return added;
}
