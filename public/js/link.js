// WebSocket link to the local server, which passes messages between the control page and OBS overlays.
export function createLink(onMessage) {
  let ws = null;
  let open = false;
  const listeners = new Set();
  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { open = true; listeners.forEach((f) => f(true)); };
    ws.onclose = () => { open = false; listeners.forEach((f) => f(false)); setTimeout(connect, 1000); };
    ws.onerror = () => ws.close();
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch {} };
  }
  connect();
  return {
    send(msg) { if (open && ws.bufferedAmount < 64 * 1024) ws.send(JSON.stringify(msg)); },
    onStatus(f) { listeners.add(f); f(open); },
  };
}
