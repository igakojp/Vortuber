// Where the PCs of a group find each other. There is no server of our own: they meet on public message servers (MQTT), on a
// channel that follows from the group's code. Everything is encrypted with that code, so those servers can't read it.
// What is needed to connect goes this way. After that the PCs talk directly to each other, and only when that doesn't work
// the movement goes this way too.
// The quickest first: that's where the movement goes, when it has to.
const PLACES = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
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
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const text = (s) => { const b = utf8.encode(s); return join([b.length >> 8, b.length & 255], b); };
function packet(kind, ...parts) {
  const body = join(...parts), size = [];
  let n = body.length;
  do { size.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n);
  return join([kind, ...size], body);
}
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

// One server. It connects again by itself. -> { send, close }
function visit(url, channel, { onOpen, onData, onClose }) {
  let ws = null, ready = false, left = false, ping = 0, again = 0;
  function connect() {
    let rest = new Uint8Array(0);
    const mine = ws = new WebSocket(url, 'mqtt');
    mine.binaryType = 'arraybuffer';
    mine.onopen = () => mine.send(packet(0x10, text('MQTT'), [4, 2, 0, 60], text(hex(crypto.getRandomValues(new Uint8Array(10))))));
    mine.onmessage = (e) => {
      if (!(e.data instanceof ArrayBuffer)) return;
      rest = join(rest, new Uint8Array(e.data));
      if (rest.length > 200000) { mine.close(); return; }
      for (;;) { // a message can hold several packets, or only a part of one
        let size = 0, at = 1, more = true;
        for (; more && at < 5 && at < rest.length; at++) { size += (rest[at] & 127) * 128 ** (at - 1); more = rest[at] > 127; }
        if (more || rest.length < at + size) return;
        const kind = rest[0] >> 4, body = rest.slice(at, at + size);
        rest = rest.slice(at + size);
        if (kind === 2 && body[1] === 0) mine.send(packet(0x82, [0, 1], text(channel), [0]));
        else if (kind === 2) mine.close();
        else if (kind === 9) { ready = true; ping = setInterval(() => mine.send(packet(0xc0)), 40000); onOpen(); }
        else if (kind === 3) onData(body.slice(2 + body[0] * 256 + body[1]));
      }
    };
    mine.onclose = () => { clearInterval(ping); const was = ready; ready = false; if (was) onClose(); if (!left) again = setTimeout(connect, 5000); };
  }
  connect();
  return {
    send(data) { if (ready && ws.readyState === 1) ws.send(packet(0x30, text(channel), data)); },
    get ready() { return ready && ws.readyState === 1; },
    get busy() { return ws.bufferedAmount > 40000; },
    close() { left = true; clearTimeout(again); clearInterval(ping); ws.close(); },
  };
}

// onOpen: one more server is there. onMessage gets objects that someone with the same code sent.
export async function createMeeting(code, { onOpen, onMessage, onOnline }) {
  const base = await crypto.subtle.importKey('raw', utf8.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8.encode('group meeting 1'), iterations: 300000 }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const channel = hex(bits.slice(32));
  const had = new Set(); // every message comes in once from each server
  let online = 0;
  const echo = PLACES.map(() => null); // the last fast message that hasn't come back to us yet, for each server
  const badUntil = PLACES.map(() => 0);
  async function read(data, place) {
    if (data.length < 30 || data.length > 30000) return;
    let m;
    try { m = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)))); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.id !== 'string') return;
    if (echo[place]?.id === m.id) echo[place] = null;
    if (had.has(m.id)) return;
    had.add(m.id);
    if (had.size > 2000) had.delete(had.values().next().value);
    onMessage(m);
  }
  // One at a time, so everything stays in order.
  let reading = Promise.resolve(), sending = Promise.resolve();
  const visits = PLACES.map((url, place) => visit(url, channel, {
    onOpen() { online++; onOnline(online); onOpen(); },
    onClose() { online--; echo[place] = null; onOnline(online); },
    onData(data) { reading = reading.then(() => read(data, place)).catch(() => {}); },
  }));
  function post(m, to) {
    const id = hex(crypto.getRandomValues(new Uint8Array(8)));
    had.add(id); // our own message comes back too
    const text = utf8.encode(JSON.stringify({ ...m, id }));
    sending = sending.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = join(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text)));
      for (const v of to(id)) v.send(data);
    }).catch(() => {});
  }
  return {
    send(m) { post(m, () => visits); },
    // For a lot of messages: through one server only. theirs: the servers the others are on too.
    sendFast(m, theirs) {
      post(m, (id) => {
        const now = Date.now();
        // Every message comes back to us as well. If one doesn't, that server isn't passing them on.
        echo.forEach((e, i) => { if (e && now - e.at > 4000) { badUntil[i] = now + 10 * 60000; echo[i] = null; } });
        const good = visits.map((v, i) => i).filter((i) => visits[i].ready && theirs.includes(i));
        const i = good.find((x) => badUntil[x] < now) ?? good[0];
        if (i === undefined) return visits;
        if (visits[i].busy) return [];
        echo[i] ||= { id, at: now };
        return [visits[i]];
      });
    },
    get places() { return visits.flatMap((v, i) => (v.ready ? [i] : [])); },
    close() { for (const v of visits) v.close(); },
  };
}