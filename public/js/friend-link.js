// Connects two VorTubers directly to each other. There is no server of our own in between: one makes an invite code, the
// other answers with a reply code, and the players send those to each other, for example over Discord.
// The codes say where each PC can be reached. To find that out, each PC asks a public server for its own address.
import { readMessage } from './friend-data.js';

const ASK = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const MARK = 'VorTuber-';
const CONNECT_IN = 45000; // ms to connect once both codes are there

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
// -> { answerTo, name, sdp(setup) }. Everything is checked and written again, so a strange code can't do anything strange.
async function readCode(pasted) {
  const code = (pasted.match(/VorTuber-([\w-]{40,4000})/) || pasted.replace(/\s+/g, '').match(/VorTuber-([\w-]{40,4000})/))?.[1];
  const bad = () => new Error("That isn't a whole VorTuber code. Copy all of it and try again.");
  if (!code) throw bad();
  let data;
  try { data = JSON.parse(new TextDecoder().decode(await pipe(from64(code), new DecompressionStream('deflate-raw'), 20000))); } catch { throw bad(); }
  if (!Array.isArray(data)) throw bad();
  if (data[0] !== 1) throw new Error('That code is from another version of VorTuber. Restart VorTuber on both PCs, so both get the newest one.');
  const [, answerTo, name, secret, print, places] = data;
  const word = (v) => typeof v === 'string' && /^[\w+/=-]{4,256}$/.test(v);
  if (!(answerTo === 0 || word(answerTo)) || !word(name) || !word(secret) || !word(print) || !Array.isArray(places)) throw bad();
  const prints = [...from64(print)].map((b) => b.toString(16).padStart(2, '0').toUpperCase());
  const good = places.filter((p) => Array.isArray(p) && typeof p[0] === 'string' && /^([0-9a-f:.]{3,45}|[\w-]{1,64}\.local)$/i.test(p[0]) && Number.isInteger(p[1]) && p[1] > 0 && p[1] < 65536 && Number.isInteger(p[2]) && p[2] >= 0 && p[2] < 2 ** 32).slice(0, 12);
  if (prints.length !== 32 || !good.length) throw bad();
  // round: a try that got no answer is dropped after 15 seconds, and the same address isn't tried again. With another rank it counts as new.
  const ways = (round) => good.map(([at, port, rank, kind], i) => `candidate:${i + 1 + round * 20} 1 udp ${Math.max(1, rank - round)} ${at} ${port} typ ${kind ? 'srflx raddr 0.0.0.0 rport 0' : 'host'}`);
  const sdp = (setup) => ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${name}`, `a=ice-pwd:${secret}`, `a=fingerprint:sha-256 ${prints.join(':')}`, `a=setup:${setup}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:65536', ''].join('\r\n');
  return { answerTo, name, sdp, ways };
}

// onState(state, more): 'off', 'making', 'invited' (more: the code), 'replied' (more: the code), 'connecting', 'on',
// 'failed' (more: why) or 'lost'. onMessage gets checked messages.
export function createFriendLink({ onState, onMessage }) {
  let pc = null, sure = null, quick = null; // sure: everything arrives in order. quick: only the newest counts.
  let state = 'off', code = '', own = '', ways = () => [], knock = 0, round = 0, limit = 0;
  const set = (next, more = '') => { state = next; code = more; onState(next, more); };

  function close() {
    clearInterval(knock);
    clearTimeout(limit);
    const old = pc;
    pc = sure = quick = null;
    if (old) old.close();
  }
  function start() {
    close();
    const mine = pc = new RTCPeerConnection({ iceServers: ASK });
    sure = mine.createDataChannel('sure', { negotiated: true, id: 1 });
    quick = mine.createDataChannel('quick', { negotiated: true, id: 2, ordered: false, maxRetransmits: 0 });
    for (const ch of [sure, quick]) {
      ch.onmessage = (e) => { if (mine !== pc) return; const m = readMessage(e.data); if (!m) return; if (m.type === 'bye') lost(mine); else onMessage(m); };
      ch.onopen = () => { if (mine === pc && sure.readyState === 'open' && quick.readyState === 'open') { clearInterval(knock); clearTimeout(limit); set('on'); } };
      ch.onclose = () => lost(mine);
    }
    mine.onconnectionstatechange = () => { if (mine.connectionState === 'failed') lost(mine); };
    return mine;
  }
  // While the codes still go back and forth, a failed try doesn't count.
  function lost(which) { if (which !== pc || state !== 'on') return; close(); set('lost'); }

  // Waits until this PC knows its own addresses.
  const ready = (who) => new Promise((ok) => {
    const done = () => { clearTimeout(timer); ok(); };
    const timer = setTimeout(done, 5000);
    who.onicegatheringstatechange = () => { if (who.iceGatheringState === 'complete') done(); };
    if (who.iceGatheringState === 'complete') done();
  });
  // The other side may only start minutes later, when its player pastes the code. Until then this PC keeps trying, which
  // also keeps its router open for the answer.
  function tryAll(who) { for (const candidate of ways(round)) who.addIceCandidate({ candidate, sdpMid: '0' }).catch(() => {}); round++; }
  function keepTrying(who) { round = 0; tryAll(who); knock = setInterval(() => { if (who === pc) tryAll(who); }, 8000); }

  async function invite() {
    const who = start();
    set('making');
    try {
      await who.setLocalDescription(await who.createOffer());
      await ready(who);
      if (who !== pc) return;
      own = grab(who.localDescription.sdp, 'ice-ufrag');
      set('invited', await makeCode(who.localDescription.sdp));
    } catch (e) { if (who === pc) { close(); set('failed', e.message); } }
  }

  // Takes an invite or a reply. Throws when the code can't be used, and then nothing changes.
  async function paste(pasted) {
    const other = await readCode(pasted);
    if (other.name === own && pc) throw new Error("That's your own code. Send it to your friend, and paste the one they send you.");
    if (other.answerTo) {
      if (state === 'connecting') return;
      if (state !== 'invited') throw new Error('That is a reply, but there is no open invite here. Click Invite a friend to make a new one.');
      if (other.answerTo !== own) throw new Error('That is a reply to an older invite. Send your friend the code above.');
      const who = pc;
      await who.setRemoteDescription({ type: 'answer', sdp: other.sdp('active') });
      ways = other.ways;
      set('connecting');
      keepTrying(who);
      limit = setTimeout(() => { if (who === pc && state === 'connecting') { close(); set('failed', "Couldn't connect. Try again with new codes. If it keeps failing, one of your networks blocks direct connections."); } }, CONNECT_IN);
      return;
    }
    const who = start();
    set('making');
    try {
      await who.setRemoteDescription({ type: 'offer', sdp: other.sdp('actpass') });
      await who.setLocalDescription(await who.createAnswer());
      await ready(who);
      if (who !== pc) return;
      own = grab(who.localDescription.sdp, 'ice-ufrag');
      ways = other.ways;
      const reply = await makeCode(who.localDescription.sdp, other.name);
      if (state !== 'on') set('replied', reply);
      keepTrying(who);
    } catch (e) { if (who === pc) { close(); set('failed', e.message); } }
  }

  function send(m, fast = false) {
    const ch = fast ? quick : sure;
    if (state !== 'on' || ch?.readyState !== 'open' || ch.bufferedAmount > (fast ? 16000 : 200000)) return;
    ch.send(JSON.stringify(m));
  }
  // Tells the friend, and gives that a moment to get there.
  function stop() {
    send({ type: 'bye' });
    const old = pc;
    clearInterval(knock);
    clearTimeout(limit);
    pc = sure = quick = null;
    if (old) setTimeout(() => old.close(), 300);
    set('off');
  }
  window.addEventListener('pagehide', () => { send({ type: 'bye' }); });
  return { invite, paste, send, stop, get state() { return state; }, get code() { return code; }, get connection() { return pc; } };
}