// Who is in a group, and what goes back and forth between them. It all goes through the server (friend-meet.js).
import { createMeeting } from './friend-meet.js';
import { createPacker, createUnpacker } from './friend-relay.js';

export const USUAL = 6; // people in a group at the same time, you included, unless its owner picks another limit
const MOST = 13; // the highest limit, and the owner, who always gets in
const isId = (v) => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);

// onState: 'joining', 'on', 'offline' (the server can't be reached) or 'full'. onPeer(id, on): someone came or left.
// 'locked': the group is locked and you weren't in it. onLock({ locked, owner, limit }): if it's locked, how many people fit
// in, and if you can change that.
// onWant: someone needs to know everything about you (again). onName(name, at): what the others call the group, and since when.
export function joinGroup({ code, name, nameAt = 0, pass, owner, onState, onPeer, onMessage, onName, onWant, onLock }) {
  const me = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const known = new Map(); // id -> { at, in, age, since }: who was heard of. age: how long they've been in the group, since: when they came
  const peers = new Map(); // id -> unpacker: who is in the group with you
  let most = USUAL, counted = false; // counted: the server keeps to the limit, so it isn't up to us
  let meeting = null, left = false, inside = false, insideAt = 0, settle = 0, online = false, offlineAt = Date.now(), byeNow = () => {};

  const hi = (to) => meeting?.send({ t: 'hi', from: me, to, in: inside, age: inside ? Date.now() - insideAt : 0, since: insideAt, name, nameAt });
  const packer = createPacker((at, list) => { if (peers.size) meeting?.send({ t: 'data', from: me, at, list }, list.every(([, m]) => m.type === 'pose' || m.type === 'mouse')); });
  function add(id) {
    if (!inside || peers.has(id) || peers.size >= most - 1) return;
    peers.set(id, createUnpacker((m) => onMessage(id, m)));
    onPeer(id, true, known.get(id)?.since || 0);
    meeting.send({ t: 'want', from: me, to: id });
  }
  function lose(id) {
    known.delete(id);
    const p = peers.get(id);
    if (!p) return;
    p.stop();
    peers.delete(id);
    onPeer(id, false);
  }

  function hear(m) {
    if (left || !isId(m.from) || m.from === me || (m.to && m.to !== me)) return;
    const was = known.get(m.from);
    if (m.t === 'bye') lose(m.from);
    else if (m.t === 'hi') {
      if (!was && known.size >= 20) return;
      const isIn = m.in === true;
      known.set(m.from, { at: Date.now(), in: isIn, age: Number.isFinite(m.age) ? m.age : 0, since: Number.isFinite(m.since) ? m.since : 0 });
      if (full()) return;
      if (!was || (!was.in && isIn)) hi(m.from);
      if (isIn) add(m.from);
      if (isIn && typeof m.name === 'string' && m.name && Number.isSafeInteger(m.nameAt) && m.nameAt > nameAt) { name = m.name.slice(0, 40); nameAt = m.nameAt; onName(name, nameAt); } // the newest name counts
    } else if (m.t === 'data') {
      if (was) was.at = Date.now();
      peers.get(m.from)?.take(m.at, m.list);
    } else if (m.t === 'want' && peers.has(m.from)) onWant();
  }
  // When too many came in at the same moment, those who were first stay.
  function full() {
    const age = inside ? Date.now() - insideAt : 0;
    if (counted || !inside || age > 15000 || [...known.values()].filter((k) => k.in && k.age > age).length < most) return false;
    leave();
    onState('full');
    return true;
  }
  // First only listen, to see if there is still room.
  function enter() {
    settle = 0;
    if (left || inside || !online) return;
    if (!counted && [...known.values()].filter((k) => k.in).length >= most) { leave(); onState('full'); return; }
    inside = true;
    insideAt = Date.now();
    onState('on');
    hi();
    for (const [id, k] of known) if (k.in) add(id);
  }
  function setOnline(on) {
    if (left) return;
    online = on;
    if (!on) { offlineAt = Date.now(); return; }
    hi();
    if (!inside) { settle ||= setTimeout(enter, 1000); return; }
    // Back after a moment without the server: everyone may have missed something.
    onState('on');
    for (const id of peers.keys()) meeting.send({ t: 'want', from: me, to: id });
    if (peers.size) onWant();
  }
  const timers = [
    setInterval(() => hi(), 4000),
    setInterval(() => {
      const now = Date.now();
      for (const [id, k] of known) if (now - k.at > 13000) lose(id);
      if (!online && now - offlineAt > 8000) onState('offline');
    }, 1000),
  ];
  const onHide = () => byeNow();
  function leave() {
    if (left) return;
    byeNow();
    meeting?.leaving();
    left = true;
    clearTimeout(settle);
    timers.forEach(clearInterval);
    window.removeEventListener('pagehide', onHide);
    packer.stop();
    for (const p of peers.values()) p.stop();
    peers.clear();
    const m = meeting;
    setTimeout(() => m?.close(), 400); // the goodbye needs a moment to get there
  }
  window.addEventListener('pagehide', onHide);
  function out(why) { if (left) return; leave(); onState(why); }

  onState('joining');
  createMeeting(code, { pass, owner, onMessage: hear, onOnline: setOnline, onLock(m) { if (left) return; counted = m.limit > 0; most = counted ? MOST : USUAL; onLock(m); }, onLocked: () => out('locked'), onFull: () => out('full') }).then(async (m) => {
    meeting = m;
    if (left) { m.close(); return; }
    byeNow = await m.prepare({ t: 'bye', from: me });
  });
  return {
    leave,
    // Was this one here before you? Everyone gets the same answer, so everyone can be put in the same order.
    isBefore: (id, since) => since < insideAt || (since === insideAt && id < me),
    setLock: (on) => meeting?.setLock(on),
    setLimit: (n) => meeting?.setLimit(n),
    rename(next, at) { name = next; nameAt = at; hi(); },
    send(m) { if (peers.size) packer.add(m); },
  };
}