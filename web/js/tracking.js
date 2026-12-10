// Camera, microphone and MediaPipe tracking. Everything runs in this page;
// no video or audio is sent anywhere.

import { FilesetResolver, FaceLandmarker, PoseLandmarker } from '/vendor/mediapipe/vision_bundle.mjs';

export class Tracker {
  constructor(video) {
    this.video = video;
    this.face = null;
    this.pose = null;
    this.lastVideoTime = -1;
    this.ready = false;
  }

  async startCamera() {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
    return stream;
  }

  async loadModels(onStatus = () => {}) {
    onStatus('Loading tracking models...');
    const fileset = await FilesetResolver.forVisionTasks('/vendor/mediapipe/wasm');
    const make = async (delegate) => Promise.all([
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: '/vendor/models/face_landmarker.task', delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: false,
      }),
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: '/vendor/models/pose_landmarker_lite.task', delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
      }),
    ]);
    try {
      [this.face, this.pose] = await make('GPU');
      this.delegate = 'GPU';
    } catch (err) {
      console.warn('GPU tracking unavailable, using CPU', err);
      [this.face, this.pose] = await make('CPU');
      this.delegate = 'CPU';
    }
    this.ready = true;
    onStatus(`Tracking ready (${this.delegate})`);
  }

  /** Runs both models on the newest video frame. Returns null if there is no new frame. */
  detect(nowMs) {
    const v = this.video;
    if (!this.ready || v.readyState < 2 || v.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = v.currentTime;
    return {
      face: this.face.detectForVideo(v, nowMs),
      pose: this.pose.detectForVideo(v, nowMs),
      width: v.videoWidth,
      height: v.videoHeight,
    };
  }
}

/** Microphone loudness, 0..1. */
export class MicLevel {
  constructor() { this.level = 0; this.analyser = null; }

  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      video: false,
    });
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.ctx = ctx;
    return stream;
  }

  read(gain = 1, threshold = 0.08) {
    if (!this.analyser) return 0;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const s of this.buf) sum += s * s;
    const rms = Math.sqrt(sum / this.buf.length);
    const v = Math.min(1, Math.max(0, (rms * 6 * gain - threshold) / (1 - threshold)));
    // Fast attack, slower release so speech does not flicker.
    this.level = v > this.level ? v : this.level * 0.85 + v * 0.15;
    return this.level;
  }
}

/** A timer that keeps running when the window is in the background. */
export function backgroundSafeTicker(fps, onTick) {
  const src = `let id; onmessage = (e) => { clearInterval(id); id = setInterval(() => postMessage(0), e.data); };`;
  const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  worker.onmessage = onTick;
  worker.postMessage(1000 / fps);
  return {
    setFps(f) { worker.postMessage(1000 / f); },
    stop() { worker.terminate(); },
  };
}
