// What the avatar sits on: a gaming chair or a stool. It stands on the floor at y = 0 and faces the viewers.
import * as THREE from '../vendor/three/three.module.js';

// A flat shape with rounded edges. Its front is at z = 0 and it goes back from there.
function slab(shape, thick, round) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick - 2 * round, bevelEnabled: true, bevelThickness: round, bevelSize: round, bevelOffset: -round, bevelSegments: 4, curveSegments: 14 });
  return g.translate(0, 0, round - thick);
}
function box(w, h, r) {
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}
// The outline of a racing seat, the same on both sides: [half width, height] from the bottom up.
function outline(points) {
  const s = new THREE.Shape(), right = points.map(([x, y]) => new THREE.Vector2(x, y));
  const left = points.map(([x, y]) => new THREE.Vector2(-x, y)).reverse();
  s.moveTo(-right[0].x, right[0].y).lineTo(right[0].x, right[0].y).splineThru(right.slice(1));
  s.lineTo(left[0].x, left[0].y).splineThru(left.slice(1));
  return s;
}

// seat: how high you sit. back: where the back rest starts, behind everything that is worn there.
export function createChair({ type, color, seat, back }, reflections) {
  const group = new THREE.Group(), top = new THREE.Group(), made = []; // top turns along with the body
  group.add(top);
  const mat = (c, roughness, metalness = 0) => {
    const m = new THREE.MeshStandardMaterial({ color: c, roughness, metalness, envMap: reflections, envMapIntensity: metalness ? 1 : 0.4 });
    made.push(m);
    return m;
  };
  const dark = mat('#1d1e21', 0.62), paint = mat(color, 0.58), black = mat('#131315', 0.5), steel = mat('#b9bcc2', 0.28, 1);
  const add = (to, g, m, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    made.push(g);
    to.add(mesh);
    return mesh;
  };
  const flat = (mesh) => { mesh.rotation.x = -Math.PI / 2; return mesh; }; // its front looks up

  if (type === 'stool') {
    const cushion = [[0, -0.26], [1.02, -0.26], [1.12, -0.21], [1.16, -0.13], [1.12, -0.05], [1.02, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y));
    add(top, new THREE.LatheGeometry(cushion, 48), paint, 0, seat, 0.15);
    add(top, new THREE.CylinderGeometry(1.08, 1.02, 0.07, 48), steel, 0, seat - 0.285, 0.15);
    add(group, new THREE.CylinderGeometry(0.13, 0.13, Math.max(0.1, seat - 0.25), 24), steel, 0, (seat - 0.25) / 2, 0.15);
    add(group, new THREE.CylinderGeometry(0.8, 0.9, 0.07, 48), steel, 0, 0.035, 0.15);
  } else {
    // The seat: a dark middle between raised sides in your color.
    flat(add(top, slab(box(1.5, 2.1, 0.22), 0.3, 0.08), dark, 0, seat, 0.2));
    for (const x of [-1, 1]) flat(add(top, slab(box(0.44, 2.16, 0.18), 0.38, 0.1), paint, x * 0.92, seat + 0.03, 0.2));
    // The back rest, wide at the shoulders and narrow at the head.
    const rest = new THREE.Group();
    rest.position.set(0, seat - 0.1, back);
    rest.rotation.x = -0.07;
    top.add(rest);
    add(rest, slab(outline([[0.82, 0], [0.98, 0.9], [1.12, 1.9], [1.34, 2.75], [1.2, 3.35], [0.94, 3.75], [0.86, 4.25], [0.62, 4.5]]), 0.3, 0.09), paint);
    add(rest, slab(outline([[0.56, 0.06], [0.62, 0.9], [0.68, 1.9], [0.8, 2.7], [0.7, 3.3], [0.62, 3.75], [0.56, 4.15], [0.42, 4.34]]), 0.3, 0.06), dark, 0, 0, 0.05);
    flat(add(top, slab(box(0.5, Math.abs(back) + 0.5, 0.1), 0.1, 0.03), black, 0, seat - 0.3, back / 2)); // holds the back rest
    // Five legs on wheels.
    add(group, new THREE.CylinderGeometry(0.11, 0.15, Math.max(0.1, seat - 0.4), 24), black, 0, (seat - 0.1) / 2, 0.1);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 2 * Math.PI + Math.PI / 2, x = Math.cos(a), z = Math.sin(a);
      const spoke = slab(box(1.25, 0.14, 0.05), 0.2, 0.04).translate(0, 0, 0.1);
      add(group, spoke, black, x * 0.66, 0.24, 0.1 + z * 0.66).rotation.y = -a;
      for (const side of [-0.07, 0.07]) {
        const wheel = new THREE.CylinderGeometry(0.11, 0.11, 0.07, 20).rotateX(Math.PI / 2);
        add(group, wheel, dark, x * 1.22 - z * side, 0.11, 0.1 + z * 1.22 + x * side).rotation.y = -a;
      }
    }
  }
  return { group, top, dispose() { for (const x of made) x.dispose(); } };
}
