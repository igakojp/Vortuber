// three.js scene, camera and renderer shared by the control preview and OBS output.

import {
  WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, SRGBColorSpace, Vector3, Vector2,
} from 'three';
import { BlockAvatar, GlbAvatar } from './avatar.js';
import { CAMERA_PRESETS } from './settings.js';

export class Stage {
  constructor(canvas, { transparent = false } = {}) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: transparent, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    if (transparent) this.renderer.setClearColor(0x000000, 0);
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(30, 1, 0.1, 100);
    this.scene.add(new HemisphereLight(0xffffff, 0x8a8f9c, 2.2));
    const sun = new DirectionalLight(0xffffff, 1.4);
    sun.position.set(3, 8, 6);
    this.scene.add(sun);
    this.avatar = null;
    this.avatarKey = null;
    this.preset = null;
    this.canvas = canvas;
  }

  setPreset(name) {
    if (this.preset === name) return;
    const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.half;
    this.preset = name;
    this.camera.fov = p.fov;
    this.camera.position.set(...p.pos);
    this.camera.lookAt(new Vector3(...p.target));
    this.camera.updateProjectionMatrix();
  }

  /** Loads the avatar chosen in settings (only when it changed). Returns a status string. */
  async setAvatar(settings, rigMap) {
    const key = settings.avatarModel;
    if (key === this.avatarKey) { this.avatar?.applyLook(settings); return null; }
    this.avatarKey = key;
    let next, status = null;
    if (key && key !== 'builtin') {
      try {
        next = await GlbAvatar.load(`/avatars/${encodeURIComponent(key)}`, rigMap);
        status = `Loaded ${key}. Found: ${next.report.found.length} parts` +
          (next.report.missing.length ? `. Missing: ${next.report.missing.join(', ')}` : '');
      } catch (err) {
        console.error(err);
        status = `Could not use ${key}: ${err.message} Showing the built-in avatar.`;
      }
    }
    if (!next) next = new BlockAvatar();
    next.applyLook(settings);
    if (this.avatar) { this.scene.remove(this.avatar.root); this.avatar.dispose(); }
    this.avatar = next;
    this.scene.add(next.root);
    return status;
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const size = this.renderer.getSize(new Vector2());
    if (size.x !== w || size.y !== h) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  render(pose, settings, dt) {
    this.resize();
    this.setPreset(settings.cameraPreset);
    if (this.avatar) {
      this.avatar.root.visible = settings.panic !== 'hide';
      if (settings.panic !== 'freeze') this.avatar.update(pose, settings, dt);
    }
    this.renderer.render(this.scene, this.camera);
  }
}
