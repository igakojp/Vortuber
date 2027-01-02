// WebSocket link to the local server, which passes messages between the control page and OBS overlays.
export function createLink(onMessage) {
  let ws = null;
  let open = false;
  const listeners = new Set();
  const waiting = new Map(); // type -> the newest message of it that has to arrive
  let timer = 0;
  const busy = () => !open || ws.bufferedAmount >= 64 * 1024;
  function sendWaiting() {
    timer = 0;
    if (!open) return waiting.clear(); // everything is sent again after connecting
    for (const [type, msg] of waiting) { if (busy()) break; waiting.delete(type); ws.send(JSON.stringify(msg)); }
    if (waiting.size) timer = setTimeout(sendWaiting, 50);
  }
  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { open = true; listeners.forEach((f) => f(true)); };
    ws.onclose = () => { open = false; listeners.forEach((f) => f(false)); setTimeout(connect, 1000); };
    ws.onerror = () => ws.close();
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch {} };
  }
  connect();
  return {
    // must: it can't be left out while the connection is busy, so it goes a little later then.
    send(msg, must = false) {
      if (!busy()) { waiting.delete(msg.type); ws.send(JSON.stringify(msg)); } else if (must && open) { waiting.set(msg.type, msg); timer ||= setTimeout(sendWaiting, 50); }
    },
    onStatus(f) { listeners.add(f); f(open); },
  };
}
