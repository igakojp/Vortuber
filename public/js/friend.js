// The Friend tab: another player's avatar next to yours. Sends how yours moves, and shows theirs here and in OBS.
import { createFriendLink } from './friend-link.js';
import { createFriendStage, placesOf } from './friend-stage.js';

const $ = (id) => document.getElementById(id);
// The friend sees that you type, but never what: every key is swapped for another one.
const ANY_KEY = ['3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '1e', '1f', '20', '21', '22', '23', '24', '25', '2d', '2e', '2f', '30', '31', '32'];
const round = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);

// S: the settings. tell: sends a message to the pages in OBS. getConfig: what to tell about your avatar. onPlace: yours has to move.
export function createFriends({ S, tell, getConfig, getView, onPlace }) {
  const theirs = createFriendStage($('friendStage'), { transparent: true, maxFps: 30 }, (text) => { $('friendProblem').textContent = text; });
  let on = false;
  // What the friend said last, for pages in OBS that open later.
  let config = null, expression = null, glitch = null, waiting = null, timer = 0;
  // What is on here now, for when a friend connects.
  let myTalk = false, myExpression = null, myGlitch = null, myPose = null;
  let count = 1, poseAt = 0, mouseAt = 0, move = [0, 0], sentConfig = '', configTimer = 0;
  const shownAs = new Map(); // the real key -> the one the friend sees

  const placeOf = () => ({ side: S.friendSide === 'left' ? -1 : 1, gap: S.friendGap, size: S.friendSize, lift: S.friendLift });
  function share() { tell({ type: 'friendstate', on, together: S.friendTogether, place: placeOf(), config, expression, glitch }); }
  function place() {
    theirs.setView(placesOf(getView(), placeOf(), true).friend);
    onPlace();
    share();
  }
  // Your own view: it makes room while the friend is next to you.
  const myView = (view) => (on ? placesOf(view, placeOf(), S.friendTogether).mine : { ...view, shift: 0 });

  // ---- From the friend ----
  function applyConfig() {
    timer = 0;
    if (!on || !waiting) return;
    config = waiting;
    waiting = null;
    $('friendName').textContent = config.name || (config.userId == null ? 'your friend' : `player #${config.userId}`);
    theirs.handle(config);
    share();
  }
  function hear(m) {
    // New settings at most twice a second, however fast they come in.
    if (m.type === 'config') { waiting = m; if (!timer) timer = setTimeout(applyConfig, config ? 500 : 0); return; }
    if (m.type === 'expression') expression = m.id;
    if (m.type === 'glitch') { glitch = m.seed == null ? null : { seed: m.seed, at: Date.now() - m.ms }; m = { type: 'glitch', seed: null, ...glitch }; }
    theirs.handle(m);
    tell({ type: 'friend', m });
  }

  // ---- To the friend ----
  function sendConfig() {
    clearTimeout(configTimer);
    configTimer = setTimeout(() => {
      const text = JSON.stringify(getConfig());
      if (!on || text === sentConfig) return;
      sentConfig = text;
      link.send({ type: 'config', ...JSON.parse(text) });
    }, 250);
  }
  const sendGlitch = () => link.send({ type: 'glitch', seed: myGlitch, ms: myGlitch == null ? 0 : Math.max(0, Date.now() - myGlitch) });
  function sendPose(pose, sure = false) { poseAt = performance.now(); link.send({ type: 'pose', n: count++, pose: round(pose) }, !sure); }
  // Everything the app says or hears about your avatar comes by here.
  function mine(m) {
    if (m.type === 'talk') myTalk = m.on;
    else if (m.type === 'expression' && 'id' in m) myExpression = m.id;
    else if (m.type === 'glitch' && 'at' in m) myGlitch = m.at;
    else if (m.type === 'pose') {
      const gone = !m.pose && myPose;
      myPose = m.pose;
      if (on && (gone || (m.pose && performance.now() - poseAt > 28))) sendPose(m.pose, gone); // losing you has to arrive
      return;
    }
    if (!on) return;
    if (m.type === 'config') sendConfig();
    else if (m.type === 'talk') link.send({ type: 'talk', on: m.on });
    else if (m.type === 'expression' && 'id' in m) link.send({ type: 'expression', id: m.id });
    else if (m.type === 'glitch' && 'at' in m) sendGlitch();
    else if (m.type === 'key') {
      if (m.down === shownAs.has(m.code)) return;
      if (m.down) shownAs.set(m.code, ANY_KEY[Math.floor(Math.random() * ANY_KEY.length)]);
      link.send({ type: 'key', code: shownAs.get(m.code), down: m.down });
      if (!m.down) shownAs.delete(m.code);
    } else if (m.type === 'click') link.send({ type: 'click', button: m.button, down: m.down });
    else if (m.type === 'wheel') link.send({ type: 'wheel', by: m.by });
    else if (m.type === 'mouse') {
      move = [move[0] + m.move[0], move[1] + m.move[1]];
      if (performance.now() - mouseAt < 28) return;
      mouseAt = performance.now();
      link.send({ type: 'mouse', all: round(m.all), one: round(m.one), move }, true);
      move = [0, 0];
    }
  }

  // ---- The tab ----
  const say = (text, bad = false) => { $('friendNote').textContent = text; $('friendNote').classList.toggle('bad', bad); };
  let goneTimer = 0;
  function setOn(now) {
    if (now === on) return;
    on = now;
    theirs.show(on);
    config = expression = glitch = waiting = null;
    sentConfig = '';
    shownAs.clear();
    $('friendProblem').textContent = '';
    $('friendName').textContent = 'your friend';
    if (on) {
      sendConfig();
      link.send({ type: 'expression', id: myExpression });
      link.send({ type: 'talk', on: myTalk });
      sendGlitch();
      sendPose(myPose, true);
    }
    place();
  }
  const link = createFriendLink({
    onMessage: hear,
    onState(state, more) {
      setOn(state === 'on');
      $('friendOff').hidden = state === 'on';
      $('friendOn').hidden = state !== 'on';
      $('friendInvite').disabled = state === 'making';
      $('friendInvite').textContent = state === 'off' || state === 'making' ? 'Invite a friend' : 'Make a new invite';
      $('friendMine').hidden = state !== 'invited' && state !== 'replied';
      $('friendCode').value = state === 'invited' || state === 'replied' ? more : '';
      $('friendCodeTitle').textContent = state === 'replied' ? 'Your reply' : 'Your invite';
      $('friendCopy').textContent = 'Copy';
      $('friendCancel').hidden = !['invited', 'replied', 'connecting'].includes(state);
      if (state === 'on') $('friendPaste').value = '';
      say({ making: 'Making a code…', invited: 'Send this to your friend. They paste it in their VorTuber and send a reply back, which you paste below.',
        replied: 'Send this back to your friend. You connect once they paste it. Keep VorTuber open.', connecting: 'Connecting…', failed: more, lost: 'Your friend is gone. To connect again, make a new invite.' }[state] || '', state === 'failed' || state === 'lost');
      clearTimeout(goneTimer);
      $('friendGone').hidden = state !== 'lost';
      if (state === 'lost') goneTimer = setTimeout(() => { $('friendGone').hidden = true; }, 15000);
    },
  });
  $('friendInvite').onclick = () => link.invite();
  $('friendCancel').onclick = $('friendStop').onclick = () => link.stop();
  $('friendCopy').onclick = async () => {
    try { await navigator.clipboard.writeText($('friendCode').value); } catch { $('friendCode').select(); document.execCommand('copy'); }
    $('friendCopy').textContent = 'Copied';
  };
  async function use() {
    const text = $('friendPaste').value.trim();
    if (!text) return say('Paste the code your friend sent you.', true);
    try { await link.paste(text); $('friendPaste').value = ''; } catch (e) { say(e.message, true); }
  }
  $('friendUse').onclick = use;
  $('friendPaste').addEventListener('keydown', (e) => { if (e.key === 'Enter') use(); });
  // A page in OBS that opens later gets everything within 2 seconds, and one that hears nothing any more hides the friend.
  setInterval(share, 2000);
  return { mine, place, myView, setSharp: (n) => theirs.setSharp(n), link };
}