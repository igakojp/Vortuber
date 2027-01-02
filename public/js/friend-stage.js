// Shows the friend's avatar on a canvas of its own, behind yours. Used by the app and by the page in OBS.
import { createStage } from './avatar.js';

// how: for createStage. onProblem gets a text, or '' when it is fine.
export function createFriendStage(canvas, how, onProblem = () => {}) {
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

// Where both avatars go. side: 1 puts the friend on the right. gap: how far apart, 1 is from edge to edge.
export function placesOf(view, { side, gap, size, lift }, together) {
  return {
    mine: { ...view, shift: together ? (-side * gap) / 2 : 0 },
    friend: { ...view, zoom: view.zoom * size, lift: view.lift + lift, shift: together ? (side * gap) / 2 : 0 },
  };
}