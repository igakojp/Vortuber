// The Friends tab: groups of players whose avatars stand next to yours. Sends how yours moves, and shows theirs here and in OBS.
import { joinGroup, MOST } from './friend-link.js';
import { newCode, findCode } from './friend-meet.js';
import { createFriendStages, placesOf } from './friend-stage.js';

const $ = (id) => document.getElementById(id);
// The others see that you type, but never what: every key is swapped for another one.
const ANY_KEY = ['3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '1e', '1f', '20', '21', '22', '23', '24', '25', '2d', '2e', '2f', '30', '31', '32'];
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
  let link = null, state = 'off', trouble = 0, waiting = 0;
  let configTimer = 0, sentConfig = '';
  // What is on here now, for people who come later.
  let myTalk = false, myExpression = null, myGlitch = null, myPose = null;
  let count = 1, poseAt = 0, mouseAt = 0, move = [0, 0];
  const shownAs = new Map(); // the real key -> the one the others see

  const nameOf = (p) => p.config?.name || (p.config?.userId != null ? `Player #${p.config.userId}` : 'Someone');
  const shown = () => [...people].filter(([, p]) => p.config && !p.hidden);
  const layout = () => ({ side: S.friendSide, gap: S.friendGap, size: S.friendSize, lift: S.friendLift });
  function share() {
    tell({ type: 'friendstate', together: S.friendTogether, place: layout(), people: shown().map(([id, p]) => ({ id, config: p.config, expression: p.expression, glitch: p.glitch })) });
  }
  function place() {
    const list = shown();
    const { friends } = placesOf(getView(), layout(), list.length);
    stages.show(list.map(([id], i) => [id, friends[i]]));
    onPlace();
    share();
  }
  // Your own view: it makes room while friends are next to you.
  const myView = (view) => ({ shift: 0, ...(S.friendTogether ? placesOf(view, layout(), shown().length).mine : view) });
  function showAll(id, p) { // on a stage that is new
    stages.handle(id, p.config);
    stages.handle(id, { type: 'expression', id: p.expression });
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
    if (m.type === 'expression') p.expression = m.id;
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
  function welcome(id) {
    for (const m of [{ type: 'config', ...getConfig() }, { type: 'expression', id: myExpression }, { type: 'talk', on: myTalk }, glitchNow(), poseNow()]) link.sendTo(id, m);
  }
  // Everything the app says or hears about your avatar comes by here.
  function mine(m) {
    if (m.type === 'talk') myTalk = m.on;
    else if (m.type === 'expression' && 'id' in m) myExpression = m.id;
    else if (m.type === 'glitch' && 'at' in m) myGlitch = m.at;
    else if (m.type === 'pose') {
      const gone = !m.pose && myPose;
      myPose = m.pose;
      if (people.size && (gone || (m.pose && performance.now() - poseAt > 28))) { poseAt = performance.now(); link.send(poseNow(), !gone); } // losing you has to arrive
      return;
    }
    if (!people.size) { shownAs.clear(); return; }
    if (m.type === 'config') sendConfig();
    else if (m.type === 'talk') link.send({ type: 'talk', on: m.on });
    else if (m.type === 'expression' && 'id' in m) link.send({ type: 'expression', id: m.id });
    else if (m.type === 'glitch' && 'at' in m) link.send(glitchNow());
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

  // ---- Groups ----
  const say = (text, bad = false) => { $('groupNote').textContent = text; $('groupNote').classList.toggle('bad', bad); };
  function enter(g) {
    leave();
    group = g;
    S.groupLast = g.code;
    save();
    sessionStorage.setItem('group', g.code); // the page loads itself again after an update
    say('');
    const mineNow = link = joinGroup({
      code: g.code,
      name: g.name,
      nameAt: g.nameAt,
      onState(next) { if (link && link !== mineNow) return; if (next === 'full') { const name = g.name; leave(); say(`"${name}" is full. A group has room for ${MOST} people at the same time.`, true); return; } state = next; render(); },
      onTrouble(failing, all) { if (failing !== trouble || all !== waiting) { trouble = failing; waiting = all; render(); } },
      onName(name, at) { g.name = name; g.nameAt = at; save(); render(); },
      onMessage: hear,
      onWay(id, backup) { const p = people.get(id); if (!p) return; p.backup = backup; if (!backup) welcome(id); render(); },
      onPeer(id, on) {
        if (on) { people.set(id, { config: null, expression: null, glitch: null, waiting: null, timer: 0, problem: '', hidden: false, backup: false }); welcome(id); } else {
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
    link = null;
    group = null;
    state = 'off';
    trouble = waiting = 0;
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
    const more = MOST - 1 - people.size;
    $('groupState').classList.toggle('bad', state === 'offline' && !people.size);
    $('groupState').textContent = state === 'joining' ? 'Joining…' : state === 'offline' && !people.size ? "Can't reach the servers where groups meet. Check your internet. VorTuber keeps trying." : people.size ? (more ? '' : 'The group is full.') : trouble ? '' : waiting ? `Connecting to ${waiting === 1 ? 'one person' : `${waiting} people`}…` : 'Nobody else is here yet. Send the code to your friends, and leave this on.';
    $('groupTrouble').hidden = !trouble || state !== 'on';
    $('groupTrouble').textContent = `Can't connect to ${trouble === 1 ? 'one person' : `${trouble} people`}. VorTuber keeps trying. Restart VorTuber on both PCs, so both have the newest version.`;
    const you = line('person', S.userName || 'You', S.userName ? 'You' : '');
    $('people').replaceChildren(you, ...[...people].map(([id, p]) => line(`person${p.hidden ? ' off' : ''}`, nameOf(p), p.problem || (!p.config ? 'Connecting…' : p.backup ? 'Not connected directly, so a bit less smooth' : ''),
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
  $('warnOk').onclick = () => { const go = accepted; $('groupWarning').close(); go?.(); };
  $('groupWarning').addEventListener('close', () => { accepted = null; });

  function make() {
    const name = $('newGroup').value.trim().slice(0, 40) || (S.userName ? `${S.userName}'s group`.slice(0, 40) : 'My group');
    const g = { name, code: newCode(), nameAt: Date.now() };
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
  $('groupLeave').onclick = () => { S.groupLast = ''; save(); leave(); };
  $('groupName').addEventListener('change', () => { const name = $('groupName').value.trim().slice(0, 40); if (!group) return; if (name) { group.name = name; group.nameAt = Math.max(Date.now(), group.nameAt + 1); save(); link.rename(name, group.nameAt); } $('groupName').value = group.name; });
  // A page in OBS that opens later gets everything within 2 seconds, and one that hears nothing any more hides the friends.
  setInterval(share, 2000);
  render();
  // Back into the group after an update, or after opening VorTuber if that's wanted.
  const again = sessionStorage.getItem('group') || (S.groupAuto && S.groupLast);
  const g = again && S.groups.find((x) => x.code === again);
  if (g) setTimeout(enter, 0, g);
  return { mine, place, myView };
}