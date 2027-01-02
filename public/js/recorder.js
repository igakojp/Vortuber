// Records the avatar as a WebM video with a transparent background, with or without your voice.
// The avatar is drawn at the full size while recording. recorder-worker.js compresses and saves the pictures.
const FPS = 30;
const MOST_WAITING = 12; // pictures the other side may be behind before some are left out
const AT_FIRST = 36; // the same for the first seconds, because compressing takes a moment to get going
const RATE = 48000;

const worker = new Worker(new URL('./recorder-worker.js', import.meta.url), { type: 'module' }); // already there when you click

// The microphone as Opus sound. clock() gives the ms since the recording started.
async function recordVoice({ deviceId, clock, onSound, onEnd }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: false,
    audio: { deviceId: deviceId ? { exact: deviceId } : undefined, noiseSuppression: true, echoCancellation: false, autoGainControl: false },
  });
  const ctx = new AudioContext({ sampleRate: RATE });
  const out = new MediaStreamAudioDestinationNode(ctx, { channelCount: 1, channelCountMode: 'explicit' });
  ctx.createMediaStreamSource(stream).connect(out);
  await ctx.resume();
  stream.getAudioTracks()[0].addEventListener('ended', onEnd);
  const encoder = new AudioEncoder({ output: (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); onSound(b, chunk.timestamp / 1000); }, error: onEnd });
  encoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 160000 });
  const reader = new MediaStreamTrackProcessor({ track: out.stream.getAudioTracks()[0] }).readable.getReader();
  let next = null; // where the next sound goes, in ms
  let until = Infinity;
  const reading = (async () => {
    while ((next ?? 0) < until) {
      const { value: sound, done } = await reader.read();
      if (done) break;
      const long = (sound.numberOfFrames / sound.sampleRate) * 1000, heard = clock() - long;
      if (next === null || Math.abs(heard - next) > 200) next = Math.max(next ?? 0, heard, 0); // the start, or after a gap
      const samples = new Float32Array(sound.numberOfFrames);
      sound.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
      const placed = new AudioData({ format: 'f32-planar', sampleRate: sound.sampleRate, numberOfFrames: sound.numberOfFrames, numberOfChannels: 1, timestamp: Math.round(next * 1000), data: samples });
      if (encoder.state === 'configured') encoder.encode(placed);
      placed.close();
      sound.close();
      next += long;
    }
  })().catch(() => {});
  return async (at) => { // the last sounds are still on their way
    until = at;
    await Promise.race([reading, new Promise((r) => setTimeout(r, 800))]);
    reader.cancel().catch(() => {});
    if (encoder.state === 'configured') { await encoder.flush().catch(() => {}); encoder.close(); }
    stream.getTracks().forEach((t) => t.stop());
    ctx.close();
  };
}

// size: [width, height], voice: { deviceId } or null. onProblem(text, stopped) tells what went wrong.
export function startRecording({ stage, canvas, size, voice, onProblem }) {
  const startedAt = performance.now();
  const clock = () => performance.now() - startedAt;
  let taken = 0, left = 0, behind = 0, full = false, over = false, failed = false, nextAt = 0;
  let saved;
  const finished = new Promise((ok) => { saved = ok; });
  worker.onmessage = ({ data: m }) => {
    if (m.type === 'done') { behind--; full = m.full; }
    else if (m.type === 'saved') saved(m.name);
    else if (m.type === 'failed' && !failed) { failed = true; onProblem(m.why, true); }
  };
  worker.onerror = () => { if (!failed) { failed = true; saved(null); onProblem("Couldn't record. Restart VorTuber and try again.", true); } };
  worker.postMessage({ type: 'start', size, sound: !!voice, rate: RATE });

  let sending = Promise.resolve(); // keeps the pictures in order
  stage.capture(size, () => {
    const at = clock();
    if (over || failed || at < nextAt - 6) return;
    nextAt = Math.max(nextAt + 1000 / FPS, at - 1000 / FPS);
    if (behind >= (at < 4000 ? AT_FIRST : MOST_WAITING) || full) { left++; return; }
    taken++;
    behind++;
    const copy = createImageBitmap(canvas, { premultiplyAlpha: 'premultiply' });
    copy.catch(() => {});
    sending = sending.then(() => copy).then((picture) => worker.postMessage({ type: 'picture', picture, at: Math.round(at * 1000) }, [picture])).catch(() => { behind--; });
  });

  let endVoice = null;
  if (voice) {
    const lost = () => { if (!over) onProblem('The microphone was disconnected. The recording goes on without your voice.', false); };
    endVoice = recordVoice({ ...voice, clock, onSound: (bytes, at) => worker.postMessage({ type: 'sound', bytes, at }, [bytes.buffer]), onEnd: lost })
      .catch((e) => { onProblem(`Recording without your voice: ${e.name === 'NotAllowedError' ? `${/Mac/.test(navigator.platform) ? 'macOS' : /Linux/.test(navigator.platform) ? 'your system' : 'Windows'} blocks the microphone` : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? "the microphone isn't connected" : e.message}.`, false); return null; });
  }

  return {
    clock,
    // How much was left out because the PC was too slow, from 0 to 1.
    missed: () => left / Math.max(1, left + taken),
    // Gives the name of the video, or null when there is none.
    async stop() {
      over = true;
      const at = clock();
      stage.capture(null);
      const end = await endVoice;
      if (end) await end(at);
      await sending;
      worker.postMessage({ type: 'stop', at });
      return finished;
    },
  };
}
