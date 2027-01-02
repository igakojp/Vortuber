// Shows friends' avatars, each on a canvas of its own behind yours. Used by the app and by the page in OBS.
import { createStage } from './avatar.js';

// how: for createStage. onProblem gets a text, or '' when it is fine.
function createFriendStage(canvas, how, onProblem = () => {}) {
  let stage = null; // made when a friend is there for the first time
  let shown = false, awake = true, sharp = 0, view = {};
  let clockBy = 0, fps = 0; let home = null; // the framing and zoom of your friend, see avatar.js
  let user = null, worn = '', config = '', smoothing = 0.24, wild = 1, glitch = null, glitchKey = '', lastPose = 0, talkTimer = 0, again = 0;

  // Your friend's PC says what the avatar wears, so it's the same here. An older VorTuber only says whose it is.
  async function load(id, outfit) {
    clearTimeout(again);
    const look = outfit ? JSON.stringify(outfit) : '';
    user = id;
    worn = look;
    if (id == null) return;
    const still = () => user === id && worn === look;
    try { await (outfit ? stage.loadOutfit(outfit) : stage.loadUser(id)); if (still()) onProblem(''); } catch (e) {
      if (!still()) return;
      onProblem(`Couldn't load your friend's avatar: ${e.message}`);
      again = setTimeout(() => { if (still() && shown) load(id, outfit); }, 10000);
    }
  }
  const showGlitch = () => stage.setGlitch(glitch ? glitch.at : null, wild, glitch?.seed);

  return {
    show(on) {
      if (on === shown) return;
      shown = on;
      canvas.style.visibility = on ? 'visible' : 'hidden';
      if (on && !stage) { stage = createStage(canvas, how); stage.setSharp(sharp); stage.setView({ ...view, smoothing, home }); stage.setClock(clockBy); if (fps) stage.setMaxFps(fps); }
      if (!stage) return;
      stage.setRunning(on && awake);
      if (on) return;
      stage.setPose(null);
      stage.setTalking(false);
      stage.setKeyboard({ on: false });
      config = '';
      stage.setExpression(null);
      stage.setSeat({ on: false });
      stage.setGlitch(null);
      glitch = null;
      lastPose = 0;
      glitchKey = '';
    },
    setView(v) { view = v; if (stage) stage.setView({ ...v, smoothing, home }); },
    setMaxFps(n) { fps = n; if (stage) stage.setMaxFps(n); },
    setAwake(on) { awake = on; if (stage) stage.setRunning(shown && on); },
    setSharp(lines) { sharp = lines; if (stage) stage.setSharp(lines); },
    handle(m) {
      if (!shown) return;
      if (m.type === 'pose') {
        if (m.n && m.n < lastPose && lastPose - m.n < 1000) return; // an older one came in late
        lastPose = m.n;
        stage.setPose(m.pose);
      } else if (m.type === 'clock') stage.setClock(clockBy = m.by);
      else if (m.type === 'talk') {
        stage.setTalking(m.on);
        clearTimeout(talkTimer);
        if (m.on) talkTimer = setTimeout(() => stage.setTalking(false), 2500);
      } else if (m.type === 'sit') stage.setSeat({ on: m.on === true });
      else if (m.type === 'expression') stage.setExpression(m.id);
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
        home = m.home;
        stage.setView({ ...view, smoothing, home });
        stage.setTalkFace(m.talkFace);
        stage.setExpressions(m.expressions);
        stage.setKeyboard(m.keyboard);
        stage.setSeat(m.chair);
        showGlitch();
        if (m.userId !== user || (m.outfit ? JSON.stringify(m.outfit) : '') !== worn) load(m.userId, m.outfit);
      }
    },
  };
}

// Everyone's stages. before: the canvas of your own avatar. People come and go, so canvases are used again.
export function createFriendStages(before, how, onProblem = () => {}) {
  const used = new Map(); // id of the person -> stage
  const free = [];
  let sharp = 0, awake = true;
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
        if (!s) { s = free.pop() || make(); s.who = id; used.set(id, s); s.stage.setSharp(sharp); s.stage.setAwake(awake); }
        s.stage.setView(view);
        s.stage.show(true);
        s.stage.setMaxFps(how.maxFps ? (views.length < 3 ? 60 : how.maxFps) : views.length > 5 ? 30 : 0);
      }
    },
    handle(id, m) { used.get(id)?.stage.handle(m); },
    setSharp(lines) { sharp = lines; for (const s of used.values()) s.stage.setSharp(lines); },
    setAwake(on) { awake = on; for (const s of used.values()) s.stage.setAwake(on); }, // false: nobody can see them, so don't draw
  };
}

// Where everyone goes, next to each other. side: where the friends are, 'right', 'left' or 'around' you. gap: how far apart.
// 'same' puts everyone in the same place on every PC. me: which place is yours then.
// With more people everyone gets smaller, so that all fit. Zooming makes the room between them bigger too, like going closer.
// -> { mine, friends: a view for each }
const SIZES = [1, 1, 1, 0.85, 0.72, 0.6, 0.52];
export function placesOf(view, { side, gap, size, lift, me: place = 0 }, friends) {
  const all = friends + 1;
  if (side === 'same') { gap = size = 1; lift = 0; }
  const me = side === 'same' ? Math.min(place, friends) : side === 'right' ? 0 : side === 'left' ? friends : Math.floor(friends / 2);
  const step = gap * Math.min(1, 2 / all);
  const at = (i) => (i - friends / 2) * step * view.zoom;
  const zoom = view.zoom * (SIZES[all] || 3.12 / all);
  return {
    mine: { ...view, zoom, shift: at(me), group: friends > 0 },
    friends: Array.from({ length: friends }, (_, i) => ({ ...view, zoom: zoom * size, lift: view.lift / size + lift, across: (view.across || 0) / size, shift: at(i < me ? i : i + 1), group: true })),
  };
}