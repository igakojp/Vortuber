// Runs one tracking model (body, hands or face) on its own thread, so the three don't wait for each other.
let task = null;
let lastT = 0;

const point = (p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility });

async function start({ kind, model, delegate, options }) {
  const vision = await import('/mp/lib/vision_bundle.mjs');
  const files = await vision.FilesetResolver.forVisionTasks('/mp/lib/wasm');
  const Task = { pose: vision.PoseLandmarker, hand: vision.HandLandmarker, face: vision.FaceLandmarker }[kind];
  task = await Task.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', ...options });
}

function track(picture, now) {
  lastT = Math.max(lastT + 1, now);
  const r = task.detectForVideo(picture, lastT);
  if (r.faceLandmarks) {
    const m = r.facialTransformationMatrixes && r.facialTransformationMatrixes[0];
    return { face: r.faceLandmarks[0] ? { img: r.faceLandmarks[0].map(point), matrix: m ? Array.from(m.data) : null } : null };
  }
  return { img: r.landmarks.map((l) => l.map(point)), world: r.worldLandmarks.map((l) => l.map(point)) };
}

onmessage = async ({ data }) => {
  try {
    if (data.start) {
      await start(data.start);
      postMessage({ ready: true });
      return;
    }
    const began = performance.now();
    const result = track(data.picture, data.now);
    postMessage({ id: data.id, result, ms: performance.now() - began });
  } catch (e) {
    postMessage({ id: data.id, error: String((e && e.message) || e) });
  } finally {
    if (data.picture) data.picture.close();
  }
};
