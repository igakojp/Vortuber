// The heavy part of a recording, away from the page so the avatar keeps moving smoothly. Each picture is split into its
// colors and its transparency, which are compressed as two VP9 videos: that is how WebM stores transparency.
// The local server saves the file.
import { createWebm } from './webm.js';

const FPS = 30;
const KEY_EVERY = 60; // pictures between the ones you can jump to

// Writes a picture as YUV, four bytes per pixel: brightness, both colors at half size, and then the transparency.
const SPLIT = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D picture;
uniform ivec2 size;
out vec4 result;
vec4 dot_(ivec2 p) { return texelFetch(picture, clamp(p, ivec2(0), size - 1), 0); }
// The color without the transparency. Just outside the avatar it carries on, so the edges don't get dark.
vec3 color(vec4 c, ivec2 p, int far) {
  if (c.a < 0.004) c = dot_(p + ivec2(far, 0)) + dot_(p - ivec2(far, 0)) + dot_(p + ivec2(0, far)) + dot_(p - ivec2(0, far));
  return c.a < 0.004 ? vec3(0) : min(c.rgb / c.a, 1.0);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float chroma(ivec2 p, bool red) {
  vec3 c = color(dot_(p) + dot_(p + ivec2(1, 0)) + dot_(p + ivec2(0, 1)) + dot_(p + ivec2(1, 1)), p, 2);
  return (128.0 + 224.0 * (red ? (c.r - luma(c)) / 1.5748 : (c.b - luma(c)) / 1.8556)) / 255.0;
}
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy);
  vec4 four;
  for (int i = 0; i < 4; i++) {
    ivec2 p = ivec2(o.x * 4 + i, o.y);
    if (p.y < size.y) { four[i] = (16.0 + 219.0 * luma(color(dot_(p), p, 1))) / 255.0; continue; }
    p.y -= size.y;
    if (p.y < size.y / 2) {
      bool red = p.y >= size.y / 4;
      int n = (p.y - (red ? size.y / 4 : 0)) * size.x + p.x, half_ = size.x / 2;
      four[i] = chroma(ivec2(n % half_, n / half_) * 2, red);
      continue;
    }
    four[i] = texelFetch(picture, ivec2(p.x, p.y - size.y / 2), 0).a;
  }
  result = four;
}`;

// Takes the picture that was just drawn apart on the graphics card, and hands it over a moment later.
function createSplitter(width, height, onPicture) {
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('the graphics card is busy');
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID % 2 * 4 - 1, gl_VertexID / 2 * 4 - 1, 0, 1); }'], [gl.FRAGMENT_SHADER, SPLIT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "the graphics card can't do this");
  gl.useProgram(program);
  gl.uniform2i(gl.getUniformLocation(program, 'size'), width, height);
  const w = width / 4, h = height * 2.5, bytes = w * h * 4;
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.viewport(0, 0, w, h);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);

  const free = Array.from({ length: 4 }, () => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    return buffer;
  });
  const busy = [];
  const data = new Uint8Array(bytes);

  function collect(wait) {
    while (busy.length) {
      const job = busy[0];
      const state = gl.clientWaitSync(job.done, gl.SYNC_FLUSH_COMMANDS_BIT, 0);
      if (state === gl.TIMEOUT_EXPIRED && !wait) return;
      busy.shift();
      gl.deleteSync(job.done);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
      free.push(job.buffer);
      onPicture(data, job.at);
    }
  }
  return {
    collect,
    lost: () => gl.isContextLost(),
    take(source, at) {
      collect(false);
      if (!free.length) return false;
      const buffer = free.pop();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      busy.push({ buffer, at, done: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) });
      gl.flush();
      return true;
    },
    close() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

async function ask(path, body) {
  const r = await fetch(`/record/${path}`, { method: 'POST', body });
  const text = await r.text();
  if (!r.ok) throw new Error(r.status === 405 || r.status === 404 ? 'restart VorTuber first' : text);
  return text;
}

let job = null;

function start({ size: [width, height], sound, rate }) {
  let failed = false, taken = 0, waiting = 0;
  const fail = (why) => { if (!failed) { failed = true; postMessage({ type: 'failed', why }); } };

  // ---- Saving: everything goes to the server in order ----
  const opened = ask('start');
  let saving = opened.then(() => {});
  const write = (at, bytes) => {
    waiting += bytes.length;
    saving = saving.then(() => ask(`write?at=${at}`, bytes)).then(() => { waiting -= bytes.length; });
    saving.catch((e) => fail(`Couldn't save the recording: ${e.message}`));
  };
  const file = createWebm({ width, height, fps: FPS, sound, rate, write });

  // ---- Pictures ----
  const parts = new Map(); // time -> the finished halves of a picture
  const half = (i) => (chunk) => {
    const bytes = new Uint8Array(chunk.byteLength);
    chunk.copyTo(bytes);
    const both = parts.get(chunk.timestamp) || [];
    both[i] = bytes;
    if (!both[0] || !both[1]) { parts.set(chunk.timestamp, both); return; }
    parts.delete(chunk.timestamp);
    postMessage({ type: 'done', full: waiting > 400e6 });
    file.picture(both[0], both[1], chunk.timestamp / 1000, chunk.type === 'key');
  };
  const quality = [24, 20]; // 0 is the best, 63 the worst
  const encoders = [0, 1].map((i) => {
    const e = new VideoEncoder({ output: half(i), error: (err) => fail(`The recording stopped: ${err.message}`) });
    e.configure({ codec: 'vp09.00.51.08', width, height, framerate: FPS, bitrateMode: 'quantizer', latencyMode: 'realtime', hardwareAcceleration: 'prefer-software' });
    return e;
  });
  const all = width * height;
  const clear = new Uint8Array(all * 1.5).fill(128); // the transparency is a picture without color
  const colors = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };
  const splitter = createSplitter(width, height, (data, at) => {
    if (failed) return;
    const key = taken % KEY_EVERY === 0;
    taken++;
    clear.set(data.subarray(all * 1.5), 0);
    [data.subarray(0, all * 1.5), clear].forEach((bytes, i) => {
      if (encoders[i].state !== 'configured') return;
      const frame = new VideoFrame(bytes, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: at, colorSpace: colors });
      encoders[i].encode(frame, { keyFrame: key, vp9: { quantizer: quality[i] } });
      frame.close();
    });
  });
  const look = setInterval(() => splitter.collect(false), 4);

  return {
    picture(picture, at) {
      if (splitter.lost()) fail('The recording stopped: the graphics card was reset.');
      if (!failed) {
        if (!splitter.take(picture, at)) { splitter.collect(true); splitter.take(picture, at); }
      }
      picture.close();
    },
    sound: file.sound,
    async stop(at) {
      clearInterval(look);
      splitter.collect(true);
      await Promise.all(encoders.map((e) => (e.state === 'configured' ? e.flush().catch(() => {}) : null)));
      encoders.forEach((e) => { if (e.state !== 'closed') e.close(); });
      splitter.close();
      if (taken) file.end(at);
      await saving.catch(() => {});
      const name = await opened.catch(() => null);
      await ask('end').catch(() => {});
      postMessage({ type: 'saved', name: name && taken ? name : null });
    },
  };
}

onmessage = ({ data: m }) => {
  if (m.type === 'start') {
    try { job = start(m); } catch (e) { job = null; postMessage({ type: 'failed', why: `Couldn't start recording: ${e.message}` }); }
  } else if (m.type === 'picture') { if (job) job.picture(m.picture, m.at); else m.picture.close(); }
  else if (m.type === 'sound') job?.sound(m.bytes, m.at);
  else if (m.type === 'stop') {
    if (job) job.stop(m.at); else ask('end').catch(() => {}).then(() => postMessage({ type: 'saved', name: null }));
    job = null;
  }
};
