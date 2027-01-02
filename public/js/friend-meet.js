// The way to the others in a group. Everything goes through VorTuber's own server (see the relay folder), and the
// PCs never connect to each other, so nobody in a group can see someone else's IP address. It's all encrypted with the
// group's code, so the server can't read it.
const SERVER = 'ws://153.127.20.30:8080/g/';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // none that look alike

export function newCode() {
  const out = [];
  while (out.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < 240 && out.length < 12) out.push(LETTERS[b % 30]);
  return [0, 4, 8].map((i) => out.slice(i, i + 4).join('')).join('-');
}
// Finds the code in whatever was pasted, such as the whole invite. null when there is none.
export function findCode(text) {
  const all = [...text.toUpperCase().matchAll(/(?<![A-Z0-9])([2-9A-HJKMNP-TV-Z]{4})[- ]?([2-9A-HJKMNP-TV-Z]{4})[- ]?([2-9A-HJKMNP-TV-Z]{4})(?![A-Z0-9])/g)];
  return all.length ? all.at(-1).slice(1, 4).join('-') : null;
}

const utf8 = new TextEncoder();
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

export const newPass = () => hex(crypto.getRandomValues(new Uint8Array(16)));

const LOCKED = 4001, FULL = 4002; // what the server closes the connection with when you can't get in

// onOnline(true or false): the connection to the server. onMessage gets objects that someone with the same code sent.
// pass: a secret of your own, so that the server knows you when you come back to a locked group. owner: you made the group.
// onLock({ locked, owner, limit }): from the server. limit: how many people fit in, 0 when it doesn't say. onLocked, onFull: you can't get in.
export async function createMeeting(code, { pass, owner, onMessage, onOnline, onLock, onLocked, onFull }) {
  const base = await crypto.subtle.importKey('raw', utf8.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8.encode('group meeting 1'), iterations: 300000 }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const channel = hex(bits.slice(32)); // the server only knows this one, and the code can't be found from it
  const had = new Set(); // nothing counts twice
  let ws = null, left = false, again = 0, tries = 0;
  let knowsLocks = false;
  let plain = false; // without the pass, for a server from before there were locks
  // One at a time, so everything stays in order.
  let reading = Promise.resolve(), sending = Promise.resolve();

  async function read(data) {
    if (data.length < 30 || data.length > 32768) return;
    let m;
    try { m = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)))); } catch { return; }
    if (left || !m || typeof m !== 'object' || typeof m.id !== 'string' || had.has(m.id)) return;
    had.add(m.id);
    if (had.size > 4000) had.delete(had.values().next().value);
    onMessage(m);
  }
  async function lock(m) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const inside = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8.encode(JSON.stringify({ ...m, id: hex(crypto.getRandomValues(new Uint8Array(8))) }))));
    const data = new Uint8Array(12 + inside.length);
    data.set(iv);
    data.set(inside, 12);
    return data;
  }
  const put = (data) => { if (ws?.readyState === 1) ws.send(data); };
  function connect() {
    const mine = ws = new WebSocket(SERVER + channel + (plain ? '' : `?p=${pass}`));
    mine.binaryType = 'arraybuffer';
    let open = false;
    mine.onopen = () => { open = true; tries = 0; onOnline(true); };
    mine.onmessage = (e) => { if (e.data instanceof ArrayBuffer) { const data = new Uint8Array(e.data); reading = reading.then(() => read(data)).catch(() => {}); } else if (!left) about(e.data); };
    const about = (text) => {
      if (plain) { plain = false; mine.close(); return; } // this server does know locks
      let m;
      try { m = JSON.parse(text); } catch { return; }
      knowsLocks = true;
      if (owner && m.owned === false) mine.send('{"claim":true}');
      onLock({ locked: m.locked === true, owner: m.owner === true, limit: Number.isInteger(m.limit) ? m.limit : 0 });
    };
    mine.onclose = (e) => {
      if (left) return;
      if (e.code === LOCKED || e.code === FULL) { left = true; (e.code === LOCKED ? onLocked : onFull)(); return; }
      if (open) onOnline(false); else plain = !plain;
      again = setTimeout(connect, Math.min(8000, 1000 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
    };
  }
  connect();
  return {
    // fast: can be left out when the connection can't keep up.
    send(m, fast = false) { sending = sending.then(async () => { if (fast && ws?.bufferedAmount > 40000) return; put(await lock(m)); }).catch(() => {}); },
    // Gives a function that sends m right away, for when the page closes.
    async prepare(m) { const data = await lock(m); return () => put(data); },
    setLimit(n) { if (ws?.readyState === 1) ws.send(JSON.stringify({ limit: n })); },
    setLock(on) { if (ws?.readyState === 1) ws.send(JSON.stringify({ lock: on })); },
    close() { left = true; clearTimeout(again); ws.close(); },
    leaving() { if (knowsLocks && ws?.readyState === 1) ws.send('{"leave":true}'); }, // in a locked group you're out then
  };
}