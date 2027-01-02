// The Friends tab: groups of players whose avatars stand next to yours. Sends how yours moves, and shows theirs here and in OBS.
import { joinGroup, USUAL } from './friend-link.js';
import { newCode, newPass, findCode } from './friend-meet.js';
import { createFriendStages, placesOf } from './friend-stage.js';

const $ = (id) => document.getElementById(id);
const WARNING = 3; // goes up when the warning says something new, so everyone gets to see it
const round = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);
async function copy(button, text) {
  const was = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = "Couldn't copy"; }
  setTimeout(() => { button.textContent = was; }, 1500);
}

// S: the settings. save: keeps them. tell: sends a message to the pages in OBS. getConfig: what to tell about your avatar.
// onPlace: yours has to move. obsUrl: the page for OBS.
export function createFriends({ S, save, tell, getConfig, getView, onPlace, obsUrl }) {
  const people = new Map(); // id -> { config, expression, glitch, waiting, timer, problem, hidden }, in the order they came
  const stages = createFriendStages($('stage'), { transparent: true, maxFps: 30 }, (id, text) => { const p = people.get(id); if (p && p.problem !== text) { p.problem = text; render(); } });
  let group = null; // the one you're in
  let link = null, state = 'off';
  let lock = { locked: false, owner: false, limit: 0 }; // owner: you can change these
  let configTimer = 0, sentConfig = '';
  // What is on here now, for people who come later.
  let myTalk = false, myExpression = null, myGlitch = null, mySit = false, myPose = null;
  let count = 1, poseAt = 0, mouseAt = 0, mouseTimer = 0, myMouse = null, move = [0, 0];
  const held = new Set(); // keys that are down. With "Hide which keys I press" the server already swapped them for others.

  const nameOf = (p) => p.config?.name || (p.config?.userId != null ? `Player #${p.config.userId}` : 'Someone');
  if (!S.friendPlaced) { S.friendPlaced = true; S.friendSide = 'same'; save(); } // new: once for everyone, and you can still change it
  const byTime = ([a, p], [b, q]) => p.since - q.since || (a < b ? -1 : 1);
  const shown = () => { const list = [...people].filter(([, p]) => p.config && !p.hidden); return S.friendSide === 'same' ? list.sort(byTime) : list; };
  const layout = () => ({ side: S.friendSide, me: link ? shown().filter(([id, p]) => link.isBefore(id, p.since)).length : 0, gap: S.friendGap, size: S.friendSize, lift: S.friendLift });
  function share() {
    tell({ type: 'friendstate', together: S.friendTogether, place: layout(), people: shown().map(([id, p]) => ({ id, config: p.config, expression: p.expression, sit: p.sit, glitch: p.glitch, clock: p.clock })) });
  }
  // moving: only the view changed, which the pages in OBS get by themselves.
  function place(moving = false) {
    const list = shown();
    const { friends } = placesOf(getView(), layout(), list.length);
    stages.show(list.map(([id], i) => [id, friends[i]]));
    onPlace();
    if (!moving) share();
  }
  // Your own view: it makes room while friends are next to you.
  const myView = (view) => ({ shift: 0, group: false, ...(S.friendTogether ? placesOf(view, layout(), shown().length).mine : view) });
  function showAll(id, p) { // on a stage that is new
    stages.handle(id, { type: 'clock', by: p.clock });
    stages.handle(id, p.config);
    stages.handle(id, { type: 'expression', id: p.expression });
    stages.handle(id, { type: 'sit', on: p.sit });
    stages.handle(id, { type: 'glitch', seed: null, ...p.glitch });
  }

  // ---- From the others ----
  function applyConfig(id) {
    const p = people.get(id);
    if (!p) return;
    p.timer = 0;
    if (!p.waiting) return;
    const first = !p.config;
    p.config = p.waiting;
    p.waiting = null;
    if (first) { p.hidden = S.groupHidden.includes(p.config.userId); place(); showAll(id, p); } else { stages.handle(id, p.config); share(); }
    render();
  }
  function hear(id, m) {
    const p = people.get(id);
    if (!p) return;
    // New settings at most twice a second, however fast they come in.
    if (m.type === 'config') { p.waiting = m; if (!p.timer) p.timer = setTimeout(applyConfig, p.config ? 500 : 0, id); return; }
    if (m.type === 'clock') p.clock = m.by;
    if (m.type === 'expression') p.expression = m.id;
    if (m.type === 'sit') p.sit = m.on;
    if (m.type === 'glitch') { p.glitch = m.seed == null ? null : { seed: m.seed, at: Date.now() - m.ms }; m = { type: 'glitch', seed: null, ...p.glitch }; }
    if (p.hidden) return;
    stages.handle(id, m);
    tell({ type: 'friend', id, m });
  }

  // ---- To the others ----
  function sendConfig() {
    clearTimeout(configTimer);
    configTimer = setTimeout(() => {
      const text = JSON.stringify(getConfig());
      if (!link || text === sentConfig) return;
      sentConfig = text;
      link.send({ type: 'config', ...JSON.parse(text) });
    }, 250);
  }
  const glitchNow = () => ({ type: 'glitch', seed: myGlitch, ms: myGlitch == null ? 0 : Math.max(0, Date.now() - myGlitch) });
  const poseNow = () => ({ type: 'pose', n: count++, pose: round(myPose) });
  function welcome() {
    for (const m of [{ type: 'config', ...getConfig() }, { type: 'expression', id: myExpression }, { type: 'talk', on: myTalk }, { type: 'sit', on: mySit }, glitchNow(), ...(myMouse ? [{ ...myMouse, move: [0, 0] }] : []), poseNow()]) link?.send(m);
  }
  // The last bit of a movement always arrives too, or the hand would stop somewhere else there.
  function sendMouse() {
    mouseTimer = 0;
    mouseAt = performance.now();
    link?.send({ ...myMouse, move });
    move = [0, 0];
  }
  // Everything the app says or hears about your avatar comes by here.
  function mine(m) {
    if (m.type === 'talk') myTalk = m.on;
    else if (m.type === 'expression' && 'id' in m) myExpression = m.id;
    else if (m.type === 'glitch' && 'at' in m) myGlitch = m.at;
    else if (m.type === 'sit' && 'on' in m) mySit = m.on === true;
    else if (m.type === 'pose') {
      const gone = !m.pose && myPose;
      myPose = m.pose;
      if (people.size && (gone || (m.pose && performance.now() - poseAt > 18))) { poseAt = performance.now(); link.send(poseNow()); } // losing you has to arrive
      return;
    }
    if (m.type === 'mouse') myMouse = { type: 'mouse', all: round(m.all), one: round(m.one) };
    if (!people.size) { held.clear(); move = [0, 0]; return; }
    if (m.type === 'config') sendConfig();
    else if (m.type === 'talk') link.send({ type: 'talk', on: m.on });
    else if (m.type === 'expression' && 'id' in m) link.send({ type: 'expression', id: m.id });
    else if (m.type === 'glitch' && 'at' in m) link.send(glitchNow());
    else if (m.type === 'sit' && 'on' in m) link.send({ type: 'sit', on: mySit });
    else if (m.type === 'key') {
      if (m.down === held.has(m.code)) return;
      if (m.down) held.add(m.code); else held.delete(m.code);
      link.send({ type: 'key', code: m.code, down: m.down });
    } else if (m.type === 'click') link.send({ type: 'click', button: m.button, down: m.down });
    else if (m.type === 'wheel') link.send({ type: 'wheel', by: m.by });
    else if (m.type === 'mouse') {
      move = [move[0] + m.move[0], move[1] + m.move[1]];
      mouseTimer ||= setTimeout(sendMouse, Math.max(0, 28 - (performance.now() - mouseAt)));
    }
  }

  // ---- Groups ----
  const say = (text, bad = false) => { $('groupNote').textContent = text; $('groupNote').classList.toggle('bad', bad); };
  function enter(g) {
    leave();
    group = g;
    S.groupLast = g.code;
    save();
    sessionStorage.setItem('group', g.code); // the page loads itself again after an update
    say('');
    lock = { locked: false, owner: false, limit: 0 };
    if (!g.pass) { g.pass = newPass(); save(); }
    const mineNow = link = joinGroup({
      code: g.code,
      name: g.name,
      nameAt: g.nameAt,
      pass: g.pass,
      owner: g.mine === true,
      onState(next) {
        if (link && link !== mineNow) return;
        if (next === 'full' || next === 'locked') { const name = g.name; leave(); say(next === 'full' ? `"${name}" is full. Try again when someone leaves, or ask its owner for a higher limit.` : `"${name}" is locked. Ask its owner to unlock it.`, true); return; }
        state = next;
        render();
      },
      onLock(next) { lock = next; render(); },
      onName(name, at) { g.name = name; g.nameAt = at; save(); render(); },
      onMessage: hear,
      onWant: welcome,
      onPeer(id, on, since) {
        if (on) { people.set(id, { since, clock: 0, config: null, expression: null, sit: false, glitch: null, waiting: null, timer: 0, problem: '', hidden: false }); welcome(); } else {
          clearTimeout(people.get(id)?.timer);
          people.delete(id);
          place();
        }
        render();
      },
    });
    render();
  }
  function leave() {
    if (!link) return;
    const old = link;
    if (!group.mine) { group.pass = newPass(); save(); } // you left, so the old one doesn't open a locked group any more
    link = null;
    group = null;
    state = 'off';
    old.leave();
    for (const p of people.values()) clearTimeout(p.timer);
    people.clear();
    sessionStorage.removeItem('group');
    place();
    render();
  }

  const button = (text, onclick, label) => { const b = document.createElement('button'); b.textContent = text; b.onclick = () => onclick(b); if (label) b.setAttribute('aria-label', label); return b; };
  const line = (className, name, note, ...buttons) => {
    const li = document.createElement('li'), who = document.createElement('div'), b = document.createElement('b'), small = document.createElement('span'), row = document.createElement('div');
    li.className = className;
    b.textContent = name;
    small.textContent = note;
    who.append(b, small);
    row.className = 'row';
    row.append(...buttons);
    li.append(who, row);
    return li;
  };
  let forgetting = null; // the group whose Remove was clicked once
  function render() {
    $('groupNone').hidden = !!group;
    $('groupIn').hidden = !group;
    $('groupsTitle').hidden = !S.groups.length;
    $('groups').replaceChildren(...S.groups.map((g) => line('person', g.name, '', button('Join', () => warn('I understand, join', () => enter(g)), `Join ${g.name}`), button('Code', (b) => copy(b, g.code), `Copy the code of ${g.name}`),
      button(forgetting === g ? 'Sure?' : 'Remove', () => { if (forgetting === g) { S.groups = S.groups.filter((x) => x !== g); forgetting = null; save(); } else forgetting = g; render(); }, `Remove ${g.name}`))));
    if (!group) return;
    if (document.activeElement !== $('groupName')) $('groupName').value = group.name;
    const most = lock.limit || USUAL, all = people.size + 1;
    $('groupMost').hidden = !(lock.owner && lock.limit);
    if (document.activeElement !== $('groupLimit')) $('groupLimit').value = most;
    $('groupLock').hidden = !lock.owner;
    $('groupLock').textContent = lock.locked ? 'Unlock' : 'Lock';
    $('groupLocked').hidden = !lock.locked;
    $('groupLocked').textContent = lock.owner ? 'Locked. Nobody new can join, and whoever leaves stays out until you unlock it.' : 'Locked by its owner. Nobody new can join, and if you leave, you stay out until it is unlocked.';
    $('groupState').classList.toggle('bad', state === 'offline' && !people.size);
    $('groupState').textContent = state === 'joining' ? 'Joining…' : state === 'offline' && !people.size ? "Can't reach the server for groups. Check your internet. VorTuber keeps trying." : people.size ? `${all} of ${most} people${all < most ? '' : '. The group is full.'}` : 'Nobody else is here yet. Send the code to your friends, and leave this on.';
    const you = line('person', S.userName || 'You', S.userName ? 'You' : '');
    $('people').replaceChildren(you, ...[...people].map(([id, p]) => line(`person${p.hidden ? ' off' : ''}`, nameOf(p), p.problem || (p.config ? '' : 'Connecting…'),
      button(p.hidden ? 'Show' : 'Hide', () => hide(id), `${p.hidden ? 'Show' : 'Hide'} ${nameOf(p)}`),
      ...(p.config?.userId != null ? [button('OBS link', (b) => copy(b, `${obsUrl}?who=${p.config.userId}`), `Copy the OBS link for only ${nameOf(p)}`)] : []))));
  }
  function hide(id) {
    const p = people.get(id);
    if (!p?.config) return;
    p.hidden = !p.hidden;
    S.groupHidden = S.groupHidden.filter((x) => x !== p.config.userId);
    if (p.hidden) S.groupHidden.push(p.config.userId);
    save();
    place();
    if (!p.hidden) showAll(id, p);
    render();
  }

  // Nothing connects before this is accepted. go: what to do then.
  let accepted = null;
  function warn(label, go) { accepted = go; $('warnOk').textContent = label; $('groupWarning').showModal(); }
  $('warnCancel').onclick = () => $('groupWarning').close();
  $('warnOk').onclick = () => { const go = accepted; S.groupWarned = WARNING; save(); $('groupWarning').close(); go?.(); };
  $('groupWarning').addEventListener('close', () => { accepted = null; });

  function make() {
    const name = $('newGroup').value.trim().slice(0, 40) || (S.userName ? `${S.userName}'s group`.slice(0, 40) : 'My group');
    const g = { name, code: newCode(), nameAt: Date.now(), pass: newPass(), mine: true };
    S.groups.push(g);
    $('newGroup').value = '';
    enter(g);
    copy($('groupInvite'), g.code);
  }
  function join() {
    const text = $('joinCode').value.trim();
    if (!text) return say('Paste the code your friend sent you.', true);
    const code = findCode(text);
    if (!code) return say("That isn't a whole group code. It looks like ABCD-EFGH-JKMN.", true);
    say('');
    warn('I understand, join', () => {
      let g = S.groups.find((x) => x.code === code);
      if (!g) { g = { name: 'Group', code, nameAt: 0 }; S.groups.push(g); }
      $('joinCode').value = '';
      enter(g);
    });
  }
  const askMake = () => warn('I understand, make it', make);
  $('makeGroup').onclick = askMake;
  $('joinGroup').onclick = join;
  $('newGroup').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); askMake(); } });
  $('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
  $('joinCode').addEventListener('paste', () => setTimeout(() => { if (!$('groupWarning').open && findCode($('joinCode').value)) join(); })); // pasting is enough
  $('groupInvite').onclick = () => copy($('groupInvite'), group.code);
  $('groupLock').onclick = () => link?.setLock(!lock.locked);
  $('groupLimit').append(...Array.from({ length: 11 }, (_, i) => new Option(`${i + 2} people`, i + 2)));
  $('groupLimit').onchange = () => { link?.setLimit(Number($('groupLimit').value)); $('groupLimit').blur(); };
  $('groupLeave').onclick = () => { S.groupLast = ''; save(); leave(); };
  $('groupName').addEventListener('change', () => { const name = $('groupName').value.trim().slice(0, 40); if (!group) return; if (name) { group.name = name; group.nameAt = Math.max(Date.now(), group.nameAt + 1); save(); link.rename(name, group.nameAt); } $('groupName').value = group.name; });
  // A page in OBS that opens later gets everything within 2 seconds, and one that hears nothing any more hides the friends.
  setInterval(share, 2000);
  render();
  // Back into the group after an update, or after opening VorTuber if that's wanted.
  const again = sessionStorage.getItem('group') || (S.groupAuto && S.groupLast);
  const g = again && S.groups.find((x) => x.code === again);
  if (g) setTimeout(() => { if (S.groupWarned === WARNING) enter(g); else warn('I understand, join', () => enter(g)); });
  return { mine, place, myView, setAwake: stages.setAwake, joined: () => group?.code || '', rejoin(code) { const g = S.groups.find((x) => x.code === code); if (g && !group) enter(g); } };
}