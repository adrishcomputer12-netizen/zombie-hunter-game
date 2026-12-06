'use strict';
/**
 * Zombie Hunt server — zero dependencies.
 *  - GET  /events?room=CODE&token=TOKEN   Server-Sent Events stream of per-player state
 *  - POST /api/<action>                   create | join | leave | settings | kick | start | submit | chat | restart | ping
 *  - GET  /*                              serves the web client (also installable as a PWA)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Hub, GameError } = require('./game');

const PORT = process.env.PORT || 8080;
const CLIENT_DIR = __dirname;
const PUBLIC = new Set(['index.html','app.js','style.css','sw.js','config.js','manifest.webmanifest','icon-192.png','icon-512.png']);
const hub = new Hub();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

// crude per-IP rate limit
const hits = new Map();
setInterval(() => hits.clear(), 10000).unref();
function limited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const n = (hits.get(ip) || 0) + 1;
  hits.set(ip, n);
  return n > 150;
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 4096) { reject(new GameError('Request too large.')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new GameError('Bad request.')); } });
    req.on('error', reject);
  });
}

const actions = {
  create: (b) => { const { room, player } = hub.createRoom(b.name, b.avatar); return { room: room.code, token: player.token, id: player.id }; },
  join: (b) => { const { room, player } = hub.joinRoom(b.room, b.name, b.avatar); return { room: room.code, token: player.token, id: player.id }; },
  ping: (b) => { hub.auth(b.room, b.token); return { ok: true }; },
  leave: (b) => { hub.leave(b.room, b.token); return { ok: true }; },
  settings: (b) => { hub.updateSettings(b.room, b.token, b.settings); return { ok: true }; },
  kick: (b) => { hub.kick(b.room, b.token, b.target); return { ok: true }; },
  start: (b) => { hub.start(b.room, b.token); return { ok: true }; },
  submit: (b) => { hub.submit(b.room, b.token, b); return { ok: true }; },
  chat: (b) => { hub.chat(b.room, b.token, b.text, b.to); return { ok: true }; },
  restart: (b) => { hub.restart(b.room, b.token); return { ok: true }; },
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  rel = rel.replace(/^\/+/, '');
  if (!PUBLIC.has(rel)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  const file = path.join(CLIENT_DIR, rel);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || file.endsWith('sw.js') || file.endsWith('config.js') ? 'no-cache' : 'public, max-age=3600', ...CORS });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    if (url.pathname === '/health') return json(res, 200, { ok: true, rooms: hub.rooms.size });

    if (url.pathname === '/events' && req.method === 'GET') {
      if (limited(req)) return json(res, 429, { error: 'Too many requests.' });
      let ctx;
      try { ctx = hub.auth(url.searchParams.get('room'), url.searchParams.get('token')); } catch (e) {
        if (e instanceof GameError) return json(res, 404, { error: e.message });
        throw e;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive', 'X-Accel-Buffering': 'no', ...CORS,
      });
      res.write('retry: 2000\n\n');
      const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      const hb = setInterval(() => res.write(': hb\n\n'), 20000);
      const { room, player } = hub.attach(ctx.room.code, player_token(url), send);
      req.on('close', () => { clearInterval(hb); hub.detach(room, player, send); });
      return;
    }

    if (url.pathname.startsWith('/api/') && req.method === 'POST') {
      if (limited(req)) return json(res, 429, { error: 'Too many requests.' });
      const name = url.pathname.slice(5);
      const fn = Object.prototype.hasOwnProperty.call(actions, name) ? actions[name] : null;
      if (!fn) return json(res, 404, { error: 'Unknown action.' });
      const body = await readBody(req);
      return json(res, 200, fn(body));
    }

    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
    res.writeHead(405); res.end();
  } catch (e) {
    if (e instanceof GameError) return json(res, 400, { error: e.message });
    console.error(e);
    try { json(res, 500, { error: 'Server error.' }); } catch (_) { /* socket closed */ }
  }
});

function player_token(url) { return url.searchParams.get('token'); }

server.keepAliveTimeout = 65000;
if (require.main === module) {
  server.listen(PORT, () => console.log(`Zombie Hunt server listening on :${PORT}`));
}
module.exports = { server, hub };
