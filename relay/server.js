// The server that friends' groups go through. It passes on what someone in a group sends to the others in
// it, so they never see each other's IP address. Everything is encrypted on the PCs with the group's code, so it can't be
// read here. Nothing is saved or written down, IP addresses neither.
'use strict';
const http = require('http');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8080;
const ROOM = 8; // connections in a group: 6 people, and some room for those who look if it's full
const MOST = 200; // connections in total
const PER_IP = 20;
const BIGGEST = 32 * 1024; // bytes in a message
const MESSAGES = 120, BYTES = 150 * 1024; // what one connection can send in a second
const DAY_BYTES = (Number(process.env.DAY_GB) || 100) * 1e9; // sent in a day

const rooms = new Map(); // channel -> connections
const perIp = new Map(); // address -> how many connections
let total = 0, sentToday = 0, day = 0;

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
  const channel = /^\/g\/([0-9a-f]{32})$/.exec(req.url)?.[1];
  const key = req.headers['sec-websocket-key'];
  // VorTuber's page comes from the PC itself. Other websites can't use this server.
  if (!channel || !key || !/^http:\/\/localhost:\d{1,5}$/.test(req.headers.origin || '')) return refuse(socket, '403 Forbidden');
  // Only used for counting. Behind a proxy (PROXY=1) everyone comes from the same address, and the real one is the last in this list.
  const ip = (process.env.PROXY && (req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || socket.remoteAddress;
  const room = rooms.get(channel) || new Set();
  if (total >= MOST || room.size >= ROOM || (perIp.get(ip) || 0) >= PER_IP) return refuse(socket, '503 Service Unavailable');

  const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(0);
  rooms.set(channel, room.add(socket));
  perIp.set(ip, (perIp.get(ip) || 0) + 1);
  total++;
  socket.alive = true;
  socket.once('close', () => {
    total--;
    room.delete(socket);
    if (!room.size && rooms.get(channel) === room) rooms.delete(channel);
    const left = perIp.get(ip) - 1;
    if (left) perIp.set(ip, left); else perIp.delete(ip);
  });

  const stop = (code) => { if (socket.destroyed) return; socket.end(closing(code)); setTimeout(() => socket.destroy(), 3000).unref(); };
  socket.on('end', () => socket.end());
  let buf = Buffer.alloc(0), parts = [], size = 0;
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
      if (op !== 2 && op !== 0) return stop(1003);
      parts.push(payload);
      size += len;
      if (size > BIGGEST) return stop(1009);
      if (!fin) continue;
      pass(room, socket, frame(2, Buffer.concat(parts)));
      parts = [];
      size = 0;
    }
  });
});

function refuse(socket, why) { socket.end(`HTTP/1.1 ${why}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); }

function pass(room, from, data) {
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
  for (const room of rooms.values()) for (const socket of room) socket.end(closing(1012)); // VorTuber connects again by itself
  setTimeout(() => process.exit(0), 300);
});

server.listen(PORT, '0.0.0.0', () => console.log(`Groups are running on port ${PORT}`));