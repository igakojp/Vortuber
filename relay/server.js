// The server that friends' groups go through. It passes on what someone in a group sends to the others in
// it, so they never see each other's IP address. Everything is encrypted on the PCs with the group's code, so it can't be
// read here. IP addresses are never saved or written down. The only thing that is saved: which groups have an owner, if they
// are locked, how many fit in, and who may come back while it's locked. Groups and people are only in there as checksums.
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8080;
const ROOM = 16; // connections in a group, with some room for lost ones that aren't noticed yet
const PEOPLE = 6, MOST_PEOPLE = 12; // in a group, unless its owner picks another limit, and the most they can pick
const MOST = 200; // connections in total
const PER_IP = 20;
const BIGGEST = 32 * 1024; // bytes in a message
const MESSAGES = 120, BYTES = 150 * 1024; // what one connection can send in a second
const DAY_BYTES = (Number(process.env.DAY_GB) || 100) * 1e9; // sent in a day

const rooms = new Map(); // channel -> connections
const perIp = new Map(); // address -> how many connections
let total = 0, sentToday = 0, day = 0;

// ---------- Locks ----------
// Whoever makes a group is its owner. Everyone connects with a secret of their own (?p=), and the owner's is remembered
// here. While a group is locked, only the owner and those who were in it at that moment can connect again.
const LOCKED = 4001, FULL = 4002; // what a connection is closed with when it can't get in
const KEEP = 90 * 864e5; // ms that a group nobody uses is remembered
const MOST_OWNED = 20000;
const sum = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
const FILE = process.env.STATE_DIRECTORY && path.join(process.env.STATE_DIRECTORY, 'groups.json');
let owned = new Map(); // checksum of the channel -> { owner, locked, limit, may: [checksums], at }
try { owned = new Map(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { /* nothing yet */ }
let saving = null;
function keep() {
  if (FILE) saving ||= setTimeout(writeDown, 1000);
}
function writeDown() {
  clearTimeout(saving);
  saving = null;
  try { fs.writeFileSync(`${FILE}.new`, JSON.stringify([...owned])); fs.renameSync(`${FILE}.new`, FILE); } catch (err) { console.log(`Couldn't save the locks: ${err.code}`); }
}
setInterval(() => { for (const [id, g] of owned) if (Date.now() - g.at > KEEP) { owned.delete(id); keep(); } }, 36e5).unref();

const limitOf = (g) => g?.limit || PEOPLE;
// The people in a group, without one of them. Someone who comes back doesn't count twice.
function peopleIn(room, without) {
  const known = new Set();
  let others = 0; // an older VorTuber doesn't say who it is
  for (const s of room) if (!s.destroyed && !s.writableEnded) { if (!s.who) others++; else if (s.who !== without) known.add(s.who); }
  return known.size + others;
}
const stateFor = (socket) => { const g = owned.get(socket.group); return frame(1, Buffer.from(JSON.stringify({ locked: !!g?.locked, owned: !!g, owner: !!g && g.owner === socket.who, limit: limitOf(g) }))); };
// What an app asks for about the group itself. False when it's something else.
function manage(room, socket, text) {
  let m;
  try { m = JSON.parse(text); } catch { return false; }
  const g = owned.get(socket.group);
  if (m?.claim === true) { // the app that made the group does this right away, and the first one counts
    if (!g && socket.who && owned.size < MOST_OWNED) { owned.set(socket.group, { owner: socket.who, locked: false, may: [], at: Date.now() }); keep(); }
  } else if (typeof m?.lock === 'boolean') {
    if (g && g.owner === socket.who) {
      g.locked = m.lock;
      g.may = m.lock ? [...new Set([...room].filter((s) => !s.destroyed && !s.writableEnded).map((s) => s.who).filter(Boolean))] : [];
      keep();
    }
  } else if (Number.isInteger(m?.limit)) { // nobody has to go when it gets smaller
    if (g && g.owner === socket.who) { g.limit = Math.min(MOST_PEOPLE, Math.max(2, m.limit)); keep(); }
  } else if (m?.leave === true) { // who leaves a locked group is out. Closing VorTuber or losing the connection isn't leaving.
    if (g?.may.includes(socket.who)) { g.may = g.may.filter((w) => w !== socket.who); keep(); }
    return true;
  } else return false;
  for (const s of room) if (!s.destroyed && !s.writableEnded) s.write(stateFor(s));
  return true;
}

const server = http.createServer((req, res) => {
  res.writeHead(req.url === '/' ? 200 : 404, { 'Content-Type': 'text/plain' });
  res.end(req.url === '/' ? 'VorTuber groups\n' : 'Not found\n');
});

function frame(kind, payload) {
  const n = payload.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | kind, n]);
  else { head = Buffer.alloc(4); head[0] = 0x80 | kind; head[1] = 126; head.writeUInt16BE(n, 2); }
  return Buffer.concat([head, payload]);
}
const closing = (code) => { const b = Buffer.alloc(2); b.writeUInt16BE(code); return frame(8, b); };

server.on('upgrade', (req, socket) => {
  socket.on('error', () => socket.destroy());
  const [, channel, pass] = /^\/g\/([0-9a-f]{32})(?:\?p=([0-9a-f]{32}))?$/.exec(req.url) || [];
  const key = req.headers['sec-websocket-key'];
  // VorTuber's page comes from the PC itself. Other websites can't use this server.
  if (!channel || !key || !/^http:\/\/localhost:\d{1,5}$/.test(req.headers.origin || '')) return refuse(socket, '403 Forbidden');
  // Only used for counting. Behind a proxy (PROXY=1) everyone comes from the same address, and the real one is the last in this list.
  const ip = (process.env.PROXY && (req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || socket.remoteAddress;
  const room = rooms.get(channel) || new Set();
  if (total >= MOST || room.size >= ROOM || (perIp.get(ip) || 0) >= PER_IP) return refuse(socket, '503 Service Unavailable');

  const id = sum(channel), who = pass ? sum(pass) : null;
  const known = owned.get(id);
  const closed = !!known?.locked && who !== known.owner && !known.may.includes(who);
  const full = !closed && peopleIn(room, who) >= limitOf(known) && !(known && who === known.owner); // the owner always gets in
  if ((closed || full) && !who) return refuse(socket, '503 Service Unavailable'); // an older VorTuber, which doesn't know about these

  const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(0);
  if (closed || full) { socket.resume(); socket.end(closing(closed ? LOCKED : FULL)); setTimeout(() => socket.destroy(), 3000).unref(); return; }
  socket.group = id;
  socket.who = who;
  if (known) { known.at = Date.now(); keep(); }
  rooms.set(channel, room.add(socket));
  perIp.set(ip, (perIp.get(ip) || 0) + 1);
  total++;
  socket.alive = true;
  socket.write(stateFor(socket));
  socket.once('close', () => {
    total--;
    room.delete(socket);
    if (!room.size && rooms.get(channel) === room) rooms.delete(channel);
    const left = perIp.get(ip) - 1;
    if (left) perIp.set(ip, left); else perIp.delete(ip);
  });

  const stop = (code) => { if (socket.destroyed) return; socket.end(closing(code)); setTimeout(() => socket.destroy(), 3000).unref(); };
  socket.on('end', () => socket.end());
  let buf = Buffer.alloc(0), parts = [], size = 0, isText = false;
  let messages = MESSAGES, bytes = BYTES, at = Date.now(); // what may still be sent now. It fills up again over time.
  socket.on('data', (chunk) => {
    if (socket.writableEnded) return;
    socket.alive = true;
    const now = Date.now(), s = (now - at) / 1000;
    at = now;
    messages = Math.min(MESSAGES * 3, messages + s * MESSAGES);
    bytes = Math.min(BYTES * 3, bytes + s * BYTES) - chunk.length;
    if (bytes < 0) return stop(1008);
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f, off = 2;
      if (!(buf[1] & 0x80) || len === 127) return stop(1009);
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      if (len > BIGGEST) return stop(1009);
      if (buf.length < off + 4 + len) return;
      const payload = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= buf[off + (i & 3)];
      buf = buf.subarray(off + 4 + len);
      if (--messages < 0) return stop(1008);
      if (op === 8) return stop(1000);
      if (op === 9) { if (len > 125) return stop(1002); socket.write(frame(10, payload)); continue; }
      if (op === 10) continue;
      if (op !== 2 && op !== 1 && op !== 0) return stop(1003);
      if (op) isText = op === 1;
      parts.push(payload);
      size += len;
      if (size > BIGGEST) return stop(1009);
      if (!fin) continue;
      if (!isText) passOn(room, socket, frame(2, Buffer.concat(parts)));
      else if (size > 100 || !manage(room, socket, Buffer.concat(parts).toString())) return stop(1003);
      parts = [];
      size = 0;
    }
  });
});

function refuse(socket, why) { socket.end(`HTTP/1.1 ${why}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); }

function passOn(room, from, data) {
  const today = Math.floor(Date.now() / 864e5);
  if (today !== day) { day = today; sentToday = 0; }
  for (const to of room) {
    if (to === from || to.destroyed || to.writableEnded) continue;
    if (to.writableLength > 256 * 1024) { to.destroy(); continue; } // can't keep up
    if (sentToday + data.length > DAY_BYTES) return;
    sentToday += data.length;
    to.write(data);
  }
}

// Ends connections that don't answer, and keeps the others open.
setInterval(() => {
  for (const room of rooms.values()) for (const socket of room) {
    if (!socket.alive) { socket.destroy(); continue; }
    socket.alive = false;
    socket.write(frame(9, Buffer.alloc(0)));
  }
}, 25000);

for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => {
  if (saving) writeDown();
  for (const room of rooms.values()) for (const socket of room) socket.end(closing(1012)); // VorTuber connects again by itself
  setTimeout(() => process.exit(0), 300);
});

server.listen(PORT, '0.0.0.0', () => console.log(`Groups are running on port ${PORT}`));