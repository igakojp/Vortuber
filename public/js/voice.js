// Listens to the microphone and says when you are speaking. The sound is only measured: never recorded or sent anywhere.
const HOLD = 220; // ms to keep "talking" through the short gaps between words
const REPEAT = 700; // ms between repeated "still talking" messages

// Loudness as 0..1: -65 dB (silence) to -10 dB (loud speech).
const toLevel = (rms) => Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-7) + 65) / 55));

export async function startVoice({ deviceId, threshold, onLevel, onTalk, onEnd }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: false,
    audio: { deviceId: deviceId ? { exact: deviceId } : undefined, noiseSuppression: true, echoCancellation: false, autoGainControl: false },
  });
  const ctx = new AudioContext();
  let node;
  try {
    // An audio worklet keeps running at full speed when the page is in the background (page timers don't).
    await ctx.audioWorklet.addModule(new URL('./voice-worklet.js', import.meta.url));
    const rumble = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 120 }); // ignore hum and desk bumps
    node = new AudioWorkletNode(ctx, 'voice-level', { numberOfOutputs: 0 });
    ctx.createMediaStreamSource(stream).connect(rumble).connect(node);
    await ctx.resume();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    ctx.close();
    throw e;
  }

  let talking = false;
  let loudAt = 0;
  let sentAt = 0;
  let heardAt = performance.now();
  node.port.onmessage = ({ data }) => {
    const level = toLevel(data);
    const now = performance.now();
    heardAt = now;
    onLevel(level);
    // A little lower to stay on than to turn on, so the face doesn't flicker at the line.
    if (level >= (talking ? threshold - 0.06 : threshold)) loudAt = now;
    const on = loudAt > 0 && now - loudAt < HOLD;
    if (on !== talking || (on && now - sentAt > REPEAT)) {
      talking = on;
      sentAt = now;
      onTalk(on);
    }
  };
  stream.getAudioTracks()[0].addEventListener('ended', onEnd);

  return {
    // The level keeps coming, also when it's quiet, as long as the microphone works.
    alive: () => stream.getAudioTracks()[0].readyState === 'live' && performance.now() - heardAt < 5000,
    setThreshold(t) { threshold = t; },
    stop() {
      node.port.onmessage = null;
      stream.getTracks().forEach((t) => t.stop());
      ctx.close();
    },
  };
}
