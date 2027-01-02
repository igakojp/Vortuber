// What rhythm games need on the desk: a pen tablet that shows where you aim, a display that counts your keys, and sparks.
// Measured in millimetres like the keyboard: x to the right, y up, and z toward the person who plays.
import * as THREE from '../vendor/three/three.module.js';
import { edgePoints } from './keyboard.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const texture = (width, height) => {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return Object.assign(new THREE.CanvasTexture(c), { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
};
const FONT = 'Bahnschrift, "Segoe UI", "Helvetica Neue", sans-serif';

// A flat slab with round corners and a small bevel. Its bottom is on y = 0.
function slab(width, depth, round, high) {
  const ring = (less, y) => edgePoints(-width / 2 + less, -depth / 2 + less, width / 2 - less, depth / 2 - less, Math.max(0.5, round - less)).map((p) => V3(p.x, y, p.z));
  const rings = [ring(0.8, 0), ring(0, 0.8), ring(0, high - 1.1), ring(0.35, high - 0.35), ring(1.1, high)];
  const pos = [], put = (...points) => { for (const p of points) pos.push(p.x, p.y, p.z); };
  const n = rings[0].length, last = rings.at(-1), middle = V3(0, high, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let r = 0; r + 1 < rings.length; r++) { const [a, b] = [rings[r], rings[r + 1]]; put(a[i], b[i], b[j], a[i], b[j], a[j]); }
    put(last[i], middle, last[j]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// A line of light around the foot of something.
function lightLine(width, depth, round, y) {
  const points = edgePoints(-width / 2, -depth / 2, width / 2, depth / 2, round).map((p) => V3(p.x, y, p.z));
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 160, 0.9, 6, true), new THREE.MeshBasicMaterial({ color: '#000000' }));
}

const TRAIL = 28, HITS = 8;
const TRAIL_MS = 260, HIT_MS = 420;

// ---- The pen tablet. It is used like a mouse from mouse.js and has the same functions ----
export function createTablet(reflections, { size: want = 1 } = {}, mirrored = false) {
  const size = 1.15 * want, flip = mirrored ? -1 : 1;
  const group = new THREE.Group();
  const device = new THREE.Group();
  device.scale.setScalar(size);
  group.add(device);
  const W = 232, D = 146, HIGH = 7.5;
  const area = { w: 196, d: 122, x: 11 * flip }; // where the pen works. The keys are on the side of the other hand
  const pad = { width: W * size, depth: D * size };
  const shine = (roughness, more) => new THREE.MeshStandardMaterial({ roughness, envMap: reflections, envMapIntensity: 0.5, ...more });

  const shell = new THREE.Mesh(slab(W, D, 9, HIGH), shine(0.5, { side: THREE.DoubleSide }));
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(area.w, area.d).rotateX(-Math.PI / 2).translate(area.x, HIGH + 0.15, 0), shine(0.82, { map: texture(1024, 640), envMapIntensity: 0.2 }));
  const rim = lightLine(W + 1, D + 1, 9.5, 1.2);
  const buttons = [0, 1, 2, 3].map((i) => {
    const m = new THREE.Mesh(slab(9, 17, 3, 1.6), shine(0.42, { side: THREE.DoubleSide }));
    m.position.set(-flip * (W / 2 - 12), HIGH - 0.3, (i - 1.5) * 22);
    return m;
  });

  // The light on it: where the cursor was, and a circle that pops for every hit.
  const uniforms = {
    reach: { value: new THREE.Vector2(area.w / 2, area.d / 2) },
    trail: { value: Array.from({ length: TRAIL }, () => V3(0, 0, 1)) }, // x, z, and how old from 0 to 1
    hits: { value: Array.from({ length: HITS }, () => V3(0, 0, 1)) },
    hitColor: { value: Array.from({ length: HITS }, () => new THREE.Color()) },
    color: { value: new THREE.Color('#ff66ab') },
    spot: { value: V3() }, // the cursor, and how long a key is held: it gets a ring around it like on a slider
  };
  const light = new THREE.Mesh(new THREE.PlaneGeometry(area.w, area.d).rotateX(-Math.PI / 2).translate(area.x, HIGH + 0.4, 0), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'uniform vec2 reach; varying vec2 at; void main() { at = (uv * 2.0 - 1.0) * vec2(reach.x, -reach.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 trail[${TRAIL}]; uniform vec3 hits[${HITS}]; uniform vec3 hitColor[${HITS}]; uniform vec3 color; uniform vec3 spot; varying vec2 at;
      float line(vec2 a, vec2 b) { vec2 d = b - a; float l = dot(d, d); return length(at - a - d * (l > 0.0 ? clamp(dot(at - a, d) / l, 0.0, 1.0) : 0.0)); }
      float ring(float d, float r, float w) { return smoothstep(w, w * 0.45, abs(d - r)); }
      void main() {
        float tail = 0.0;
        for (int i = 0; i < ${TRAIL - 1}; i++) {
          float young = 1.0 - trail[i + 1].z;
          if (young <= 0.0) break;
          float d = line(trail[i].xy, trail[i + 1].xy), w = 1.2 + 3.4 * young;
          tail = max(tail, young * (0.9 * smoothstep(w, w * 0.35, d) + 0.35 * exp(-d * d / (w * w * 5.0))));
        }
        vec3 c = color * tail;
        for (int i = 0; i < ${HITS}; i++) {
          float age = hits[i].z;
          if (age >= 1.0) continue;
          float out1 = 1.0 - (1.0 - age) * (1.0 - age), r = 13.0 * (1.0 + 0.55 * out1), fade = (1.0 - age) * (1.0 - age), d = length(at - hits[i].xy);
          c += hitColor[i] * fade * (0.5 * smoothstep(r, r - 1.5, d) + 0.28 * exp(-max(0.0, d - r) / 5.0));
          c += vec3(1.0) * fade * ring(d, r, 2.0);
          c += vec3(1.0) * ring(d, 13.0 + 24.0 * out1, 1.1) * fade * 0.5;
        }
        float d = length(at - spot.xy);
        c += color * spot.z * (0.9 * ring(d, 17.0 + 3.0 * spot.z, 1.6) + 0.25 * smoothstep(20.0, 4.0, d));
        c += mix(color, vec3(1.0), 0.75) * smoothstep(4.4, 3.2, d) + color * 0.5 * exp(-d * d / 60.0);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  // The pen leans toward the hand that holds it.
  const lean = V3();
  const pen = new THREE.Group();
  const outline = (points) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const barrel = new THREE.Mesh(outline([[2.2, 7], [4.2, 15], [5.2, 24], [5.4, 52], [4.6, 96], [4.4, 104], [3.4, 107], [0, 107.5]]), shine(0.4));
  const grip = new THREE.Mesh(outline([[5.45, 22], [6.1, 25], [6.3, 42], [5.6, 50]]), shine(0.85));
  const nib = new THREE.Mesh(outline([[0, 0], [1, 0.5], [1.2, 2], [2.3, 7.4]]), shine(0.6, { color: '#e9e9ec' }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.9, 8, 32).rotateX(Math.PI / 2).translate(0, 54, 0), new THREE.MeshBasicMaterial({ color: '#000000' }));
  const button = new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 10, 4, 10).translate(0, 33, 5.6), shine(0.35));
  pen.add(barrel, grip, nib, ring, button);
  device.add(shell, sheet, rim, ...buttons, light, pen);
  group.traverse((m) => { m.frustumCulled = false; m.castShadow = m.receiveShadow = !!(m.isMesh && m.material.isMeshStandardMaterial); });

  const held = new Set();
  const place = V3(); // the nib, in the group
  const at = { x: 0, z: 0 }; // the cursor on the working area
  const past = []; // { x, z, t }
  const pops = []; // { x, z, t, color }
  const from = { x: 0, z: 0 };
  const lamp = { x: 0, z: 0, litAt: -1e9, down: false };
  const pressed = new THREE.Color();
  let since = 0, down = 0, hover = 1;

  return {
    group, pad, from, place, sides: 0, tablet: true,
    // turned: the avatar sits behind it and not in front of it.
    face(turned) { lean.set(0.42 * flip, 1, turned ? -0.85 : 0.85).normalize(); pen.quaternion.setFromUnitVectors(V3(0, 1, 0), lean); },
    spot: () => [from.x + place.x, from.z + place.z],
    get busy() { return held.size > 0; },
    click(id, on, now) { if (on) { held.add(id); this.tap(now); } else { held.delete(id); lamp.down = held.size > 0; } },
    scroll() {},
    release() { held.clear(); lamp.down = false; },
    // A key or the pen hits a circle where the cursor is. hold: a key that stays down.
    tap(now, count = 0) {
      since = now;
      lamp.litAt = now;
      lamp.down = true;
      pops.unshift({ ...at, t: now, n: count });
      pops.length = Math.min(pops.length, HITS);
    },
    hold(on, now) { if (on && !down) since = now; down = on ? 1 : 0; if (!on && !held.size) lamp.down = false; },
    palm: (target) => target.copy(lean).multiplyScalar(30 * size).add(place),
    paint({ keyColor, sideColor, caseColor, color, mouseLook = {} }) {
      const own = mouseLook.match === false;
      const c = own ? { shell: mouseLook.body, pen: mouseLook.main, more: mouseLook.side, sheet: mouseLook.pad, print: mouseLook.pad2 } : { shell: caseColor, pen: keyColor, more: sideColor, sheet: '#131217', print: color };
      shell.material.color.set(c.shell);
      barrel.material.color.set(c.pen);
      grip.material.color.set('#1a1a1d');
      button.material.color.set(c.more);
      for (const b of buttons) b.material.color.set(c.more);
      const { image: img } = sheet.material.map, x = img.getContext('2d'), k = img.width / area.w, w = area.w, d = area.d;
      x.setTransform(k, 0, 0, k, 0, 0);
      x.fillStyle = c.sheet;
      x.fillRect(0, 0, w, d);
      x.strokeStyle = x.fillStyle = c.print;
      x.globalAlpha = 0.3;
      for (let i = 1; i < 14; i++) for (let j = 1; j < 9; j++) { x.beginPath(); x.arc((i * w) / 14, (j * d) / 9, 0.45, 0, 7); x.fill(); }
      x.globalAlpha = 0.85;
      x.lineWidth = 0.9;
      for (const sx of [0, 1]) for (const sz of [0, 1]) {
        const cx = sx ? w - 5 : 5, cz = sz ? d - 5 : 5;
        x.beginPath(); x.moveTo(cx + (sx ? -9 : 9), cz); x.lineTo(cx, cz); x.lineTo(cx, cz + (sz ? -9 : 9)); x.stroke();
      }
      x.globalAlpha = 1;
      sheet.material.map.needsUpdate = true;
    },
    step(dt, px, py, lightAt) {
      const now = performance.now();
      const k = 1 - Math.exp(-dt * 48);
      at.x += ((px * 2 - 1) * (area.w / 2 - 8) - at.x) * k;
      at.z += ((py * 2 - 1) * (area.d / 2 - 8) - at.z) * k;
      hover += ((held.size ? 0 : 1) - hover) * (1 - Math.exp(-dt * 40));
      pen.position.set(area.x + at.x, HIGH + 0.4 + hover * 2, at.z);
      place.copy(pen.position).multiplyScalar(size);

      const before = past[0];
      if (!before || now - before.t > 7) { past.unshift({ ...at, t: now }); past.length = Math.min(past.length, TRAIL); }
      uniforms.trail.value.forEach((v, i) => { const p = past[i]; if (p) v.set(p.x, p.z, Math.min(1, (now - p.t) / TRAIL_MS)); else v.set(0, 0, 1); });
      uniforms.hits.value.forEach((v, i) => { const p = pops[i]; if (p) v.set(p.x, p.z, Math.min(1, (now - p.t) / HIT_MS)); else v.z = 1; });

      lamp.x = from.x + place.x;
      lamp.z = from.z + place.z;
      const c = lightAt(lamp);
      rim.material.color.copy(c);
      ring.material.color.copy(c);
      // With the lights off, or dark between two hits, the cursor keeps the color of the pen.
      pressed.copy(c);
      if (c.r + c.g + c.b < 0.35) pressed.copy(barrel.material.color).lerp(new THREE.Color('#ffffff'), 0.15);
      uniforms.color.value.lerp(pressed, 0.25);
      // Every 8 hits have a color of their own, like a new combo.
      uniforms.hitColor.value.forEach((v, i) => { if (pops[i]) v.copy(uniforms.color.value).offsetHSL((Math.floor(pops[i].n / 8) % 4) * -0.12, 0, 0); });
      const holding = (down || held.size) && now - since > 170 ? 1 : 0;
      uniforms.spot.value.set(at.x, at.z, uniforms.spot.value.z + (holding - uniforms.spot.value.z) * (1 - Math.exp(-dt * 22)));
    },
    dispose() { group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); } }); },
  };
}

// A flat drawing of it, for the button that picks it.
export function drawTablet(look = null) {
  const line = look ? 'rgb(0 0 0 / 60%)' : 'currentColor';
  return `<svg viewBox="-62 -72 124 144" aria-hidden="true"><rect x="-57" y="-38" width="114" height="78" rx="7" fill="${look ? look.body : 'none'}" stroke="${line}" stroke-width="3"/><rect x="-36" y="-29" width="84" height="60" rx="2" fill="${look ? look.pad || '#131217' : 'none'}" stroke="${line}" stroke-width="2"/>${
    [-20, -7, 6, 19].map((y) => `<rect x="-49" y="${y}" width="6" height="9" rx="2" fill="${look ? look.side : 'currentColor'}"/>`).join('')}<path d="M2 8 42 -54" stroke="${look ? look.main : 'currentColor'}" stroke-width="7" stroke-linecap="round"/><path d="M-2 14l3-7 3 2z" fill="${look ? '#e9e9ec' : 'currentColor'}"/></svg>`;
}

// ---- The display in front of a small keypad: a bar runs out of every key you press, with how often and how fast ----
const SPEED = 62; // mm the bars run in a second
const PAUSE = 25000; // ms without a key until the counts start over
export function createCounter(reflections, keys, { width, corner }) {
  const group = new THREE.Group();
  const W = Math.max(112, width), LANES = 40, D = LANES + 47, HIGH = 6;
  const TALL = 1.45; // it is seen at an angle, so the writing is stretched
  const many = keys.length;
  const shell = new THREE.Mesh(slab(W, D, 6, HIGH), new THREE.MeshStandardMaterial({ roughness: 0.6, envMap: reflections, envMapIntensity: 0.4, side: THREE.DoubleSide }));
  const K = 5; // pixels per mm
  const picture = texture(Math.round((W - 7) * K), Math.round((D - 7) * K));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W - 7, D - 7).rotateX(-Math.PI / 2).translate(0, HIGH + 0.15, 0), new THREE.MeshBasicMaterial({ map: picture, toneMapped: false }));
  group.add(shell, glass);
  group.traverse((m) => { m.frustumCulled = false; });
  shell.castShadow = shell.receiveShadow = true;

  const bars = []; // { i, t0, t1 }, newest last. t1 is 0 while the key is down
  const counts = keys.map(() => 0);
  let times = []; // the presses of the last second
  let total = 0, lastAt = -1e9, shownRate = 0, best = 0, drawnAt = 0, stale = true, turned = false;
  let accent = '#ffffff', rainbow = false, names = keys.map(() => '');
  const colorOf = (i, light = 62) => (rainbow ? `hsl(${(i / many) * 300 + 330} 100% ${light}%)` : accent);

  function draw(now) {
    const c = picture.image, x = c.getContext('2d'), w = W - 7, d = D - 7;
    x.setTransform(K, 0, 0, K, 0, 0);
    x.globalAlpha = 1;
    x.fillStyle = '#0b0a0e';
    x.fillRect(0, 0, w, d);
    // Seen from the viewers' side, so the lanes lie in front of their keys.
    const lanes = keys.map((k) => { const off = k.x - corner.x; const wide = Math.min(k.wide * 19.05 - 3, w - 4); return { x: w / 2 + (turned ? off : -off), wide }; });
    const back = lanes.map((_, i) => i).sort((a, b) => lanes[b].wide - lanes[a].wide); // a long bar key goes behind the others
    for (const i of back) {
      const l = lanes[i], on = bars.some((b) => b.i === i && !b.t1);
      const g = x.createLinearGradient(0, 0, 0, LANES);
      g.addColorStop(0, colorOf(i));
      g.addColorStop(1, 'transparent');
      x.globalAlpha = on ? 0.42 : 0.1;
      x.fillStyle = g;
      x.fillRect(l.x - l.wide / 2, 0, l.wide, LANES - 4);
    }
    for (const i of back) for (const b of bars) {
      if (b.i !== i) continue;
      const near = b.t1 ? ((now - b.t1) / 1000) * SPEED : 0, far = Math.min(LANES - 4, Math.max(near + 2.2, ((now - b.t0) / 1000) * SPEED));
      if (near >= LANES - 4) continue;
      const l = lanes[i], inside = l.wide > 60 ? 0 : 1;
      x.globalAlpha = (l.wide > 60 ? 0.45 : 1) * Math.min(1, (LANES - 2 - near) / 20);
      x.fillStyle = colorOf(i);
      x.beginPath(); x.roundRect(l.x - l.wide / 2 + inside, near, l.wide - inside * 2, far - near, 1.6); x.fill();
      x.fillStyle = 'rgb(255 255 255 / 45%)';
      x.fillRect(l.x - l.wide / 2 + inside + 1, near + 0.5, l.wide - inside * 2 - 2, 0.7);
    }
    x.globalAlpha = 1;
    x.textBaseline = 'middle';
    const text = (words, px, pz, high, color, align = 'center', most) => { x.save(); x.translate(px, pz); x.scale(1, TALL); x.font = `700 ${high}px ${FONT}`; x.textAlign = align; x.fillStyle = color; x.fillText(words, 0, 0, most); x.restore(); };
    const row = LANES + 4.5;
    if (many <= 4) lanes.forEach((l, i) => {
      if (names[i].length === 1 && many === 2) { text(names[i], l.x - l.wide / 2 + 1, row, 6.5, 'rgb(255 255 255 / 50%)', 'left'); text(String(counts[i]), l.x + l.wide / 2 - 1, row, 8, '#ffffff', 'right', l.wide - 9); } else text(String(counts[i]), l.x, row, 7.5, '#ffffff', 'center', l.wide + 1);
    });
    else text(`${total} keys`, w / 2, row, 8, '#ffffff');
    const rate = Math.round(shownRate);
    text(String(rate), w / 2 - 2, d - 14, 20, rate > 7 ? colorOf(0, 70) : '#ffffff', 'right');
    text('per second', w / 2 + 2, d - 18, 7, 'rgb(255 255 255 / 80%)', 'left');
    text(`best ${best}`, w / 2 + 2, d - 8, 6.5, 'rgb(255 255 255 / 55%)', 'left');
    picture.needsUpdate = true;
  }

  return {
    group, depth: D,
    face(on) { if (turned !== on) { turned = on; stale = true; } group.rotation.y = on ? 0 : Math.PI; },
    get total() { return total; },
    press(i, on, now) {
      if (!on) { const b = bars.findLast((v) => v.i === i && !v.t1); if (b) b.t1 = now; return; }
      if (bars.some((b) => b.i === i && !b.t1)) return; // a key that repeats while it is down
      if (now - lastAt > PAUSE) { counts.fill(0); total = 0; best = 0; }
      lastAt = now;
      counts[i]++;
      total++;
      times.push(now);
      bars.push({ i, t0: now, t1: 0 });
      if (bars.length > 60) bars.shift();
    },
    release(now) { for (const b of bars) b.t1 ||= now; },
    paint({ caseColor, effect, color }, labels, usesColor) {
      shell.material.color.set(caseColor);
      accent = effect === 'off' ? '#ffffff' : color;
      rainbow = effect !== 'off' && !usesColor;
      names = labels;
      stale = true;
    },
    rate: () => shownRate,
    step(dt, now) {
      times = times.filter((t) => now - t < 1000);
      if (times.length > best) { best = times.length; stale = true; }
      const before = Math.round(shownRate);
      shownRate += (times.length - shownRate) * (1 - Math.exp(-dt * 12));
      while (bars.length && bars[0].t1 && now - bars[0].t1 > 1000) { bars.shift(); stale = true; }
      if (!stale && !bars.length && before === Math.round(shownRate)) return;
      if (now - drawnAt < 15) return;
      drawnAt = now;
      stale = false;
      draw(now);
    },
    dispose() { for (const m of [shell, glass]) { m.geometry.dispose(); m.material.dispose(); } picture.dispose(); },
  };
}

// ---- Sparks that fly off a key. They are small solid pieces, so they also show on a transparent background ----
const SPARKS = 90;
export function createSparks() {
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ toneMapped: false }), SPARKS);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const all = Array.from({ length: SPARKS }, () => ({ at: V3(), way: V3(), size: 0, left: 0, long: 1 }));
  const m = new THREE.Matrix4(), turn = new THREE.Quaternion(), grow = V3(), tint = new THREE.Color();
  for (let i = 0; i < SPARKS; i++) mesh.setColorAt(i, tint);
  let next = 0;
  return {
    mesh,
    burst(x, y, z, color, many, strong = 1) {
      for (let n = 0; n < many; n++) {
        const i = next++ % SPARKS, s = all[i], a = Math.random() * Math.PI * 2, out = (35 + Math.random() * 75) * strong;
        s.at.set(x + Math.cos(a) * 6, y, z + Math.sin(a) * 6);
        s.way.set(Math.cos(a) * out, (150 + Math.random() * 130) * strong, Math.sin(a) * out);
        s.size = 1.5 + Math.random() * 2;
        s.left = s.long = 0.4 + Math.random() * 0.3;
        mesh.setColorAt(i, tint.copy(color).lerp(new THREE.Color('#ffffff'), Math.random() * 0.6));
      }
      mesh.instanceColor.needsUpdate = true;
      mesh.visible = true;
    },
    step(dt) {
      if (!mesh.visible) return;
      let flying = false;
      all.forEach((s, i) => {
        s.left = Math.max(0, s.left - dt);
        if (s.left) { flying = true; s.way.y -= 620 * dt; s.at.addScaledVector(s.way, dt); }
        const big = s.size * Math.min(1, (s.left / s.long) * 1.6);
        // Stretched along the way they fly.
        turn.setFromUnitVectors(V3(0, 1, 0), grow.copy(s.way).normalize());
        mesh.setMatrixAt(i, m.compose(s.at, turn, grow.set(big, big * 2.2, big)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = flying;
    },
    dispose() { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); },
  };
}
