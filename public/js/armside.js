// Which way an arm is turned around its own length. Vortex arms slant on the outside, so it shows.
// Directions are as on the screen: x right, y up, z toward the viewers.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const flat = (v, d) => { const k = dot(v, d); return v.map((x, i) => x - d[i] * k); };
const unit = (v) => { const l = Math.hypot(...v); return l > 1e-6 ? v.map((x) => x / l) : null; };

// Like real shoulders: the outside stays outside when an arm goes forward and up, and faces up when it's held
// out to the side. Gives the sideways direction of the arm, and how clear it is (0 to 1).
function wanted(d) {
  const v = flat([1, 0.7 * d[0], 0], d);
  const k = Math.min(1, Math.max(0, (Math.hypot(...v) - 0.08) / 0.25));
  return { v: unit(v), clear: k * k * (3 - 2 * k) };
}

// One per arm. Call it with the arm's direction (length 1) and the time in ms; it gives where the arm's front faces.
// Somewhere between "out to the side" and "up" the arm has to turn over. It does that in one smooth move.
export function createArmSide() {
  let side = null, lastT = 0, way = 1;
  return (d, t) => {
    const goal = wanted(d);
    const dt = Math.min(0.1, Math.max(0, (t - lastT) / 1000));
    const now = side && t - lastT < 1000 ? unit(flat(side, d)) : null;
    lastT = t;
    if (!now || !goal.v) side = now || goal.v || unit(flat([0, 1, 0], d)) || [1, 0, 0];
    else {
      let a = Math.atan2(dot(cross(now, goal.v), d), dot(now, goal.v));
      if (Math.abs(a) > 2.6) a = Math.sign(a) === way ? a : a + way * 2 * Math.PI; // keep turning the same way
      else way = Math.sign(a) || 1;
      a *= (1 - Math.exp(-dt / 0.1)) * goal.clear;
      const c = Math.cos(a), s = Math.sin(a), up = cross(d, now);
      side = now.map((x, i) => x * c + up[i] * s);
    }
    return cross(d, side);
  };
}
