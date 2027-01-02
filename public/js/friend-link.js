// Connects the PC to everyone else in a group, directly. They find each other with the group's code (friend-meet.js) and
// tell each other there where they can be reached. To find that out, each PC asks a public server for its own address.
import { readMessage } from './friend-data.js';
import { createMeeting } from './friend-meet.js';
import { createPacker, createUnpacker } from './friend-relay.js';

export const MOST = 6; // people in a group at the same time, you included
const ASK = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const MARK = 'VorTuber-';
const TRY_FOR = 20000; // ms to connect to someone, before trying again
const BACKUP_AFTER = 12000; // ms without a direct connection, before the movement goes through the meeting servers
const TRY_AGAIN = 60000; // ms between tries for a direct connection, while the backup works

const bytesTo64 = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const from64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
async function pipe(bytes, through, most) {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) { reader.cancel(); throw new Error('too big'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

// Only what the other PC needs: the two passwords of this connection, its fingerprint, and the addresses.
const grab = (sdp, what) => sdp.match(new RegExp(`^a=${what}:(.*)$`, 'm'))?.[1].trim();
async function makeCode(sdp, answerTo) {
  const places = [...sdp.matchAll(/^a=candidate:\S+ 1 udp (\d+) (\S+) (\d+) typ (host|srflx)/gim)].map(([, rank, at, port, kind]) => [at, Number(port), Number(rank), kind === 'host' ? 0 : 1]);
  if (!places.length) throw new Error('No network connection was found.');
  const print = grab(sdp, 'fingerprint').split(' ')[1].split(':').map((h) => parseInt(h, 16));
  const data = [1, answerTo || 0, grab(sdp, 'ice-ufrag'), grab(sdp, 'ice-pwd'), bytesTo64(print), places.slice(0, 12)];
  return MARK + bytesTo64(await pipe(new TextEncoder().encode(JSON.stringify(data)), new CompressionStream('deflate-raw'), 1e5));
}
// -> { answerTo, name, sdp(setup) }. Everything is checked and written again, so a strange message can't do anything strange.
async function readCode(pasted) {
  const code = (pasted.match(/VorTuber-([\w-]{40,4000})/) || pasted.replace(/\s+/g, '').match(/VorTuber-([\w-]{40,4000})/))?.[1];
  const bad = () => new Error('unreadable');
  if (!code) throw bad();
  let data;
  try { data = JSON.parse(new TextDecoder().decode(await pipe(from64(code), new DecompressionStream('deflate-raw'), 20000))); } catch { throw bad(); }
  if (!Array.isArray(data)) throw bad();
  if (data[0] !== 1) throw new Error('another version');
  const [, answerTo, name, secret, print, places] = data;
  const word = (v) => typeof v === 'string' && /^[\w+/=-]{4,256}$/.test(v);
  if (!(answerTo === 0 || word(answerTo)) || !word(name) || !word(secret) || !word(print) || !Array.isArray(places)) throw bad();
  const prints = [...from64(print)].map((b) => b.toString(16).padStart(2, '0').toUpperCase());
  const good = places.filter((p) => Array.isArray(p) && typeof p[0] === 'string' && /^([0-9a-f:.]{3,45}|[\w-]{1,64}\.local)$/i.test(p[0]) && Number.isInteger(p[1]) && p[1] > 0 && p[1] < 65536 && Number.isInteger(p[2]) && p[2] >= 0 && p[2] < 2 ** 32).slice(0, 12);
  if (prints.length !== 32 || !good.length) throw bad();
  // round: the same address isn't tried twice. With another rank it counts as new.
  const ways = (round) => good.map(([at, port, rank, kind], i) => `candidate:${i + 1 + round * 20} 1 udp ${Math.max(1, rank - round)} ${at} ${port} typ ${kind ? 'srflx raddr 0.0.0.0 rport 0' : 'host'}`);
  const sdp = (setup) => ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${name}`, `a=ice-pwd:${secret}`, `a=fingerprint:sha-256 ${prints.join(':')}`, `a=setup:${setup}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:65536', ''].join('\r\n');
  return { answerTo, name, sdp, ways };
}

// Waits until this PC knows its own addresses. Its public one is enough: the rest, if any, rarely adds something and can
// take many seconds.
const ready = (pc) => new Promise((ok) => {
  let soon = 0;
  const done = () => { clearTimeout(late); clearTimeout(soon); ok(); };
  const late = setTimeout(done, 3000);
  const look = () => { if (pc.iceGatheringState === 'complete') done(); else if (!soon && / typ srflx /.test(pc.localDescription?.sdp || '')) soon = setTimeout(done, 200); };
  pc.onicegatheringstatechange = look;
  pc.onicecandidate = look;
  look();
});
const isId = (v) => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);

// onState: 'joining', 'on', 'offline' (no meeting server can be reached) or 'full'. onPeer(id, on): someone came or left.
// onWay(id, backup): how someone is reached changed. onTrouble(failing, waiting): how many people are there but can't be
// connected to, and how many aren't connected at all. onName(name, at): what the others call the group, and since when.
export function joinGroup({ code, name, nameAt = 0, onState, onPeer, onMessage, onName, onTrouble, onWay = () => {} }) {
  const me = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const known = new Map(); // id -> { at, in, since }: who was heard of
  const peers = new Map(); // id -> { pc, sure, quick, on, own, since, knock }
  const backups = new Map(); // id -> unpacker: who is reached through the meeting servers
  let meeting = null, left = false, inside = false, settle = 0, online = 0;
  const startAt = Date.now();

  const hi = (to) => meeting?.send({ t: 'hi', from: me, to, in: inside, name, nameAt, places: meeting.places });
  const packer = createPacker((n, list) => {
    if (!backups.size || left) return;
    const ids = [...backups.keys()];
    meeting?.sendFast({ t: 'data', from: me, to: ids, n, list }, [0, 1, 2].filter((i) => ids.every((id) => known.get(id)?.places.includes(i))));
  });
  const room = () => new Set([...peers.keys(), ...backups.keys()]).size < MOST - 1;
  function endBackup(id) { const b = backups.get(id); if (!b) return false; b.stop(); backups.delete(id); return true; }
  function useBackup(id) {
    if (backups.has(id) || peers.get(id)?.on || (!peers.has(id) && !room())) return;
    backups.set(id, createUnpacker((m) => onMessage(id, m)));
    meeting.send({ t: 'backup', from: me, to: id });
    onPeer(id, true);
    onWay(id, true);
    trouble();
  }
  function lose(id) { known.delete(id); drop(id); if (endBackup(id)) onPeer(id, false); }
  function drop(id) {
    const p = peers.get(id);
    if (!p) return;
    if (p.on && known.has(id)) known.get(id).since = Date.now();
    peers.delete(id);
    clearInterval(p.knock);
    p.pc.close();
    if (p.on) onPeer(id, false);
  }
  function start(id) {
    drop(id);
    const pc = new RTCPeerConnection({ iceServers: ASK });
    // sure: everything arrives in order. quick: only the newest counts.
    const p = { pc, on: false, own: '', since: Date.now(), knock: 0, sure: pc.createDataChannel('sure', { negotiated: true, id: 1 }), quick: pc.createDataChannel('quick', { negotiated: true, id: 2, ordered: false, maxRetransmits: 0 }) };
    peers.set(id, p);
    const gone = () => { if (peers.get(id) === p && p.on) drop(id); };
    for (const ch of [p.sure, p.quick]) {
      ch.onmessage = (e) => {
        if (peers.get(id) !== p) return;
        const m = readMessage(e.data);
        if (!m) return;
        if (m.type === 'bye') lose(id); else onMessage(id, m);
      };
      ch.onopen = () => {
        if (peers.get(id) !== p || p.on || p.sure.readyState !== 'open' || p.quick.readyState !== 'open') return;
        p.on = true;
        p.since = Date.now();
        clearInterval(p.knock);
        if (endBackup(id)) onWay(id, false); else onPeer(id, true);
        trouble();
      };
      ch.onclose = gone;
    }
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') gone(); };
    return p;
  }
  function knockOn(id, p, ways) {
    let round = 0;
    const all = () => { for (const candidate of ways(round)) p.pc.addIceCandidate({ candidate, sdpMid: '0' }).catch(() => {}); round++; };
    all();
    p.knock = setInterval(() => { if (peers.get(id) === p) all(); }, 8000);
  }
  // The one with the lower id calls, so two PCs never call each other at the same time.
  async function call(id) {
    const p = start(id);
    try {
      await p.pc.setLocalDescription(await p.pc.createOffer());
      await ready(p.pc);
      if (peers.get(id) !== p) return;
      p.own = grab(p.pc.localDescription.sdp, 'ice-ufrag');
      meeting.send({ t: 'call', from: me, to: id, code: await makeCode(p.pc.localDescription.sdp) });
    } catch { if (peers.get(id) === p) drop(id); }
  }
  async function answer(id, other) {
    if (!peers.has(id) && !backups.has(id) && !room()) return;
    const p = start(id);
    try {
      await p.pc.setRemoteDescription({ type: 'offer', sdp: other.sdp('actpass') });
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      await ready(p.pc);
      if (peers.get(id) !== p) return;
      meeting.send({ t: 'answer', from: me, to: id, code: await makeCode(p.pc.localDescription.sdp, other.name) });
      knockOn(id, p, other.ways);
    } catch { if (peers.get(id) === p) drop(id); }
  }

  async function hear(m) {
    if (left || !isId(m.from) || m.from === me) return;
    if (m.t === 'data') {
      if (!Array.isArray(m.to) || !m.to.includes(me)) return;
      if (known.has(m.from)) known.get(m.from).at = Date.now();
      backups.get(m.from)?.take(m.n, m.list);
      return;
    }
    if (m.to && m.to !== me) return;
    if (m.t === 'bye') { lose(m.from); trouble(); return; }
    if (m.t === 'hi') {
      const was = known.get(m.from);
      if (!was && known.size >= 40) return;
      const first = !was, entered = !was?.in && m.in === true;
      known.set(m.from, { since: entered ? Date.now() : 0, ...was, at: Date.now(), in: m.in === true, places: Array.isArray(m.places) ? m.places.slice(0, 3) : [] });
      if (entered) known.get(m.from).since = Date.now();
      if (first || entered) hi(m.from);
      if (typeof m.name === 'string' && m.name && Number.isSafeInteger(m.nameAt) && m.nameAt > nameAt) { name = m.name.slice(0, 40); nameAt = m.nameAt; onName(name, nameAt); } // the newest name counts
      look();
      return;
    }
    if (inside && m.t === 'backup' && known.has(m.from)) {
      const p = peers.get(m.from);
      if (p?.on) { if (Date.now() - p.since < 5000) return; drop(m.from); } // they lost the connection, and here it isn't noticed yet
      useBackup(m.from);
      return;
    }
    if (!inside || (m.t !== 'call' && m.t !== 'answer') || typeof m.code !== 'string') return;
    let other;
    try { other = await readCode(m.code); } catch { return; }
    if (left) return;
    if (!known.has(m.from)) known.set(m.from, { at: Date.now(), in: true, since: Date.now(), places: [] });
    if (m.t === 'call' && !other.answerTo && m.from < me) answer(m.from, other);
    else if (m.t === 'answer') {
      const p = peers.get(m.from);
      if (!p || p.on || !p.own || other.answerTo !== p.own || p.pc.signalingState !== 'have-local-offer') return;
      try { await p.pc.setRemoteDescription({ type: 'answer', sdp: other.sdp('active') }); knockOn(m.from, p, other.ways); } catch { drop(m.from); }
    }
  }
  const trouble = () => {
    const waiting = [...known].filter(([id, k]) => k.in && !peers.get(id)?.on && !backups.has(id)).map(([, k]) => k);
    onTrouble(waiting.filter((k) => Date.now() - k.since > 25000).length, waiting.length);
  };
  // Calls everyone who is there and isn't connected.
  function look() {
    if (!inside || left) return;
    const now = Date.now();
    for (const [id, k] of known) {
      const p = peers.get(id);
      if (p?.on) { k.at = now; continue; }
      if (now - k.at > (backups.has(id) ? 15000 : 50000)) { lose(id); continue; }
      if (p && now - p.since > TRY_FOR) { drop(id); k.again = backups.has(id) ? now + TRY_AGAIN : 0; }
      if (k.in && me < id && !peers.has(id) && now > (k.again || 0) && (backups.has(id) || room())) call(id);
      // Ask for the backup until they answer. An older version doesn't.
      if (k.in && !backups.has(id) && now - k.since > BACKUP_AFTER && now - (k.asked || 0) > 4000) { k.asked = now; meeting.send({ t: 'backup', from: me, to: id }); }
    }
    trouble();
  }
  // First only listen, to see if there is still room.
  function enter() {
    if (left || inside) return;
    if ([...known.values()].filter((k) => k.in).length >= MOST) { leave(); onState('full'); return; }
    inside = true;
    onState('on');
    hi();
    look();
  }
  const timers = [setInterval(look, 2000), setInterval(() => hi(), 15000), setInterval(() => { if (!online && Date.now() - startAt > 12000) onState('offline'); }, 2000)];
  const byeNow = () => { for (const p of peers.values()) if (p.sure.readyState === 'open') p.sure.send('{"type":"bye"}'); meeting?.send({ t: 'bye', from: me }); };
  function leave() {
    if (left) return;
    byeNow();
    left = true;
    clearTimeout(settle);
    timers.forEach(clearInterval);
    window.removeEventListener('pagehide', byeNow);
    const old = [...peers.values()], m = meeting;
    for (const p of old) clearInterval(p.knock);
    packer.stop();
    for (const id of [...backups.keys()]) endBackup(id);
    peers.clear();
    setTimeout(() => { for (const p of old) p.pc.close(); m?.close(); }, 400); // the goodbye needs a moment to get there
  }
  window.addEventListener('pagehide', byeNow);

  onState('joining');
  createMeeting(code, {
    onMessage: (m) => hear(m),
    onOnline(n) { online = n; if (n && inside && !left) onState('on'); },
    onOpen() { if (left) return; hi(); if (!settle) settle = setTimeout(enter, 1500); },
  }).then((m) => { meeting = m; if (left) m.close(); });

  const put = (p, text, fast) => { const ch = fast ? p.quick : p.sure; if (p.on && ch.readyState === 'open' && ch.bufferedAmount <= (fast ? 16000 : 200000)) ch.send(text); };
  return {
    leave,
    rename(next, at) { name = next; nameAt = at; hi(); },
    send(m, fast = false) { const text = JSON.stringify(m); for (const p of peers.values()) put(p, text, fast); if (backups.size) packer.add(m); },
    sendTo(id, m) { const p = peers.get(id); if (p?.on) put(p, JSON.stringify(m), false); else if (backups.has(id)) packer.add(m); },
  };
}