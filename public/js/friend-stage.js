// Shows friends' avatars, each on a canvas of its own behind yours. Used by the app and by the page in OBS.
import { createStage } from './avatar.js';

// how: for createStage. onProblem gets a text, or '' when it is fine.
function createFriendStage(canvas, how, onProblem = () => {}) {
  let stage = null; // made when a friend is there for the first time
  let shown = false, sharp = 0, view = {};
  let user = null, config = '', smoothing = 0.24, wild = 1, glitch = null, glitchKey = '', lastPose = 0, talkTimer = 0, again = 0;

  async function load(id) {
    clearTimeout(again);
    user = id;
    if (id == null) return;
    try { await stage.loadUser(id); if (user === id) onProblem(''); } catch (e) {
      if (user !== id) return;
      onProblem(`Couldn't load your friend's avatar: ${e.message}`);
      again = setTimeout(() => { if (user === id && shown) load(id); }, 10000);
    }
  }
  const showGlitch = () => stage.setGlitch(glitch ? glitch.at : null, wild, glitch?.seed);

  return {
    show(on) {
      if (on === shown) return;
      shown = on;
      canvas.style.visibility = on ? 'visible' : 'hidden';
      if (on && !stage) { stage = createStage(canvas, how); stage.setSharp(sharp); stage.setView({ ...view, smoothing }); }
      if (!stage) return;
      stage.setRunning(on);
      if (on) return;
      stage.setPose(null);
      stage.setTalking(false);
      stage.setKeyboard({ on: false });
      config = '';
      stage.setExpression(null);
      stage.setGlitch(null);
      glitch = null;
      lastPose = 0;
      glitchKey = '';
    },
    setView(v) { view = v; if (stage) stage.setView({ ...v, smoothing }); },
    setSharp(lines) { sharp = lines; if (stage) stage.setSharp(lines); },
    handle(m) {
      if (!shown) return;
      if (m.type === 'pose') {
        if (m.n && m.n < lastPose && lastPose - m.n < 1000) return; // an older one came in late
        lastPose = m.n;
        stage.setPose(m.pose);
      } else if (m.type === 'talk') {
        stage.setTalking(m.on);
        clearTimeout(talkTimer);
        if (m.on) talkTimer = setTimeout(() => stage.setTalking(false), 2500);
      } else if (m.type === 'expression') stage.setExpression(m.id);
      else if (m.type === 'glitch') {
        const key = m.seed == null ? '' : `${m.seed}`;
        if (key === glitchKey) return;
        glitchKey = key;
        glitch = key ? { seed: m.seed, at: m.at } : null;
        showGlitch();
      } else if (m.type === 'key') stage.pressKey(m.code, m.down);
      else if (m.type === 'mouse' || m.type === 'click' || m.type === 'wheel') stage.useMouse(m);
      else if (m.type === 'config') {
        const text = JSON.stringify(m);
        if (text === config) return;
        config = text;
        smoothing = m.smoothing;
        wild = m.glitchWild;
        stage.setView({ ...view, smoothing });
        stage.setTalkFace(m.talkFace);
        stage.setExpressions(m.expressions);
        stage.setKeyboard(m.keyboard);
        showGlitch();
        if (m.userId !== user) load(m.userId);
      }
    },
  };
}

// Everyone's stages. before: the canvas of your own avatar. People come and go, so canvases are used again.
export function createFriendStages(before, how, onProblem = () => {}) {
  const used = new Map(); // id of the person -> stage
  const free = [];
  let sharp = 0;
  function make() {
    const canvas = document.createElement('canvas');
    canvas.className = 'friend';
    before.before(canvas);
    const s = { who: null };
    s.stage = createFriendStage(canvas, how, (text) => onProblem(s.who, text));
    return s;
  }
  return {
    // views: [id, view] of everyone to show. The others go away.
    show(views) {
      const ids = new Set(views.map(([id]) => id));
      for (const [id, s] of used) if (!ids.has(id)) { s.stage.show(false); s.who = null; used.delete(id); free.push(s); }
      for (const [id, view] of views) {
        let s = used.get(id);
        if (!s) { s = free.pop() || make(); s.who = id; used.set(id, s); s.stage.setSharp(sharp); }
        s.stage.setView(view);
        s.stage.show(true);
      }
    },
    handle(id, m) { used.get(id)?.stage.handle(m); },
    setSharp(lines) { sharp = lines; for (const s of used.values()) s.stage.setSharp(lines); },
  };
}

// Where everyone goes, next to each other. side: where the friends are, 'right', 'left' or 'around' you. gap: how far apart.
// With more people everyone gets smaller, so that all fit. -> { mine, friends: a view for each }
const SIZES = [1, 1, 1, 0.85, 0.72, 0.6, 0.52];
export function placesOf(view, { side, gap, size, lift }, friends) {
  const all = friends + 1;
  const me = side === 'right' ? 0 : side === 'left' ? friends : Math.floor(friends / 2);
  const step = gap * Math.min(1, 2 / all);
  const at = (i) => (i - friends / 2) * step;
  const zoom = view.zoom * (SIZES[all] || 0.5);
  return {
    mine: { ...view, zoom, shift: at(me) },
    friends: Array.from({ length: friends }, (_, i) => ({ ...view, zoom: zoom * size, lift: view.lift + lift, shift: at(i < me ? i : i + 1) })),
  };
}