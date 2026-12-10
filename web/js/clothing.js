// Vortex shirts and pants: 512x512 images that wrap around the body like
// classic clothing. The shirt covers the torso and arms, the pants cover the
// torso and legs, and the shirt is drawn over the pants.
//
// Template layout (pixels, measured from Vortex shirt/pants images). "Right" and
// "left" are the avatar's own sides. Each rect is [x0, y0, x1, y1].

import { CanvasTexture, SRGBColorSpace } from 'three';

const SIZE = 512;

export const TEMPLATE = {
  torso: {
    top: [158, 79, 262, 133], bottom: [158, 243, 262, 297],
    right: [102, 135, 156, 241], front: [158, 135, 262, 241],
    left: [264, 135, 318, 241], back: [320, 135, 424, 241],
  },
  // Right limb (drawn on the left of the image): outer side, front, inner side, back
  limbR: {
    right: [10, 317, 64, 423], front: [66, 317, 120, 423], left: [122, 317, 176, 423],
    back: [178, 317, 232, 423], top: [66, 261, 120, 315], bottom: [66, 425, 120, 479],
  },
  // Left limb (drawn on the right of the image): back, inner side, front, outer side
  limbL: {
    back: [278, 317, 332, 423], right: [334, 317, 388, 423], front: [390, 317, 444, 423],
    left: [446, 317, 500, 423], top: [390, 261, 444, 315], bottom: [390, 425, 444, 479],
  },
};

// Which template block and which clothes each body part uses.
export const PART_CLOTHES = {
  torso: { block: 'torso', shirt: true, pants: true },
  armL: { block: 'limbL', shirt: true, pants: false },
  armR: { block: 'limbR', shirt: true, pants: false },
  legL: { block: 'limbL', shirt: false, pants: true },
  legR: { block: 'limbR', shirt: false, pants: true },
};

/**
 * Sets the UVs of a BoxGeometry so each side shows its square of the template.
 * BoxGeometry sides are, in order: +x (avatar's left), -x (right), +y (top), -y (bottom),
 * +z (front), -z (back); 4 vertices each.
 */
export function applyTemplateUVs(geometry, blockName) {
  const rects = TEMPLATE[blockName];
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const n = (v, a, b) => (b - a > 1e-9 ? (v - a) / (b - a) : 0.5);
  const sides = ['left', 'right', 'top', 'bottom', 'front', 'back'];
  for (let side = 0; side < 6; side++) {
    const r = rects[sides[side]];
    for (let k = 0; k < 4; k++) {
      const i = side * 4 + k;
      const x = n(pos.getX(i), min.x, max.x), y = n(pos.getY(i), min.y, max.y), z = n(pos.getZ(i), min.z, max.z);
      // s: left->right and t: bottom->top, as seen looking at that side from outside.
      let s, t;
      switch (sides[side]) {
        case 'front': s = x; t = y; break;
        case 'back': s = 1 - x; t = y; break;
        case 'left': s = 1 - z; t = y; break;   // +x side, seen from the avatar's left
        case 'right': s = z; t = y; break;      // -x side, seen from the avatar's right
        case 'top': s = x; t = 1 - z; break;    // front edge at the bottom of the square
        case 'bottom': s = x; t = z; break;     // front edge at the top of the square
        default: s = 0; t = 0;
      }
      uv.setXY(i, (r[0] + s * (r[2] - r[0])) / SIZE, 1 - (r[3] - t * (r[3] - r[1])) / SIZE);
    }
  }
  uv.needsUpdate = true;
}

const imageCache = new Map();

/** Loads an item picture through the local server (cached). Resolves to null if missing. */
export function loadItemImage(id) {
  if (!id) return Promise.resolve(null);
  if (!imageCache.has(id)) {
    imageCache.set(id, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { imageCache.delete(id); resolve(null); };
      img.src = `/api/vortex/image/${encodeURIComponent(id)}`;
    }));
  }
  return imageCache.get(id);
}

/** Texture for one body part: its body colour, then pants, then shirt. */
export function clothingTexture(part, color, shirtImg, pantsImg) {
  const use = PART_CLOTHES[part];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  if (use?.pants && pantsImg) ctx.drawImage(pantsImg, 0, 0, SIZE, SIZE);
  if (use?.shirt && shirtImg) ctx.drawImage(shirtImg, 0, 0, SIZE, SIZE);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
