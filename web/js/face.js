// Face drawn onto a canvas texture. Parts are swapped, never stretched:
// eyes open/closed, mouth closed/smile/half/open. Eyebrows and pupils slide.
//
// A "face pack" maps part names to either an Image (user upload, Stage 2)
// or nothing; missing parts fall back to the built-in drawing.

import { CanvasTexture, SRGBColorSpace } from 'three';

const SIZE = 256;

export const FACE_PARTS = ['eyeOpen', 'eyeClosed', 'pupil', 'brow',
  'mouthClosed', 'mouthSmile', 'mouthHalf', 'mouthOpen'];

// Layout in canvas pixels (avatar's right eye is drawn on the left of the texture)
const L = {
  eyeY: 104, eyeDX: 50, eyeW: 34, eyeH: 46,
  browY: 62, browW: 40, browH: 10,
  mouthY: 182, mouthW: 84, mouthH: 50,
};

const INK = '#1d1d24';

const builtin = {
  eyeOpen(ctx, x, y) {
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.ellipse(x, y, L.eyeW / 2, L.eyeH / 2, 0, 0, Math.PI * 2); ctx.fill();
  },
  pupil(ctx, x, y) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(x - 4, y - 8, 7, 9, 0, 0, Math.PI * 2); ctx.fill();
  },
  eyeClosed(ctx, x, y) {
    ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y - 6, L.eyeW / 2 + 2, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  },
  brow(ctx, x, y) {
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.roundRect(x - L.browW / 2, y - L.browH / 2, L.browW, L.browH, 5); ctx.fill();
  },
  mouthClosed(ctx, x, y) {
    ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y - 22, 26, Math.PI * 0.28, Math.PI * 0.72); ctx.stroke();
  },
  mouthSmile(ctx, x, y) {
    ctx.strokeStyle = INK; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y - 30, 38, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
  },
  mouthHalf(ctx, x, y) {
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.ellipse(x, y, 18, 11, 0, 0, Math.PI * 2); ctx.fill();
  },
  mouthOpen(ctx, x, y) {
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.moveTo(x - 30, y - 14); ctx.lineTo(x + 30, y - 14);
    ctx.quadraticCurveTo(x + 30, y + 26, x, y + 26); ctx.quadraticCurveTo(x - 30, y + 26, x - 30, y - 14);
    ctx.fill();
    ctx.fillStyle = '#d9505e';
    ctx.beginPath(); ctx.ellipse(x, y + 14, 14, 7, 0, 0, Math.PI * 2); ctx.fill();
  },
};

function drawPart(ctx, pack, name, x, y, flip = false) {
  const img = pack?.[name];
  if (img && img.complete && img.naturalWidth) {
    // Images keep their proportions; they are scaled to fit the part's box.
    const box = name.startsWith('mouth') ? [L.mouthW, L.mouthH]
      : name === 'brow' ? [L.browW, L.browH * 2] : [L.eyeW * 1.4, L.eyeH * 1.2];
    const s = Math.min(box[0] / img.naturalWidth, box[1] / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore();
    return;
  }
  ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
  builtin[name](ctx, 0, 0);
  ctx.restore();
}

export class FaceRenderer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.pack = {};
    this.skin = '#f2c9a0';
    this.transparent = false;  // true when the face is a decal over a model's head
    this.eyeClosedL = false;
    this.eyeClosedR = false;
    this.lastKey = '';
    this.still = null;         // a Vortex face picture shown as is (does not animate)
  }

  setStill(img) { this.still = img || null; this.lastKey = ''; }

  setSkin(color) { this.skin = color; this.lastKey = ''; }
  setPack(pack) { this.pack = pack || {}; this.lastKey = ''; }

  /** face: { blinkL, blinkR, mouth, smile, browL, browR, lookX, lookY } */
  update(face) {
    if (this.still) {
      if (this.lastKey === 'still') return;
      this.lastKey = 'still';
      const { ctx } = this;
      ctx.clearRect(0, 0, SIZE, SIZE);
      if (!this.transparent) { ctx.fillStyle = this.skin; ctx.fillRect(0, 0, SIZE, SIZE); }
      ctx.drawImage(this.still, 0, 0, SIZE, SIZE);
      this.texture.needsUpdate = true;
      return;
    }
    // Hysteresis so eyes do not flicker between parts.
    this.eyeClosedL = this.eyeClosedL ? face.blinkL > 0.4 : face.blinkL > 0.55;
    this.eyeClosedR = this.eyeClosedR ? face.blinkR > 0.4 : face.blinkR > 0.55;
    const mouth = face.mouth > 0.55 ? 'mouthOpen' : face.mouth > 0.2 ? 'mouthHalf'
      : face.smile > 0.45 ? 'mouthSmile' : 'mouthClosed';
    const px = Math.round(face.lookX * 6), py = Math.round(-face.lookY * 6);
    const bl = Math.round(-face.browL * 10), br = Math.round(-face.browR * 10);
    const key = [this.eyeClosedL, this.eyeClosedR, mouth, px, py, bl, br].join();
    if (key === this.lastKey) return;
    this.lastKey = key;

    const { ctx } = this;
    ctx.clearRect(0, 0, SIZE, SIZE);
    if (!this.transparent) { ctx.fillStyle = this.skin; ctx.fillRect(0, 0, SIZE, SIZE); }
    const cx = SIZE / 2;
    // The texture faces the viewer, so the avatar's left eye is on the right side.
    const eyes = [
      { x: cx + L.eyeDX, closed: this.eyeClosedL, brow: bl, flip: true },
      { x: cx - L.eyeDX, closed: this.eyeClosedR, brow: br, flip: false },
    ];
    for (const e of eyes) {
      drawPart(ctx, this.pack, 'brow', e.x, L.browY + e.brow, e.flip);
      if (e.closed) {
        drawPart(ctx, this.pack, 'eyeClosed', e.x, L.eyeY, e.flip);
      } else {
        drawPart(ctx, this.pack, 'eyeOpen', e.x, L.eyeY, e.flip);
        drawPart(ctx, this.pack, 'pupil', e.x + px, L.eyeY + py, false);
      }
    }
    drawPart(ctx, this.pack, mouth, cx, L.mouthY);
    this.texture.needsUpdate = true;
  }
}
