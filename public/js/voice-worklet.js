// Runs on the audio thread: reports the microphone's loudness (RMS) about 40 times a second.
class VoiceLevel extends AudioWorkletProcessor {
  constructor() { super(); this.sum = 0; this.n = 0; }
  process([input]) {
    const samples = input[0];
    if (samples) {
      for (const s of samples) this.sum += s * s;
      this.n += samples.length;
      if (this.n >= sampleRate / 40) {
        this.port.postMessage(Math.sqrt(this.sum / this.n));
        this.sum = 0;
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('voice-level', VoiceLevel);
