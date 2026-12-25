// Muckline — links two devices for a race.
// Each side keeps sending one small "state" object that is always complete, so lost or
// late messages never matter. Two ways to carry it:
//   - on a normal web page: WebRTC, device to device (PeerJS server only introduces them)
//   - inside a Claude artifact: the artifact's own live room
const LETTERS = 'BCDFGHJKMNPQRSTVWXZ';
export const CODE_LEN = 4;
export const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LEN);
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(CODE_LEN)), n => LETTERS[n % LETTERS.length]).join('');
const wait = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));

const MSG = {
  none: 'No game with that code. Check the code, and keep the other device on its code screen.',
  full: 'That game already has two riders.',
  reach: 'Could not reach the connection service. Check that this device is online, then try again.',
  direct: 'Found the game but could not connect. Put both devices on the same Wi-Fi and try again.',
  room: 'This page can’t link devices here. Open the game signed in to Claude on both devices.',
};

// cb: { getState(), onCode(code), onJoined(), onState(state), onLeft(), onFail(message) }
// role: 'host' (code is ignored) or 'guest'. Returns { close() }.
export function openLink(role, code, cb) {
  const L = { closed: false, joined: false, cleanup: [] };
  const link = {
    close() { if (L.closed) return; L.closed = true; for (const f of L.cleanup.splice(0)) { try { f(); } catch (e) { /* already gone */ } } },
  };
  L.fail = m => { if (L.closed) return; link.close(); cb.onFail(m); };
  L.join = () => { if (!L.closed && !L.joined) { L.joined = true; cb.onJoined(); } };
  L.left = () => { if (!L.closed && L.joined) { L.joined = false; if (role === 'guest') link.close(); cb.onLeft(); } };
  const inArtifact = !!(window.claude && window.claude.use);
  (inArtifact ? viaRoom : viaPeer)(L, role, code, cb).catch(() => L.fail(inArtifact ? MSG.room : MSG.reach));
  return link;
}

function pump(L, cb, every, send) {     // send on change, plus a slow heartbeat
  let lastJson = '', lastAt = 0;
  const id = setInterval(() => {
    const s = cb.getState(), j = JSON.stringify(s), now = performance.now();
    if (j === lastJson && now - lastAt < 700) return;
    const changed = j !== lastJson; lastJson = j; lastAt = now;
    send(s, changed);
  }, every);
  L.cleanup.push(() => clearInterval(id));
}

// ------------------------------------------------------------ web page: WebRTC
let peerLib = null;
function loadPeer() {
  return peerLib || (peerLib = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('./lib/peerjs.min.js', import.meta.url).href;
    s.onload = () => ok(window.Peer); s.onerror = () => { peerLib = null; s.remove(); no(new Error('peerjs')); };
    document.head.append(s);
  }));
}
async function viaPeer(L, role, code, cb) {
  const Peer = await loadPeer();
  if (L.closed) return;
  const opts = window.__mlPeerOpts || {}, idOf = c => 'muckline-ride-' + c.toLowerCase();
  let conn = null, seq = 0, seen = -1, heard = 0, tries = 0, peer = null;
  const drop = c => { if (c !== conn) return; conn = null; try { c.close(); } catch (e) { /* closed */ } L.left(); };
  const use = c => {
    c.on('data', d => {
      if (c !== conn || !d || typeof d !== 'object' || !(d.q > seen)) return;
      if (d.full) { L.fail(MSG.full); return; }
      seen = d.q; heard = performance.now(); L.join(); cb.onState(d.s);
    });
    c.on('close', () => drop(c)); c.on('error', () => drop(c));
  };
  const start = () => {
    if (role === 'host') code = newCode();
    const p = peer = role === 'host' ? new Peer(idOf(code), opts) : new Peer(opts);
    p.on('open', () => {
      if (L.closed || p !== peer) return;
      if (role === 'host') { cb.onCode(code); return; }
      if (conn) return;
      conn = p.connect(idOf(code), { reliable: false, serialization: 'json' });
      use(conn);
      setTimeout(() => { if (!L.joined) L.fail(MSG.direct); }, 20000);
    });
    p.on('connection', c => {
      if (conn) { c.on('open', () => { c.send({ q: 0, full: 1 }); setTimeout(() => c.close(), 800); }); return; }
      conn = c; seen = -1; heard = performance.now(); use(c);
    });
    p.on('disconnected', () => { if (!L.closed && !p.destroyed) setTimeout(() => { if (!L.closed && !p.destroyed && p.disconnected) p.reconnect(); }, 2000); });
    p.on('error', e => {
      if (L.closed || p !== peer) return;
      if (e.type === 'unavailable-id' && role === 'host' && tries++ < 5) { p.destroy(); start(); }
      else if (e.type === 'peer-unavailable') L.fail(MSG.none);
      else if (!L.joined && ['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible', 'ssl-unavailable'].includes(e.type)) L.fail(MSG.reach);
    });
  };
  start();
  L.cleanup.push(() => peer.destroy());
  pump(L, cb, 33, s => { if (conn && conn.open && (!conn.dataChannel || conn.dataChannel.bufferedAmount < 16000)) conn.send({ q: ++seq, s }); });
  const alive = setInterval(() => { if (conn && performance.now() - heard > 15000 && (L.joined || role === 'host')) drop(conn); }, 1000);
  L.cleanup.push(() => clearInterval(alive));
}

// ------------------------------------------------------------ Claude artifact: live room
async function viaRoom(L, role, code, cb) {
  const room = await Promise.race([window.claude.use('room'), wait(25000, null)]);
  if (L.closed) return;
  if (!room) throw new Error('no room');
  if (role === 'host') code = newCode();
  const r = await room.join('muck-' + code.toLowerCase());
  if (L.closed) { r.leave(); return; }
  L.cleanup.push(() => r.leave().catch(() => {}));
  let other = null, last = null, goneT = 0;
  const gone = () => { if (goneT) return; goneT = setTimeout(() => { goneT = 0; other = null; last = null; if (role === 'host') r.presence({ w: null }).catch(() => {}); L.left(); }, 4000); };
  L.cleanup.push(() => clearTimeout(goneT));
  const check = peers => {
    if (L.closed) return;
    const me = peers.find(p => p.sameTab), others = peers.filter(p => !p.sameTab && p.kind === 'viewer');
    if (!me) return;
    let o = other && others.find(p => p.peer === other);
    if (role === 'host') {
      if (!other && (o = others.find(p => p.presence.r === 'g'))) { other = o.peer; r.presence({ w: other }).catch(() => {}); }
    } else if (!other) {
      const h = others.find(p => p.presence.r === 'h');
      if (h && h.presence.w === me.peer) { o = h; other = h.peer; }
      else if (h && h.presence.w) { L.fail(MSG.full); return; }
    }
    if (!other) return;
    if (!o || (role === 'guest' && o.presence.w !== me.peer)) { gone(); return; }
    clearTimeout(goneT); goneT = 0;
    L.join();
    if (o.presence.s && o.presence.s !== last) { last = o.presence.s; cb.onState(last); }
  };
  L.cleanup.push(r.onPeers(c => check(c.peers), () => { if (L.joined) L.left(); else L.fail(MSG.room); }));
  await r.presence({ r: role === 'host' ? 'h' : 'g' });
  if (role === 'host') cb.onCode(code);
  else { const t = setTimeout(() => { if (!L.joined) L.fail(MSG.none); }, 12000); L.cleanup.push(() => clearTimeout(t)); }
  pump(L, cb, 60, (s, changed) => { if (changed) r.presence({ s }).catch(() => {}); });
}
