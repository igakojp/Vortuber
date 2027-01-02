// The glitch: the avatar bugs out, like when the camera tracks the avatar on your own screen. It gets dragged to one
// side and slumps over the desk, is fine again for a few seconds, and then it starts over.
// When it started decides everything, so the app, OBS and recordings show the same glitch, and every start is a new one.

// Random numbers from 0 to 1 that are always the same for the same seed.
function random(seed) {
  let a = (seed ^ Math.floor(seed / 4294967296)) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// seed: when it started, in ms. Gives a function that says the pose at a time since then, or null while it is fine.
// wild: 1 is normal. armLen: of the avatar. half: how far the picture goes to each side.
// holdsOn: both hands hang on to the keyboard and the mouse, wherever the body goes.
export function createGlitch(seed) {
  const next = random(seed);
  const between = (a, b) => a + (b - a) * next();
  const either = (most) => between(-most, most);
  const direction = () => { const v = [either(1), either(1), either(1)], l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

  function makePose(side) {
    const kind = next();
    const pose = { side, out: false, x: 0, y: 0, roll: 0, pitch: 0, yaw: 0 };
    if (kind < 0.6) Object.assign(pose, { x: between(2.3, 3.7), y: between(-0.3, 0.1), roll: between(0.6, 1.35), pitch: between(0, 0.45), yaw: either(0.6) }); // over the desk
    else if (kind < 0.8) Object.assign(pose, { x: between(1.6, 4.4), y: either(0.15), roll: either(0.3), pitch: either(0.2), yaw: either(0.9) }); // dragged aside
    else if (kind < 0.9) Object.assign(pose, { out: true, x: between(-0.4, 0.5), y: either(0.3), roll: either(0.5), pitch: either(0.3), yaw: either(1) }); // almost gone
    else Object.assign(pose, { x: between(0, 2), y: between(0.3, 0.9), roll: either(0.7), pitch: either(0.4), yaw: between(1.5, 3) * (next() < 0.5 ? -1 : 1) }); // up and turned around
    pose.head = { yaw: either(1), pitch: between(-0.3, 0.6), roll: either(0.7) };
    pose.arms = [0, 1].map(() => ({ to: direction(), reach: between(0.7, 1.7), d: direction(), s: direction() }));
    pose.legs = [0, 1].map(() => [either(0.35), -1, either(0.35)]);
    pose.wobble = Array.from({ length: 5 }, () => [between(0.003, 0.009), between(0, 6)]);
    return pose;
  }

  let from = 0, fineAt = 0, until = 0, poses = []; // it is broken from `from` to fineAt, then fine until `until`
  function makeTurn() {
    from = until;
    fineAt = from + (next() < 0.25 ? between(3000, 5400) : between(1000, 2800));
    until = fineAt + (next() < 0.2 ? between(300, 700) : between(1400, 3400));
    const side = next() < 0.65 ? 1 : -1; // it mostly stays on one side
    poses = [];
    for (let at = from; at < fineAt; at += between(260, 950)) poses.push({ at, pose: makePose(next() < 0.85 ? side : -side) });
  }

  return (ms, { wild = 1, armLen = 2, half = 7, holdsOn = false } = {}) => {
    while (ms >= until) makeTurn();
    if (ms >= fineAt) return null;
    const { pose } = poses.findLast((p) => p.at <= ms) || poses[0];
    const wobble = (i, most) => Math.sin(ms * pose.wobble[i][0] + pose.wobble[i][1]) * most * wild;
    const x = pose.out ? Math.min(half, 7) + pose.x : Math.min(pose.x * wild, half * 0.9);
    return {
      body: {
        x: (x * pose.side + wobble(0, 0.15)) / armLen, y: (pose.y * wild + wobble(1, 0.06)) / armLen,
        roll: Math.min(1.5, pose.roll * wild) * pose.side + wobble(2, 0.08), pitch: pose.pitch * wild, yaw: pose.yaw * wild,
      },
      head: { yaw: pose.head.yaw * wild + wobble(3, 0.2), pitch: pose.head.pitch * wild + wobble(4, 0.12), roll: pose.head.roll * wild },
      arms: pose.arms.map(({ to, reach, d, s }) => ({ on: !holdsOn, seen: !holdsOn, rel: [to[0] * reach, to[1] * reach, Math.abs(to[2]) * reach * 0.6], d, s })),
      legs: pose.legs.map((d) => ({ on: true, up: 0, d })),
      crossed: false,
    };
  };
}