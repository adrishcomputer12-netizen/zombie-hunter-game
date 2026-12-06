(() => {
'use strict';
/* ============ helpers ============ */
const $ = (s) => document.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // only ever fed static, trusted SVG strings
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
  return el;
}
const store = {
  get(k, d) { try { const v = localStorage.getItem('zh.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('zh.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
  del(k) { try { localStorage.removeItem('zh.' + k); } catch (e) { /* ignore */ } },
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* ignore */ } };

/* ============ art (original, inline) ============ */
const SUIT_PATH = {
  S: 'M12 2C9 7 4 10 4 14a4 4 0 0 0 7 2.5C10.7 19 10 20.5 8.5 22h7C14 20.5 13.3 19 13 16.5A4 4 0 0 0 20 14c0-4-5-7-8-12z',
  H: 'M12 21C5 15 3 11.5 3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5c0 3-2 6.5-9 12.5z',
  D: 'M12 2l7 10-7 10-7-10z',
  C: 'M12 3a4 4 0 0 0-3.5 6A4 4 0 1 0 11 15.5C10.8 18.5 10 20.5 8.5 22h7c-1.5-1.5-2.3-3.5-2.5-6.5A4 4 0 1 0 15.5 9 4 4 0 0 0 12 3z',
};
const SUIT_NAME = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
const ICON = {
  zombie: '<svg viewBox="0 0 24 24" class="s"><path d="M12 3C7 3 4 6.5 4 11c0 2.5 1 4 2.5 5V20h3v-2h1v2h3v-2h1v2h3v-4c1.5-1 2.5-2.5 2.5-5 0-4.5-3-8-8-8z"/><circle cx="9" cy="11" r="1.8"/><circle cx="15" cy="11" r="1.8"/><path d="M12 13.5l-1 2h2z"/></svg>',
  shotgun: '<svg viewBox="0 0 24 24" class="s"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.4"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></svg>',
  vaccine: '<svg viewBox="0 0 24 24" class="s"><path d="M14 4l6 6M16 6l-9 9-1 4 4-1 9-9M12 8l4 4M3 21l3-3"/></svg>',
  human: '<svg viewBox="0 0 24 24" class="s"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
};
function avatarSvg(i, name) {
  const stroke = i < 6 ? '#ece4d6' : '#e0242f', fill = i < 6 ? '#1a1a1a' : '#3a050b';
  const shapes = ['<circle cx="20" cy="20" r="14"/>', '<polygon points="20,5 35,20 20,35 5,20"/>', '<polygon points="20,5 36,33 4,33"/>',
    '<polygon points="12,6 28,6 36,20 28,34 12,34 4,20"/>', '<rect x="7" y="7" width="26" height="26" rx="4"/>',
    '<polygon points="20,4 24,16 36,16 26,24 30,36 20,28 10,36 14,24 4,16 16,16"/>'];
  const ch = esc((name || '?').trim().charAt(0).toUpperCase());
  return `<svg viewBox="0 0 40 40"><g fill="${fill}" stroke="${stroke}" stroke-width="1.8">${shapes[i % 6]}</g><text x="20" y="25" text-anchor="middle" font-size="14" font-family="Georgia,serif" font-weight="700" fill="${stroke}" stroke="none">${ch}</text></svg>`;
}
const pv = (p) => h('div', { class: 'pv' }, h('span', { html: avatarSvg(p.avatar, p.name), style: 'display:contents' }),
  p.connected === undefined ? null : h('span', { class: 'dot' + (p.connected ? '' : ' off') }));
function cardEl(c, opts = {}) {
  const red = c.s === 'H' || c.s === 'D';
  const v = ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' })[c.v] || c.v;
  return h('div', { class: 'card' + (red ? ' red' : '') + (opts.sel ? ' sel' : '') + (opts.lock ? ' lock' : ''), onclick: opts.onclick },
    h('span', { class: 'cv' }, v), h('span', { html: `<svg class="s" viewBox="0 0 24 24"><path d="${SUIT_PATH[c.s]}"/></svg>`, style: 'display:contents' }), h('span', { class: 'cv2' }, v));
}
function specialEl(kind, label, count, sel, onclick) {
  return h('div', { class: 'card sp ' + kind + (sel ? ' sel' : ''), onclick },
    count > 1 ? h('span', { class: 'n' }, '×' + count) : null, h('span', { html: ICON[kind], style: 'display:contents' }), h('span', { class: 'lbl' }, label));
}

/* ============ sound (synthesised, no assets) ============ */
const Snd = {
  ctx: null, out: null, on: store.get('sound', true), droneNodes: null,
  unlock() {
    if (!this.ctx) {
      try { const C = window.AudioContext || window.webkitAudioContext; this.ctx = new C(); this.out = this.ctx.createGain(); this.out.gain.value = 0.7; this.out.connect(this.ctx.destination); } catch (e) { return; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.drone(this.on);
  },
  tone(f, d, type = 'sine', v = 0.2, to = null, at = 0) {
    if (!this.on || !this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t0 = c.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + d);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + d + 0.05);
  },
  noise(d, v = 0.3, f = 1200, type = 'lowpass', at = 0) {
    if (!this.on || !this.ctx) return;
    const c = this.ctx, n = Math.max(1, Math.floor(c.sampleRate * d)), buf = c.createBuffer(1, n, c.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), t0 = c.currentTime + at;
    s.buffer = buf; fl.type = type; fl.frequency.value = f;
    g.gain.setValueAtTime(v, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    s.connect(fl); fl.connect(g); g.connect(this.out); s.start(t0);
  },
  drone(on) {
    if (!this.ctx) return;
    if (on && !this.droneNodes) {
      const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(), lfo = c.createOscillator(), lg = c.createGain();
      f.type = 'lowpass'; f.frequency.value = 160; g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.05, c.currentTime + 3);
      lfo.frequency.value = 0.07; lg.gain.value = 70; lfo.connect(lg); lg.connect(f.frequency);
      const a = c.createOscillator(), b = c.createOscillator(); a.type = b.type = 'sawtooth'; a.frequency.value = 55; b.frequency.value = 55.8;
      a.connect(f); b.connect(f); f.connect(g); g.connect(this.out); a.start(); b.start(); lfo.start();
      this.droneNodes = { a, b, lfo, g };
    } else if (!on && this.droneNodes) {
      const n = this.droneNodes; this.droneNodes = null;
      n.g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.5);
      setTimeout(() => { try { n.a.stop(); n.b.stop(); n.lfo.stop(); } catch (e) { /* ignore */ } }, 700);
    }
  },
  set(on) { this.on = on; store.set('sound', on); this.drone(on); },
  heartbeat() { this.tone(60, 0.2, 'sine', 0.7, 38); this.tone(55, 0.22, 'sine', 0.55, 35, 0.24); },
  flip() { this.noise(0.15, 0.25, 3000, 'highpass'); this.tone(180, 0.14, 'triangle', 0.12, 90); },
  shot() { this.noise(0.5, 0.9, 900); this.tone(90, 0.45, 'sawtooth', 0.45, 28); },
  infect() { this.tone(300, 1, 'sawtooth', 0.16, 70); this.tone(306, 1, 'sawtooth', 0.16, 75); this.noise(0.7, 0.2, 400); },
  cure() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 'sine', 0.18, null, i * 0.11)); },
  win() { [440, 554, 659].forEach((f) => this.tone(f, 1.1, 'triangle', 0.14)); },
  lose() { this.tone(220, 1.4, 'sawtooth', 0.2, 80); this.noise(0.8, 0.2, 300); },
  tick() { this.tone(880, 0.05, 'square', 0.05); },
  msg() { this.tone(660, 0.08, 'sine', 0.08); },
};

/* ============ atmosphere ============ */
(function fog() {
  const cv = $('#fog'), g = cv.getContext('2d'); let W, H, last = 0;
  const blobs = Array.from({ length: 5 }, () => ({ x: Math.random(), y: Math.random(), r: 0.4 + Math.random() * 0.4, vx: (Math.random() - 0.5) * 0.02, vy: (Math.random() - 0.5) * 0.02, a: 0.08 + Math.random() * 0.1 }));
  const embers = Array.from({ length: 36 }, () => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.5, v: 0.01 + Math.random() * 0.03, p: Math.random() * 6 }));
  const size = () => { W = cv.width = Math.ceil(innerWidth / 2); H = cv.height = Math.ceil(innerHeight / 2); };
  addEventListener('resize', size); size();
  function frame(t) {
    requestAnimationFrame(frame);
    if (document.hidden || t - last < 33) return;
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    g.fillStyle = '#070304'; g.fillRect(0, 0, W, H);
    for (const b of blobs) {
      b.x += b.vx * dt; b.y += b.vy * dt; if (b.x < -0.2 || b.x > 1.2) b.vx *= -1; if (b.y < -0.2 || b.y > 1.2) b.vy *= -1;
      const gr = g.createRadialGradient(b.x * W, b.y * H, 0, b.x * W, b.y * H, b.r * W);
      gr.addColorStop(0, `rgba(120,10,20,${b.a})`); gr.addColorStop(1, 'rgba(120,10,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    for (const e of embers) {
      e.y -= e.v * dt; e.p += dt; if (e.y < -0.05) { e.y = 1.05; e.x = Math.random(); }
      g.fillStyle = `rgba(255,70,50,${0.25 + 0.25 * Math.sin(e.p * 2)})`; g.fillRect(e.x * W + Math.sin(e.p) * 4, e.y * H, e.s, e.s);
    }
  }
  requestAnimationFrame(frame);
})();
function flash() { const f = $('#flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
function shake() { const s = $('#screen'); s.classList.remove('shake'); void s.offsetWidth; s.classList.add('shake'); }
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 3200); }
function setNet(msg) { const n = $('#net'); if (!msg) return n.classList.add('hidden'); n.textContent = msg; n.classList.remove('hidden'); }

/* ============ networking ============ */
function base() {
  const saved = store.get('server', '');
  if (saved) return saved.replace(/\/+$/, '');
  if (window.ZH_SERVER) return String(window.ZH_SERVER).replace(/\/+$/, '');
  return location.protocol.startsWith('http') ? location.origin : '';
}
async function api(name, body, timeout = 75000) {
  if (!base()) throw Object.assign(new Error('Set the server address first.'), { status: 0 });
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(base() + '/api/' + name, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body || {}), signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Error ' + r.status), { status: r.status });
    return j;
  } catch (e) {
    if (e.status != null) throw e;
    throw Object.assign(new Error(e.name === 'AbortError' ? 'The server took too long to answer.' : 'Cannot reach the server. Check your connection.'), { status: 0 });
  } finally { clearTimeout(t); }
}
const act = (name, extra) => api(name, Object.assign({ room: session.room, token: session.token }, extra));
async function run(promise) { try { return await promise; } catch (e) { toast(e.message); vibrate(80); return null; } }

/* ============ state ============ */
let S = null, session = store.get('session', null), es = null, offset = 0, lastKey = '', prev = null;
let sel = new Set(), flags = { shotgun: false, vaccine: false, zombie: false }, selRound = -1;
let busy = '', unread = 0, chatOpen = false, seenChat = 0, tickedAt = -1;
const profile = store.get('profile', { name: '', avatar: Math.floor(Math.random() * 12) });

function setSession(s) { session = s; if (s) store.set('session', s); else store.del('session'); }
function closeES() { if (es) { es.close(); es = null; } }
function connect() {
  closeES();
  if (!session) return;
  es = new EventSource(`${base()}/events?room=${encodeURIComponent(session.room)}&token=${encodeURIComponent(session.token)}`);
  es.addEventListener('state', (e) => {
    let v; try { v = JSON.parse(e.data); } catch (err) { return; }
    offset = v.now - Date.now(); setNet(''); onState(v);
  });
  es.addEventListener('kicked', () => { closeES(); setSession(null); S = null; toast('You were removed from the room.'); render(); });
  es.onerror = () => { setNet('Reconnecting…'); if (es && es.readyState === 2) { closeES(); verify(); } };
}
async function verify() {
  if (!session) return;
  try { await act('ping'); setTimeout(connect, 1200); } catch (e) {
    if (e.status === 400 || e.status === 404) { setSession(null); S = null; setNet(''); toast('That room no longer exists.'); render(); } else setTimeout(verify, 3000);
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && session && (!es || es.readyState !== 1)) connect(); });

async function createRoom() {
  if (!saveProfile()) return;
  busy = 'create'; render();
  const r = await run(api('create', { name: profile.name, avatar: profile.avatar }));
  busy = '';
  if (r) { setSession({ room: r.room, token: r.token, id: r.id }); connect(); } else render();
}
async function joinRoom(code) {
  if (!saveProfile()) return;
  code = String(code || '').trim().toUpperCase();
  if (code.length < 4) return toast('Enter the room code.');
  busy = 'join'; render();
  const r = await run(api('join', { room: code, name: profile.name, avatar: profile.avatar }));
  busy = '';
  if (r) { setSession({ room: r.room, token: r.token, id: r.id }); connect(); } else render();
}
function saveProfile() {
  const n = ($('#name') ? $('#name').value : profile.name).replace(/\s+/g, ' ').trim();
  if (n.length < 2) { toast('Enter a name (2–14 characters).'); return false; }
  profile.name = n.slice(0, 14); store.set('profile', profile); Snd.unlock(); return true;
}
async function leave(confirmed) {
  const s = session; closeES(); setSession(null); S = null; prev = null; lastKey = ''; chatOpen = false; unread = 0; seenChat = 0; $('#chat').classList.add('hidden');
  if (s) { try { await api('leave', { room: s.room, token: s.token }, 6000); } catch (e) { /* already gone */ } }
  render();
}

/* ============ state transitions & effects ============ */
function onState(v) {
  const p = prev; S = v;
  if (v.phase === 'play' && (v.round !== selRound)) { sel = new Set(); flags = { shotgun: false, vaccine: false, zombie: false }; selRound = v.round; tickedAt = -1; }
  if (!p || p.phase !== v.phase || p.round !== v.round) {
    if (v.phase === 'reveal') { Snd.heartbeat(); setTimeout(() => Snd.flip(), 1900); setTimeout(() => Snd.heartbeat(), 3200); vibrate([60, 80, 60]); }
    if (v.phase === 'play') { Snd.flip(); vibrate(40); }
    if (v.phase === 'result' && v.me && v.me.lastResult) {
      const r = v.me.lastResult;
      if (r.infected) { Snd.infect(); flash(); shake(); vibrate([200, 80, 200, 80, 400]); }
      else if (r.eliminated) { Snd.shot(); flash(); shake(); vibrate([400]); }
      else if (r.cured) { Snd.cure(); vibrate([60, 40, 60]); }
      else if (r.hit) { Snd.shot(); vibrate([120]); }
      else if (r.outcome === 'won') { Snd.win(); }
      else if (r.outcome === 'lost') { Snd.lose(); }
    }
    if (v.phase === 'ended' && v.result) {
      const me = v.result.players.find((x) => x.id === v.meId);
      if (me && me.outcome === 'clear') Snd.win(); else { Snd.lose(); flash(); }
    }
  }
  const total = v.chat.length;
  if (p && total > seenChat) {
    const fresh = v.chat.slice(seenChat).filter((m) => m.from !== v.meId);
    if (!chatOpen && fresh.length) { unread += fresh.length; Snd.msg(); }
  }
  seenChat = total;
  prev = v;
  render(); renderChat();
}

/* countdown */
setInterval(() => {
  if (!S || !S.phaseEndsAt) return;
  const left = Math.max(0, S.phaseEndsAt - (Date.now() + offset));
  const sec = Math.ceil(left / 1000), t = $('#timer'), b = $('#tbar');
  if (t) { t.textContent = sec >= 60 ? Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') : sec + 's'; t.classList.toggle('low', S.phase === 'play' && sec <= 10); }
  if (b && S.total) b.style.transform = `scaleX(${Math.min(1, left / S.total)})`;
  if (S.phase === 'play' && sec <= 6 && sec > 0 && tickedAt !== sec) { tickedAt = sec; Snd.tick(); if (sec <= 3) vibrate(30); }
}, 250);

/* ============ rendering ============ */
const screen = $('#screen');
function mount(key, nodes) {
  const top = screen.scrollTop, same = key === lastKey;
  screen.className = 'screen' + (same ? ' noanim' : '');
  screen.replaceChildren(...nodes.filter(Boolean));
  if (same) screen.scrollTop = top; else screen.scrollTop = 0;
  lastKey = key;
  const fab = $('#fab');
  if (fab) fab.classList.toggle('hidden', !S || chatOpen);
}
function render() {
  ensureFab();
  if (!S) return session ? mount('connecting', [h('div', { class: 'reveal' }, h('div', { class: 'logo' }, 'Zombie', h('em', null, 'Hunt')), h('div', { class: 'rv-hint' }, 'Reconnecting to the table…'))]) : renderHome();
  S.total = S.phase === 'play' ? S.settings.playSeconds * 1000 : S.phase === 'reveal' ? 9000 : S.phase === 'result' ? 7000 : 0;
  ({ lobby: renderLobby, reveal: renderReveal, play: renderRound, result: renderRound, ended: renderEnd })[S.phase](S);
}
function ensureFab() {
  if ($('#fab')) return;
  document.body.append(h('button', { id: 'fab', class: 'fab hidden', 'aria-label': 'Open table talk', onclick: openChat }, h('span', { html: ICON.chat, style: 'display:contents' }), h('i', { id: 'fab-n', class: 'hidden' }, '0')));
}
function renderFab() { const n = $('#fab-n'); if (n) { n.textContent = unread; n.classList.toggle('hidden', !unread); } }

function renderHome() {
  const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
  const hasServer = !!base();
  mount('home', [
    h('div', null, h('h1', { class: 'logo' }, 'Zombie', h('em', null, 'Hunt')), h('div', { class: 'tag' }, 'TRUST NO ONE · SPREAD OR SURVIVE')),
    h('div', { class: 'panel' },
      h('label', { class: 'f', for: 'name' }, 'Your name'),
      h('input', { id: 'name', class: 'input', maxlength: 14, value: profile.name, placeholder: 'Survivor', autocomplete: 'off' }),
      h('div', { class: 'gap' }),
      h('label', { class: 'f' }, 'Sigil'),
      h('div', { class: 'avatars' }, Array.from({ length: 12 }, (_, i) => h('button', { class: 'av' + (profile.avatar === i ? ' sel' : ''), 'aria-label': 'Sigil ' + (i + 1),
        onclick: () => { profile.avatar = i; profile.name = ($('#name').value || '').slice(0, 14); store.set('profile', profile); renderHome(); }, html: avatarSvg(i, profile.name || '?') })))),
    h('div', { class: 'panel' },
      h('button', { class: 'btn', disabled: !!busy || !hasServer, onclick: createRoom }, busy === 'create' ? 'Opening the room…' : 'Create room'),
      h('div', { class: 'gap' }),
      h('label', { class: 'f', for: 'code' }, 'Or join with a code'),
      h('div', { class: 'row' }, h('input', { id: 'code', class: 'input code-in', maxlength: 5, value: urlRoom, placeholder: '•••••', autocapitalize: 'characters', autocomplete: 'off' }),
        h('button', { class: 'btn', disabled: !!busy || !hasServer, onclick: () => joinRoom($('#code').value) }, busy === 'join' ? 'Joining…' : 'Join'))),
    busy ? h('p', { class: 'fine', style: 'margin-top:0' }, 'The free server may need up to a minute to wake up on the first request.') : null,
    h('div', { class: 'row' }, h('button', { class: 'link', onclick: showRules }, 'How to play'), h('button', { class: 'link', onclick: showSettings }, hasServer ? 'Settings' : 'Set server')),
    h('div', { class: 'fine' }, 'Unofficial fan project inspired by the “Zombie Hunt” game in Alice in Borderland. All art and sound are original.'),
  ]);
  if (!hasServer) setTimeout(showSettings, 300);
}

function renderLobby(v) {
  const me = v.players.find((p) => p.id === v.meId), host = me && me.host, n = v.players.length, st = v.settings, rs = st.resolved;
  const stepper = (label, sub, val, dn, up, auto) => h('div', { class: 'stepper' }, h('div', null, h('b', null, label), h('small', null, sub)),
    h('div', { class: 'ctl' }, auto ? h('button', { class: 'auto' + (auto.on ? ' on' : ''), onclick: auto.fn }, 'AUTO') : null,
      h('button', { disabled: !host, onclick: dn }, '−'), h('span', null, val), h('button', { disabled: !host, onclick: up }, '+')));
  const set = (s) => run(act('settings', { settings: s }));
  mount('lobby', [
    h('div', { class: 'top' }, h('div', { class: 'pill' }, 'Lobby · ', h('b', null, n + '/' + v.limits.max)), h('button', { class: 'link', onclick: showMenu }, 'Menu')),
    h('div', { class: 'panel' }, h('h3', null, 'Room code'), h('div', { class: 'roomcode' }, v.code), h('div', { class: 'gap' }), h('button', { class: 'btn ghost', onclick: invite }, 'Invite friends')),
    h('div', { class: 'panel' }, h('h3', null, 'Players'), h('div', { class: 'plist' }, v.players.map((p) => h('div', { class: 'pl' + (p.id === v.meId ? ' me' : '') }, pv(p), h('span', { class: 'nm' }, p.name + (p.id === v.meId ? ' (you)' : '')), p.host ? h('span', { class: 'badge' }, 'HOST') : null,
      host && !p.host ? h('button', { class: 'x', 'aria-label': 'Remove ' + p.name, onclick: () => run(act('kick', { target: p.id })) }, '×') : null)))),
    h('div', { class: 'panel' }, h('h3', null, host ? 'Host controls' : 'Match settings'),
      stepper('Rounds', 'The show uses 20', st.rounds, () => set({ rounds: st.rounds - 1 }), () => set({ rounds: st.rounds + 1 })),
      stepper('Round timer', 'Seconds to choose cards', st.playSeconds + 's', () => set({ playSeconds: st.playSeconds - 5 }), () => set({ playSeconds: st.playSeconds + 5 })),
      stepper('Zombies', 'Secret, random', st.zombies == null ? 'Auto ' + rs.zombies : st.zombies,
        () => set({ zombies: (st.zombies == null ? rs.zombies : st.zombies) - 1 }), () => set({ zombies: (st.zombies == null ? rs.zombies : st.zombies) + 1 }), { on: st.zombies == null, fn: () => set({ zombies: null }) }),
      stepper('Vaccines', 'Handed out at random', st.vaccines == null ? 'Auto ' + rs.vaccines : st.vaccines,
        () => set({ vaccines: (st.vaccines == null ? rs.vaccines : st.vaccines) - 1 }), () => set({ vaccines: (st.vaccines == null ? rs.vaccines : st.vaccines) + 1 }), { on: st.vaccines == null, fn: () => set({ vaccines: null }) })),
    host ? h('button', { class: 'btn', disabled: n < v.limits.min, onclick: () => { Snd.unlock(); run(act('start')); } }, n < v.limits.min ? `Need ${v.limits.min - n} more player${v.limits.min - n > 1 ? 's' : ''}` : 'Begin the game')
      : h('div', { class: 'tag' }, 'Waiting for the host to begin…'),
    h('div', { class: 'row' }, h('button', { class: 'link', onclick: showRules }, 'How to play'), h('button', { class: 'link', onclick: () => leave() }, 'Leave room')),
  ]);
}

function renderReveal(v) {
  const m = v.me, z = m.role === 'zombie';
  mount('reveal:' + v.round, [
    h('div', { class: 'reveal' },
      h('div', { class: 'rv-hint' }, 'Your fate is dealt'),
      h('div', { class: 'flip' }, h('div', { class: 'in' },
        h('div', { class: 'face f' }),
        h('div', { class: 'face b ' + (z ? 'zombie' : 'human') }, h('span', { html: ICON[z ? 'zombie' : 'human'], style: 'display:contents' }), h('h2', null, z ? 'Zombie' : 'Civilian'), h('p', null, z ? 'You carry the infection.' : 'You are still human.')))),
      h('div', { class: 'rv-text' }, z ? 'Infect the others without being found out. A shotgun in the wrong hands ends you.' : 'Survive 20 rounds on the winning side. Shoot the infected, cure them, or join them — you decide.'),
      h('div', { class: 'chips rv-text' }, h('span', { class: 'chip on' }, `${SUIT_NAME[m.suit]} ×${m.hand.length}`), h('span', { class: 'chip on' }, 'Shotgun ×1'), m.vaccines ? h('span', { class: 'chip on' }, 'Vaccine ×' + m.vaccines) : h('span', { class: 'chip' }, 'No vaccine'),),
      h('div', { class: 'timer', id: 'timer' }, ''))]);
}

function topBar(v) {
  const alive = v.players.filter((p) => p.alive).length;
  return [h('div', { class: 'top' }, h('div', { class: 'pill' }, 'Round ', h('b', null, v.round + '/' + v.maxRounds)),
    h('div', { class: 'timer', id: 'timer' }, ''), h('div', { class: 'pill' }, h('b', null, alive), ' alive'), h('button', { class: 'link', onclick: showMenu }, 'Menu')),
  h('div', { class: 'bar' }, h('i', { id: 'tbar' }))];
}
function peekBar(m) {
  const r = h('span', { class: 'r hid' }, 'Zombie'), hint = h('small', null, 'Hold to peek');
  const show = () => { r.textContent = m.role === 'zombie' ? 'Zombie' : 'Civilian'; r.className = 'r ' + m.role; hint.textContent = 'Your secret role'; };
  const hide = () => { r.textContent = 'Hidden'; r.className = 'r hid'; hint.textContent = 'Hold to peek'; };
  hide();
  const el = h('div', { class: 'peek', role: 'button', 'aria-label': 'Hold to see your secret role' }, h('div', null, hint, h('div', null, r)),
    h('div', { class: 'chips', style: 'justify-content:flex-end' }, h('span', { class: 'chip' + (m.shotgun ? ' on' : '') }, 'Shotgun'), h('span', { class: 'chip' + (m.vaccines ? ' on' : '') }, 'Vaccine ' + m.vaccines)));
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); show(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, hide));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}
function tableEl(v) {
  const foe = v.me && v.me.opponent;
  return h('div', { class: 'table' }, v.players.map((p) => h('div', { class: 'seat' + (p.alive ? '' : ' dead') + (p.id === v.meId ? ' me' : '') + (p.id === foe && v.phase === 'play' ? ' foe' : '') }, pv(p),
    h('div', { style: 'min-width:0' }, h('div', { class: 'nm' }, p.name), h('small', null, !p.alive ? (p.elim === 'shotgun' ? 'Shot' : 'Out of cards') : p.cards + ' cards' + (p.opponent ? ' · duel' : ''))),
    v.phase === 'play' && p.locked ? h('span', { class: 'lk' }, '✓') : null)));
}
function feedEl(v) { return h('div', { class: 'panel' }, h('h3', null, 'The table'), h('div', { class: 'feed' }, v.feed.slice(-8).reverse().map((f) => h('div', { class: f.kind }, f.text)))); }

function renderRound(v) {
  const m = v.me, opp = m.opponent ? v.players.find((p) => p.id === m.opponent) : null, nodes = [...topBar(v)];
  if (!m.alive) nodes.push(h('div', { class: 'dead-banner' }, m.elimReason === 'shotgun' ? 'You were shot' : 'You ran out of cards'), h('p', { class: 'tag', style: 'margin-top:-6px' }, 'Game over. Watch how it ends.'));
  else nodes.push(peekBar(m));
  if (v.phase === 'play' && m.alive) {
    if (m.bye || !opp) nodes.push(h('div', { class: 'duel' }, h('small', null, 'This round'), h('div', { class: 'vs' }, 'You have a bye'), h('p', { class: 'tag', style: 'margin:8px 0 0' }, 'Sit out. Talk, bargain, watch.')));
    else {
      nodes.push(h('div', { class: 'duel' }, h('small', null, 'Your duel'), h('div', { class: 'vs' }, pv({ avatar: S.players.find((p) => p.id === v.meId).avatar, name: profile.name }), h('i', null, 'VS'), pv(opp), h('span', null, opp.name))));
      const locked = m.submission;
      const chosen = locked ? new Set(m.submission.cards) : sel, fl = locked ? m.submission : flags;
      nodes.push(h('div', { class: 'hand deal' }, m.hand.map((c) => cardEl(c, { sel: chosen.has(c.id), lock: !!locked, onclick: () => pickCard(c) }))));
      const sp = [];
      if (m.role === 'zombie') sp.push(specialEl('zombie', 'Zombie', 0, fl.zombie, locked ? null : () => { flags.zombie = !flags.zombie; Snd.flip(); render(); }));
      if (m.shotgun) sp.push(specialEl('shotgun', 'Shotgun', 0, fl.shotgun, locked ? null : () => { flags.shotgun = !flags.shotgun; Snd.flip(); render(); }));
      if (m.vaccines) sp.push(specialEl('vaccine', 'Vaccine', m.vaccines, fl.vaccine, locked ? null : () => { flags.vaccine = !flags.vaccine; Snd.flip(); render(); }));
      nodes.push(h('div', { class: 'specials' }, sp));
      const sum = m.hand.filter((c) => sel.has(c.id)).reduce((t, c) => t + c.v, 0);
      nodes.push(locked ? h('div', { class: 'tag' }, 'Locked in. Waiting for the others…')
        : h('button', { class: 'btn', disabled: !sel.size && !flags.zombie, onclick: lockIn }, flags.zombie ? 'Lock in · Zombie card' : sel.size ? `Lock in · total ${sum}` : 'Choose cards'));
      nodes.push(h('div', { class: 'gap' }));
    }
  }
  if (v.phase === 'result') {
    const r = m.lastResult;
    if (r) {
      const title = { won: 'Victory', lost: 'Defeat', tie: 'Draw', shot: 'Shot dead', ended: 'Duel cut short', bye: 'Bye' }[r.outcome] || 'Round over';
      nodes.push(h('div', { class: 'res' }, h('h2', { class: r.outcome }, title),
        r.opponent ? h('div', { class: 'tag', style: 'margin:0' }, `You ${r.mySum == null ? '—' : r.mySum === 'Z' ? 'ZOMBIE' : r.mySum}  ·  ${r.opponent.name} ${r.theirSum == null ? '—' : r.theirSum === 'Z' ? 'ZOMBIE' : r.theirSum}`) : null,
        h('ul', null, r.notes.map((t) => h('li', null, t)))));
    }
  }
  nodes.push(tableEl(v), feedEl(v));
  mount(v.phase + ':' + v.round + (m.alive ? '' : ':dead'), nodes);
  renderFab();
}
function pickCard(c) {
  if (!S || S.phase !== 'play' || S.me.submission) return;
  Snd.flip();
  const hand = S.me.hand;
  if (sel.has(c.id)) sel.delete(c.id);
  else {
    const other = [...sel].some((id) => (hand.find((x) => x.id === id) || {}).s !== c.s);
    if (other) sel = new Set();
    if (sel.size >= S.limits.maxCards) { toast(`At most ${S.limits.maxCards} cards per duel.`); return; }
    sel.add(c.id);
  }
  render();
}
async function lockIn() {
  const r = await run(act('submit', { cards: [...sel], shotgun: flags.shotgun, vaccine: flags.vaccine, zombie: flags.zombie }));
  if (r) { Snd.heartbeat(); vibrate(40); }
}

function renderEnd(v) {
  const res = v.result, me = res.players.find((p) => p.id === v.meId), clear = me && me.outcome === 'clear', draw = res.winner === 'draw';
  const host = v.players.find((p) => p.id === v.meId).host;
  mount('ended', [
    h('h1', { class: 'end-t ' + (clear ? 'clear' : 'over') }, draw ? 'Stalemate' : clear ? 'Game clear' : 'Game over'),
    h('div', { class: 'end-s' }, res.reason + ' ' + (draw ? 'Humans and zombies finished level.' : `The ${res.winner} win, ${res.counts[res.winner]} to ${res.counts[res.winner === 'humans' ? 'zombies' : 'humans']}.`)),
    h('div', { class: 'panel' }, h('h3', null, 'The truth'), res.players.slice().sort((a, b) => (a.outcome === b.outcome ? 0 : a.outcome === 'clear' ? -1 : 1)).map((p) =>
      h('div', { class: 'rr ' + p.outcome }, pv(p), h('div', { class: 'nm' }, h('b', null, p.name + (p.id === v.meId ? ' (you)' : '')), h('small', null, p.reason + (p.startRole === 'zombie' ? ' · started infected' : ''))),
        h('span', { class: 'tg' + (p.role === 'zombie' ? ' z' : '') }, p.role === 'zombie' ? 'Zombie' : 'Human')))),
    host ? h('button', { class: 'btn', onclick: () => run(act('restart')) }, 'Play again') : h('div', { class: 'tag' }, 'Waiting for the host to start another match…'),
    h('div', { class: 'gap' }), h('button', { class: 'btn ghost', onclick: () => leave() }, 'Leave room'),
  ]);
}

/* ============ chat ============ */
function openChat() { chatOpen = true; unread = 0; $('#chat').classList.remove('hidden'); $('#fab').classList.add('hidden'); renderChat(); renderFab(); }
function closeChat() { chatOpen = false; $('#chat').classList.add('hidden'); if (S) $('#fab').classList.remove('hidden'); }
function renderChat() {
  renderFab();
  if (!chatOpen || !S) return;
  const log = $('#chat-log'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  log.replaceChildren(...S.chat.map((m) => h('div', { class: 'msg' + (m.from === S.meId ? ' me' : '') },
    h('b', null, m.fromName), m.to ? h('span', { class: 'w' }, m.from === S.meId ? ` → ${m.toName} (whisper)` : ' (whispers to you)') : null, ': ', m.text)));
  if (!S.chat.length) log.append(h('div', { class: 'msg sys' }, 'Nobody has spoken. Whisper to one player, or speak to everyone.'));
  if (atEnd) log.scrollTop = log.scrollHeight;
  const to = $('#chat-to'), cur = to.value;
  to.replaceChildren(h('option', { value: '' }, 'Everyone'), ...S.players.filter((p) => p.id !== S.meId && (p.alive || S.phase === 'lobby' || S.phase === 'ended')).map((p) => h('option', { value: p.id }, '→ ' + p.name)));
  if ([...to.options].some((o) => o.value === cur)) to.value = cur;
}
$('#chat-close').addEventListener('click', closeChat);
$('#chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const i = $('#chat-input'), text = i.value.trim();
  if (!text || !session) return;
  i.value = '';
  const r = await run(act('chat', { text, to: $('#chat-to').value || null }));
  if (!r) i.value = text;
});

/* ============ sheets ============ */
function showModal(...kids) {
  const m = $('#modal'); m.replaceChildren(h('div', { class: 'sheet' }, ...kids)); m.classList.remove('hidden');
  m.onclick = (e) => { if (e.target === m) closeModal(); };
}
function closeModal() { $('#modal').classList.add('hidden'); }
function showRules() {
  showModal(h('h2', null, 'How to play'),
    h('p', null, 'Everyone is dealt seven number cards of one suit and a Shotgun. A few players are secretly infected. Some people hold a Vaccine.'),
    h('h4', null, 'Each round'), h('ul', null,
      h('li', null, 'You are paired for a one-on-one duel. If the count is odd, one player gets a bye.'),
      h('li', null, 'Pick up to 3 cards of the same suit. The higher total wins and takes one random card from the loser.'),
      h('li', null, 'Run out of number cards and you are eliminated.')),
    h('h4', null, 'Special cards'), h('ul', null,
      h('li', null, 'Zombie card (infected only): beats everything. The loser becomes infected.'),
      h('li', null, 'Shotgun: kills a zombie opponent. Does nothing to a human. One use.'),
      h('li', null, 'Vaccine: cures a zombie opponent. Cannot be used on yourself. One use.')),
    h('h4', null, 'Winning'), h('p', null, 'After the last round, whichever side has more players alive — humans or zombies — clears the game. The other side is out.'),
    h('div', { class: 'note' }, 'Adapted for phones. In the show, players walk to tables and choose their opponents. Here pairings are random and both cards are revealed together. Ties (nothing happens), the 3-card limit, and ending early when one side is wiped out are this app’s own choices.'),
    h('div', { class: 'gap' }), h('button', { class: 'btn', onclick: closeModal }, 'Close'));
}
function showSettings() {
  const inp = h('input', { class: 'input', value: store.get('server', '') || window.ZH_SERVER || (location.protocol.startsWith('http') ? location.origin : ''), placeholder: 'https://your-server.onrender.com', autocapitalize: 'none', autocomplete: 'off' });
  showModal(h('h2', null, 'Settings'),
    h('label', { class: 'f' }, 'Server address'), inp, h('div', { class: 'gap' }),
    h('button', { class: 'btn', onclick: () => { let u = inp.value.trim().replace(/\/+$/, ''); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u; if (u) store.set('server', u); else store.del('server'); closeModal(); toast('Server saved.'); renderHome(); } }, 'Save server'),
    h('div', { class: 'gap' }),
    h('button', { class: 'btn ghost', onclick: () => { Snd.unlock(); Snd.set(!Snd.on); showSettings(); } }, 'Sound: ' + (Snd.on ? 'on' : 'off')),
    h('div', { class: 'gap' }), h('button', { class: 'btn ghost', onclick: closeModal }, 'Close'));
}
function showMenu() {
  showModal(h('h2', null, 'Menu'),
    h('button', { class: 'btn ghost', onclick: () => { closeModal(); showRules(); } }, 'How to play'), h('div', { class: 'gap' }),
    h('button', { class: 'btn ghost', onclick: () => { Snd.unlock(); Snd.set(!Snd.on); showMenu(); } }, 'Sound: ' + (Snd.on ? 'on' : 'off')), h('div', { class: 'gap' }),
    h('button', { class: 'btn', onclick: () => { closeModal(); leave(); } }, S && S.phase !== 'lobby' && S.phase !== 'ended' ? 'Abandon match' : 'Leave room'), h('div', { class: 'gap' }),
    h('button', { class: 'btn ghost', onclick: closeModal }, 'Close'));
}
async function invite() {
  const link = base() ? `${base()}/?room=${S.code}` : '';
  const text = `Join my Zombie Hunt room. Code: ${S.code}${link ? '\n' + link : ''}`;
  try {
    if (window.AndroidBridge && window.AndroidBridge.share) return window.AndroidBridge.share(text);
    if (navigator.share) return await navigator.share({ title: 'Zombie Hunt', text });
    await navigator.clipboard.writeText(text); toast('Invite copied.');
  } catch (e) { if (e && e.name !== 'AbortError') toast('Room code: ' + S.code); }
}

/* Android back button hook (called by the native wrapper) */
window.__zhBack = () => {
  if (!$('#modal').classList.contains('hidden')) { closeModal(); return true; }
  if (chatOpen) { closeChat(); return true; }
  if (S) { showMenu(); return true; }
  return false;
};

/* ============ boot ============ */
document.addEventListener('pointerdown', () => Snd.unlock(), { once: true });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
if (session) connect();
})();
