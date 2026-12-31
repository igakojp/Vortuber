// The avatar's mouse and mouse pad. Like the keyboard it is measured in millimetres: x to the right, y up, and z
// toward the person who uses it. It lies on y = 0.
import * as THREE from '../vendor/three/three.module.js';
import { Shape, inset } from './keyboard.js';

export const PAD = { width: 220, depth: 210, high: 3 };
const ROOM = { x: 60, z: 26 }; // how far the mouse goes from the middle of the pad
const SIZE = 1.25; // a bit larger than real, as the avatar's hands are too

// The shape seen from above: a rounded rectangle with a waist.
function outline(a) {
  const c = Math.cos(a), s = Math.sin(a);
  const z = 61 * Math.sign(s) * Math.abs(s) ** 0.75;
  const waist = 1 - 0.11 * Math.exp(-(((z + 4) / 24) ** 2));
  return [33 * Math.sign(c) * Math.abs(c) ** 0.7 * waist, z];
}
// Seen from the side: highest under the palm, low at the buttons.
const height = (z) => 39 - (z < 12 ? 0.0033 : 0.0068) * (z - 12) ** 2;
const topAt = (x, z) => 2 + height(z) * (1 - Math.min(1, Math.hypot(x / 33, z / 61)) ** 4) ** 0.5;

function shell() {
  const RINGS = 26, AROUND = 72;
  const pos = [], uv = [], index = [];
  for (let i = 0; i <= RINGS; i++) {
    const r = Math.sin((i / RINGS) * (Math.PI / 2));
    for (let j = 0; j < AROUND; j++) {
      const [ox, oz] = outline((j / AROUND) * Math.PI * 2);
      const x = ox * r, z = oz * r;
      pos.push(x, 2 + height(z) * Math.sqrt(1 - r ** 4), z);
      uv.push(0.5 + x / 70, 0.5 - z / 126);
      if (i < RINGS) {
        const a = i * AROUND + j, b = i * AROUND + ((j + 1) % AROUND);
        index.push(a, b, b + AROUND, a, b + AROUND, a + AROUND);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  g.attributes.position.setUsage(THREE.DynamicDrawUsage);
  return g;
}

// The gaps between the buttons, and the slot the wheel is in.
function lines() {
  const c = document.createElement('canvas');
  c.width = 560;
  c.height = 1008;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 560, 1008);
  x.scale(8, 8);
  x.translate(35, 63);
  x.strokeStyle = '#1a1a1a';
  x.lineWidth = 1.1;
  x.beginPath(); x.moveTo(0, -63); x.lineTo(0, -6); x.moveTo(-35, 1); x.quadraticCurveTo(-14, -6, 0, -6); x.quadraticCurveTo(14, -6, 35, 1); x.stroke();
  x.fillStyle = '#111';
  x.beginPath(); x.roundRect(-5, -50, 10, 29, 5); x.fill();
  return Object.assign(new THREE.CanvasTexture(c), { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
}

function shadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 20, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,.75)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function padShape(grow, bottom, top) {
  const shape = new Shape();
  const w = PAD.width / 2 + grow, d = PAD.depth / 2 + grow;
  const rect = [-w, -d, w, d];
  shape.add([
    { rect, r: 9, y: bottom, shade: 0.6 }, { rect, r: 9, y: top - 0.5, shade: 0.9 },
    { rect: inset(rect, 0.8), r: 8.5, y: top, shade: 1, sharp: true }, ...Shape.fill(inset(rect, 0.8), 8.5, top, 1, [0.5, 0]),
  ]);
  return shape.build();
}

export function createMouse(reflections) {
  const group = new THREE.Group();
  const plastic = new THREE.MeshStandardMaterial({ roughness: 0.42, envMap: reflections, envMapIntensity: 0.45, map: lines() });
  const parts = new THREE.MeshStandardMaterial({ roughness: 0.5, envMap: reflections, envMapIntensity: 0.4 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#19191b', roughness: 0.8, flatShading: true });
  const lit = new THREE.MeshBasicMaterial();
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true });

  const pad = new THREE.Mesh(padShape(0, 0, PAD.high), cloth);
  const rim = new THREE.Mesh(padShape(1.6, 0.3, PAD.high - 1), lit); // the light around the pad
  const body = new THREE.Group();
  const cover = new THREE.Mesh(shell(), plastic);
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 5.5, 22).rotateZ(Math.PI / 2), rubber));
  wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(11.4, 11.4, 7.4, 22).rotateZ(Math.PI / 2), lit));
  wheel.position.set(0, topAt(0, -35) - 6.5, -35);
  const thumbs = [-10, 10].map((z) => new THREE.Mesh(new THREE.BoxGeometry(5, 6.5, 17), parts));
  thumbs.forEach((m, i) => m.position.set(-29, 23, i ? 10 : -9));
  const edge = Array.from({ length: 48 }, (_, i) => { const [x, z] = outline((i / 48) * Math.PI * 2); return new THREE.Vector3(x, 3.6, z); });
  const ring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 96, 1.5, 6, true), lit);
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(92, 146).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadow(), transparent: true, depthWrite: false }));
  dark.position.y = 0.4;
  body.add(cover, wheel, ...thumbs, ring, dark);
  body.scale.setScalar(SIZE);
  body.position.y = PAD.high;
  group.add(pad, rim, body);
  group.traverse((m) => { m.frustumCulled = false; });

  const place = cover.geometry.attributes.position;
  const restY = Float32Array.from({ length: place.count }, (_, i) => place.getY(i));
  // How much each point goes down with the left and the right button.
  const press = [0, 1].map((b) => Float32Array.from({ length: place.count }, (_, i) => {
    const x = place.getX(i), z = place.getZ(i);
    if ((b ? x : -x) < 0.4 || z > -5) return 0;
    return 2.6 * Math.min(1, (-5 - z) / 25);
  }));
  const depth = [0, 0];
  const held = new Set();
  let roll = 0;
  const light = { x: 0, z: 0, litAt: -1e9, down: false }; // stands in for a key when the lights are worked out

  return {
    group,
    light,
    get busy() { return held.size > 0; },
    click(button, down, now) {
      if (down) held.add(button); else held.delete(button);
      light.down = held.size > 0;
      light.litAt = now;
    },
    scroll(by) { roll += by * 0.55; },
    release() { held.clear(); light.down = false; },
    // Where the palm rests, in the group's own space.
    palm: (target) => target.set(body.position.x, PAD.high + (topAt(0, 22) - 1) * SIZE, body.position.z + 14 * SIZE),
    paint({ keyColor, sideColor, caseColor }, strip) {
      plastic.color.set(keyColor);
      parts.color.set(sideColor);
      cloth.color.set(caseColor).multiplyScalar(0.7);
      rim.visible = strip;
    },
    // x and y: from 0 to 1, where the mouse should be on the pad.
    step(dt, x, y, color) {
      const k = 1 - Math.exp(-dt * 24);
      body.position.x += ((x * 2 - 1) * ROOM.x - body.position.x) * k;
      body.position.z += ((y * 2 - 1) * ROOM.z - body.position.z) * k;
      lit.color.copy(color);
      wheel.rotation.x += (roll - wheel.rotation.x) * (1 - Math.exp(-dt * 18));
      let moved = false;
      for (const b of [0, 1]) {
        const goal = held.has(b + 1) ? 1 : 0;
        if (depth[b] === goal) continue;
        depth[b] += (goal - depth[b]) * (1 - Math.exp(-dt * 45));
        if (Math.abs(goal - depth[b]) < 0.02) depth[b] = goal;
        moved = true;
      }
      thumbs.forEach((m, i) => { m.position.x = held.has(5 - i) ? -27.6 : -29; });
      wheel.position.y = topAt(0, -35) - (held.has(3) ? 8.5 : 6.5);
      if (!moved) return;
      for (let i = 0; i < place.count; i++) place.setY(i, restY[i] - press[0][i] * depth[0] - press[1][i] * depth[1]);
      place.needsUpdate = true;
    },
  };
}
