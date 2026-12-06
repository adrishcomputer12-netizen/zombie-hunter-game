'use strict';
/**
 * Zombie Hunt — authoritative rules engine.
 * All validation and all secret information live here. Clients only ever
 * receive a per-player "view" that omits other players' hidden data.
 */
const crypto = require('crypto');

class GameError extends Error {}
const bad = (m) => { throw new GameError(m); };

const LIMITS = { minPlayers: 4, maxPlayers: 12, handSize: 7, maxCardsPerDuel: 3, maxChat: 140 };
const TIMING = { revealMs: 9000, resultMs: 7000, lobbyGraceMs: 90000, disconnectAutoMs: 10000, idleRoomMs: 15 * 60000 };
const SUITS = ['S', 'H', 'D', 'C'];
const CODE_CHARS = 'ACDEFGHJKLMNPQRTUVWXYZ2346789';

const rnd = (n) => crypto.randomInt(n);
const uid = (b = 8) => crypto.randomBytes(b).toString('hex');
function shuffle(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) { const j = rnd(i + 1); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
function clampInt(v, min, max) {
  v = Math.round(Number(v));
  if (!Number.isFinite(v)) bad('Invalid value.');
  return Math.min(max, Math.max(min, v));
}
function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
}
const pairKey = (a, b) => (a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id);
const sumOf = (cards) => cards.reduce((t, c) => t + c.v, 0);

class Hub {
  constructor() {
    this.rooms = new Map();
    this.sweeper = setInterval(() => this.sweep(), 15000);
    if (this.sweeper.unref) this.sweeper.unref();
  }

  /* ---------- rooms & players ---------- */

  newPlayer(name, avatar) {
    name = cleanName(name);
    if (name.length < 2) bad('Pick a name with at least 2 characters.');
    return {
      id: uid(4), token: uid(16), name, avatar: clampInt(avatar == null ? 0 : avatar, 0, 11),
      connected: false, send: null, joinedAt: Date.now(), lastSeen: Date.now(), lastChat: 0,
      alive: true, role: 'human', startRole: 'human', suit: null, hand: [], shotgun: false, vaccines: 0,
      byes: 0, opponent: null, submission: null, lastResult: null, elimReason: null, autopilot: false,
    };
  }

  createRoom(name, avatar) {
    if (this.rooms.size >= 500) bad('Server is busy. Try again soon.');
    let code;
    do { code = Array.from({ length: 5 }, () => CODE_CHARS[rnd(CODE_CHARS.length)]).join(''); } while (this.rooms.has(code));
    const host = this.newPlayer(name, avatar);
    const room = {
      code, hostId: host.id, players: [host], phase: 'lobby', round: 0,
      settings: { rounds: 20, playSeconds: 45, zombies: null, vaccines: null },
      phaseEndsAt: 0, timer: null, feed: [], chat: [], chatSeq: 0, cardSeq: 0, history: new Set(),
      result: null, bye: null, lastActive: Date.now(), createdAt: Date.now(),
    };
    this.rooms.set(code, room);
    return { room, player: host };
  }

  getRoom(code) {
    const room = this.rooms.get(String(code || '').toUpperCase().trim());
    if (!room) bad('Room not found. Check the code.');
    return room;
  }

  auth(code, token) {
    const room = this.getRoom(code);
    const player = room.players.find((p) => p.token === token);
    if (!player) bad('You are not in this room.');
    return { room, player };
  }

  joinRoom(code, name, avatar) {
    const room = this.getRoom(code);
    const nm = cleanName(name);
    if (nm.length < 2) bad('Pick a name with at least 2 characters.');
    if (room.phase !== 'lobby') {
      // Reclaim a disconnected seat by name (e.g. app data was cleared).
      const seat = room.players.find((p) => p.name.toLowerCase() === nm.toLowerCase() && !p.connected);
      if (!seat) bad('This match has already started.');
      seat.token = uid(16);
      seat.autopilot = false;
      this.broadcast(room);
      return { room, player: seat };
    }
    if (room.players.length >= LIMITS.maxPlayers) bad('Room is full (12 players).');
    if (room.players.some((p) => p.name.toLowerCase() === nm.toLowerCase())) bad('That name is already taken in this room.');
    const player = this.newPlayer(nm, avatar);
    room.players.push(player);
    this.touch(room);
    this.broadcast(room);
    return { room, player };
  }

  leave(code, token) {
    const { room, player } = this.auth(code, token);
    if (room.phase === 'lobby') this.removePlayer(room, player);
    else { player.autopilot = true; player.connected = false; player.send = null; this.broadcast(room); }
  }

  removePlayer(room, player) {
    room.players = room.players.filter((p) => p !== player);
    if (player.send) { try { player.send('kicked', {}); } catch (e) { /* ignore */ } player.send = null; }
    if (!room.players.length) return this.deleteRoom(room);
    if (room.hostId === player.id) {
      const next = room.players.find((p) => p.connected) || room.players[0];
      room.hostId = next.id;
    }
    this.broadcast(room);
  }

  deleteRoom(room) {
    clearTimeout(room.timer);
    this.rooms.delete(room.code);
  }

  kick(code, token, targetId) {
    const { room, player } = this.auth(code, token);
    if (room.hostId !== player.id) bad('Only the host can do that.');
    if (room.phase !== 'lobby') bad('Cannot remove players during a match.');
    const t = room.players.find((p) => p.id === targetId);
    if (!t || t === player) bad('Invalid player.');
    this.removePlayer(room, t);
  }

  updateSettings(code, token, s) {
    const { room, player } = this.auth(code, token);
    if (room.hostId !== player.id) bad('Only the host can change settings.');
    if (room.phase !== 'lobby') bad('Match already started.');
    s = s || {};
    const st = room.settings;
    const n = Math.max(room.players.length, LIMITS.minPlayers);
    if ('rounds' in s) st.rounds = clampInt(s.rounds, 5, 20);
    if ('playSeconds' in s) st.playSeconds = clampInt(s.playSeconds, 20, 90);
    if ('zombies' in s) st.zombies = s.zombies === null ? null : clampInt(s.zombies, 1, Math.max(1, Math.ceil(n / 2) - 1));
    if ('vaccines' in s) st.vaccines = s.vaccines === null ? null : clampInt(s.vaccines, 0, n);
    this.broadcast(room);
  }

  resolveSettings(room) {
    const n = room.players.length;
    const maxZ = Math.max(1, Math.ceil(n / 2) - 1);
    const z = room.settings.zombies == null ? Math.max(1, Math.round(n / 4)) : Math.min(maxZ, room.settings.zombies);
    const v = room.settings.vaccines == null ? Math.max(1, Math.ceil(n / 3)) : Math.min(n, room.settings.vaccines);
    return { zombies: Math.min(z, maxZ), vaccines: v, maxZombies: maxZ };
  }

  /* ---------- connections ---------- */

  attach(code, token, send) {
    const { room, player } = this.auth(code, token);
    player.send = send;
    player.connected = true;
    player.autopilot = false;
    player.lastSeen = Date.now();
    this.touch(room);
    this.broadcast(room);
    return { room, player };
  }

  detach(room, player, send) {
    if (player.send !== send) return; // a newer connection already replaced this one
    player.send = null;
    player.connected = false;
    player.lastSeen = Date.now();
    this.broadcast(room);
    if (room.phase === 'play') {
      setTimeout(() => {
        if (!player.connected && room.phase === 'play' && player.alive && !player.submission && player.opponent) {
          this.autoSubmit(player);
          this.broadcast(room);
          this.checkAllLocked(room);
        }
      }, TIMING.disconnectAutoMs);
    }
  }

  broadcast(room) {
    for (const p of room.players) {
      if (p.send) {
        try { p.send('state', this.view(room, p)); } catch (e) { p.send = null; p.connected = false; }
      }
    }
  }

  touch(room) { room.lastActive = Date.now(); }

  sweep() {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      if (room.phase === 'lobby') {
        for (const p of [...room.players]) {
          if (!p.connected && now - p.lastSeen > TIMING.lobbyGraceMs && this.rooms.has(room.code)) this.removePlayer(room, p);
        }
        if (!this.rooms.has(room.code)) continue;
      } else if (room.hostId && !room.players.find((p) => p.id === room.hostId && p.connected)) {
        const next = room.players.find((p) => p.connected);
        if (next) { room.hostId = next.id; this.broadcast(room); }
      }
      if (!room.players.some((p) => p.connected) && now - room.lastActive > TIMING.idleRoomMs) this.deleteRoom(room);
    }
  }

  /* ---------- chat ---------- */

  chat(code, token, text, to) {
    const { room, player } = this.auth(code, token);
    text = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, LIMITS.maxChat);
    if (!text) bad('Message is empty.');
    const now = Date.now();
    if (now - player.lastChat < 600) bad('Slow down.');
    if (room.phase !== 'lobby' && room.phase !== 'ended' && !player.alive) bad('Eliminated players cannot talk.');
    let target = null;
    if (to) {
      target = room.players.find((p) => p.id === to);
      if (!target) bad('Unknown player.');
      if (room.phase !== 'lobby' && room.phase !== 'ended' && !target.alive) bad('That player is eliminated.');
    }
    player.lastChat = now;
    room.chat.push({ id: ++room.chatSeq, t: now, from: player.id, fromName: player.name, to: target ? target.id : null, toName: target ? target.name : null, text });
    if (room.chat.length > 150) room.chat.shift();
    this.touch(room);
    this.broadcast(room);
  }

  feed(room, text, kind = 'info') {
    room.feed.push({ t: Date.now(), round: room.round, text, kind });
    if (room.feed.length > 80) room.feed.shift();
  }

  /* ---------- match flow ---------- */

  start(code, token) {
    const { room, player } = this.auth(code, token);
    if (room.hostId !== player.id) bad('Only the host can start the match.');
    if (room.phase !== 'lobby') bad('Match already started.');
    const n = room.players.length;
    if (n < LIMITS.minPlayers) bad(`Need at least ${LIMITS.minPlayers} players.`);
    if (n > LIMITS.maxPlayers) bad('Too many players.');
    const cfg = this.resolveSettings(room);

    // Roles
    const order = shuffle(room.players);
    order.forEach((p, i) => { p.role = i < cfg.zombies ? 'zombie' : 'human'; p.startRole = p.role; });
    // Hands: each player is dealt 7 cards of one suit
    const suitOrder = shuffle(room.players);
    suitOrder.forEach((p, i) => {
      p.suit = SUITS[i % 4];
      p.hand = shuffle(Array.from({ length: 13 }, (_, k) => k + 1)).slice(0, LIMITS.handSize)
        .map((v) => ({ id: 'k' + (++room.cardSeq), s: p.suit, v }));
      p.shotgun = true;
      p.vaccines = 0;
      p.alive = true; p.byes = 0; p.opponent = null; p.submission = null; p.lastResult = null; p.elimReason = null;
    });
    shuffle(room.players).slice(0, cfg.vaccines).forEach((p) => { p.vaccines = 1; });

    room.round = 0;
    room.history = new Set();
    room.result = null;
    room.feed = [];
    this.feed(room, 'The game begins. Somebody in this room is already infected.', 'alert');
    room.phase = 'reveal';
    room.phaseEndsAt = Date.now() + TIMING.revealMs;
    this.schedule(room, TIMING.revealMs, () => this.beginRound(room));
    this.touch(room);
    this.broadcast(room);
  }

  schedule(room, ms, fn) {
    clearTimeout(room.timer);
    room.timer = setTimeout(() => { try { fn(); } catch (e) { console.error('phase error', e); } }, ms);
  }

  makePairs(room) {
    let pool = shuffle(room.players.filter((p) => p.alive));
    let bye = null;
    if (pool.length % 2) {
      const min = Math.min(...pool.map((p) => p.byes));
      const cands = pool.filter((p) => p.byes === min);
      bye = cands[rnd(cands.length)];
      bye.byes++;
      pool = pool.filter((p) => p !== bye);
    }
    let best = pool; let bestScore = Infinity;
    for (let t = 0; t < 40; t++) {
      const s = shuffle(pool); let score = 0;
      for (let i = 0; i + 1 < s.length; i += 2) if (room.history.has(pairKey(s[i], s[i + 1]))) score++;
      if (score < bestScore) { bestScore = score; best = s; if (!score) break; }
    }
    const pairs = [];
    for (let i = 0; i + 1 < best.length; i += 2) { pairs.push([best[i], best[i + 1]]); room.history.add(pairKey(best[i], best[i + 1])); }
    return { pairs, bye };
  }

  beginRound(room) {
    room.round++;
    room.players.forEach((p) => { p.opponent = null; p.submission = null; });
    const { pairs, bye } = this.makePairs(room);
    room.pairs = pairs;
    room.bye = bye ? bye.id : null;
    pairs.forEach(([a, b]) => { a.opponent = b.id; b.opponent = a.id; });
    room.phase = 'play';
    room.phaseEndsAt = Date.now() + room.settings.playSeconds * 1000;
    this.feed(room, `Round ${room.round} of ${room.settings.rounds}.`, 'round');
    for (const p of room.players) if (p.alive && p.opponent && (!p.connected || p.autopilot)) this.autoSubmit(p);
    this.schedule(room, room.settings.playSeconds * 1000, () => this.resolveRound(room));
    this.broadcast(room);
    this.checkAllLocked(room);
  }

  autoSubmit(p) {
    if (p.submission || !p.alive || !p.opponent || !p.hand.length) return;
    const low = p.hand.reduce((m, c) => (c.v < m.v ? c : m), p.hand[0]);
    p.submission = { cards: [low], shotgun: false, vaccine: false, zombie: p.role === 'zombie', auto: true };
  }

  checkAllLocked(room) {
    if (room.phase !== 'play') return;
    const waiting = room.players.some((p) => p.alive && p.opponent && !p.submission);
    if (!waiting) this.resolveRound(room);
  }

  submit(code, token, body) {
    const { room, player: p } = this.auth(code, token);
    if (room.phase !== 'play') bad('You can only play cards during a round.');
    if (!p.alive) bad('You have been eliminated.');
    if (!p.opponent) bad('You have no duel this round.');
    if (p.submission) bad('Your cards are already locked in.');
    body = body || {};
    const ids = Array.isArray(body.cards) ? body.cards.map(String) : [];
    if (new Set(ids).size !== ids.length) bad('Duplicate card.');
    if (ids.length > LIMITS.maxCardsPerDuel) bad(`You can play at most ${LIMITS.maxCardsPerDuel} cards.`);
    const cards = ids.map((id) => p.hand.find((c) => c.id === id) || bad('You do not hold that card.'));
    if (new Set(cards.map((c) => c.s)).size > 1) bad('All cards in a duel must be the same suit.');
    const zombie = !!body.zombie, shotgun = !!body.shotgun, vaccine = !!body.vaccine;
    if (zombie && p.role !== 'zombie') bad('You do not hold a Zombie card.');
    if (shotgun && !p.shotgun) bad('You have no Shotgun card left.');
    if (vaccine && p.vaccines < 1) bad('You have no Vaccine card.');
    if (!cards.length && !zombie) bad('Choose at least one number card (or the Zombie card).');
    p.submission = { cards, shotgun, vaccine, zombie, auto: false };
    this.touch(room);
    this.broadcast(room);
    this.checkAllLocked(room);
  }

  /* ---------- resolution ---------- */

  newResult(room, opp) {
    return { round: room.round, opponent: { id: opp.id, name: opp.name }, outcome: null, mySum: null, theirSum: null,
      notes: [], eliminated: false, infected: false, cured: false, hit: false, cardGained: false, cardLost: false };
  }

  eliminate(room, p, reason, r) {
    if (!p.alive) return;
    p.alive = false; p.elimReason = reason;
    if (r) r.eliminated = true;
    this.feed(room, reason === 'shotgun' ? `${p.name} was shot dead — a zombie.` : `${p.name} ran out of cards.`, 'death');
  }

  resolveRound(room) {
    if (room.phase !== 'play') return;
    room.phase = 'result';
    clearTimeout(room.timer);
    for (const p of room.players) if (p.alive && p.opponent && !p.submission) this.autoSubmit(p);
    for (const p of room.players) p.lastResult = null;
    for (const [A, B] of room.pairs) this.resolveDuel(room, A, B);
    if (room.bye) {
      const b = room.players.find((p) => p.id === room.bye);
      if (b && b.alive) b.lastResult = { round: room.round, outcome: 'bye', notes: ['You sat this round out.'], opponent: null };
    }
    const c = this.counts(room);
    this.feed(room, `Round ${room.round} ends. ${c.humans + c.zombies} remain.`, 'round');

    let over = null;
    if (c.humans === 0) over = 'Every human has fallen.';
    else if (c.zombies === 0) over = 'The infection has been wiped out.';
    else if (room.round >= room.settings.rounds) over = 'All rounds have been played.';
    room.phaseEndsAt = Date.now() + TIMING.resultMs;
    this.schedule(room, TIMING.resultMs, () => (over ? this.endGame(room, over) : this.beginRound(room)));
    this.broadcast(room);
  }

  counts(room) {
    let humans = 0, zombies = 0;
    for (const p of room.players) if (p.alive) (p.role === 'zombie' ? zombies++ : humans++);
    return { humans, zombies };
  }

  resolveDuel(room, A, B) {
    const sA = A.submission, sB = B.submission;
    const zA = A.role === 'zombie', zB = B.role === 'zombie';
    const fireA = sA.shotgun && A.shotgun, fireB = sB.shotgun && B.shotgun;
    const dosA = sA.vaccine && A.vaccines > 0, dosB = sB.vaccine && B.vaccines > 0;
    if (fireA) A.shotgun = false;
    if (fireB) B.shotgun = false;
    if (dosA) A.vaccines--;
    if (dosB) B.vaccines--;
    const rA = this.newResult(room, B), rB = this.newResult(room, A);
    A.lastResult = rA; B.lastResult = rB;

    // Shotguns kill zombies and do nothing to humans.
    const dieA = fireB && zA, dieB = fireA && zB;
    if (fireA) {
      if (zB) { rA.hit = true; rA.notes.push(`Your shotgun killed ${B.name}. They were a zombie.`); rB.notes.push(`${A.name} shot you. You were a zombie.`); }
      else { rA.notes.push(`Your shotgun was wasted. ${B.name} is human.`); rB.notes.push(`${A.name} fired a shotgun at you. It does nothing to humans.`); }
    }
    if (fireB) {
      if (zA) { rB.hit = true; rB.notes.push(`Your shotgun killed ${A.name}. They were a zombie.`); rA.notes.push(`${B.name} shot you. You were a zombie.`); }
      else { rB.notes.push(`Your shotgun was wasted. ${A.name} is human.`); rA.notes.push(`${B.name} fired a shotgun at you. It does nothing to humans.`); }
    }
    // Vaccines cure zombies (never the user), but not one who is shot in the same duel.
    const cureA = dosB && zA && !dieA, cureB = dosA && zB && !dieB;
    if (dosA) {
      rA.notes.push(cureB ? `Your vaccine cured ${B.name}.` : dieB ? `Your vaccine was too late. ${B.name} was shot.` : `Your vaccine was wasted. ${B.name} is human.`);
      rB.notes.push(cureB ? `${A.name} vaccinated you. You are human again.` : `${A.name} used a vaccine on you. It had no effect.`);
    }
    if (dosB) {
      rB.notes.push(cureA ? `Your vaccine cured ${A.name}.` : dieA ? `Your vaccine was too late. ${A.name} was shot.` : `Your vaccine was wasted. ${A.name} is human.`);
      rA.notes.push(cureA ? `${B.name} vaccinated you. You are human again.` : `${B.name} used a vaccine on you. It had no effect.`);
    }
    if (cureA) { A.role = 'human'; rA.cured = true; }
    if (cureB) { B.role = 'human'; rB.cured = true; }

    if (dieA || dieB) {
      if (dieA) { rA.outcome = 'shot'; this.eliminate(room, A, 'shotgun', rA); }
      if (dieB) { rB.outcome = 'shot'; this.eliminate(room, B, 'shotgun', rB); }
      if (!dieA) rA.outcome = 'ended';
      if (!dieB) rB.outcome = 'ended';
      return;
    }

    // Card comparison
    const zpA = sA.zombie && zA && !cureA, zpB = sB.zombie && zB && !cureB;
    if (sA.zombie && !zpA) rA.notes.push('Your Zombie card was cancelled.');
    if (sB.zombie && !zpB) rB.notes.push('Your Zombie card was cancelled.');
    const totA = sumOf(sA.cards), totB = sumOf(sB.cards);
    rA.mySum = rB.theirSum = zpA ? 'Z' : totA;
    rB.mySum = rA.theirSum = zpB ? 'Z' : totB;

    let winner = null, loser = null, viaZombie = false;
    if (zpA && zpB) { rA.notes.push('Two Zombie cards clashed. Nothing happens.'); rB.notes.push('Two Zombie cards clashed. Nothing happens.'); }
    else if (zpA || zpB) { winner = zpA ? A : B; loser = zpA ? B : A; viaZombie = true; }
    else if (totA > totB) { winner = A; loser = B; }
    else if (totB > totA) { winner = B; loser = A; }
    else { rA.notes.push(`Tied at ${totA}.`); rB.notes.push(`Tied at ${totB}.`); }

    if (!winner) { rA.outcome = rB.outcome = 'tie'; return; }

    const rW = winner === A ? rA : rB, rL = winner === A ? rB : rA;
    rW.outcome = 'won'; rL.outcome = 'lost';
    const i = rnd(loser.hand.length);
    const [taken] = loser.hand.splice(i, 1);
    winner.hand.push(taken);
    rW.cardGained = true; rL.cardLost = true;
    if (viaZombie) {
      rW.notes.push(`Your Zombie card trumped ${loser.name}.`);
      if (loser.role === 'human') {
        loser.role = 'zombie'; rL.infected = true;
        rL.notes.push(`${winner.name} played the Zombie card. You are infected.`);
        rW.notes.push(`${loser.name} is now infected.`);
      } else rL.notes.push(`${winner.name}'s Zombie card trumped you.`);
    } else {
      rW.notes.push(`You won ${rW.mySum} to ${rW.theirSum} and took one of ${loser.name}'s cards.`);
      rL.notes.push(`You lost ${rL.mySum} to ${rL.theirSum}. ${winner.name} took one of your cards.`);
    }
    if (!loser.hand.length) this.eliminate(room, loser, 'cards', rL);
  }

  endGame(room, reason) {
    const c = this.counts(room);
    const winner = c.zombies > c.humans ? 'zombies' : c.humans > c.zombies ? 'humans' : 'draw';
    room.phase = 'ended';
    room.phaseEndsAt = 0;
    room.result = {
      winner, counts: c, reason,
      players: room.players.map((p) => {
        const side = p.role === 'zombie' ? 'zombies' : 'humans';
        let outcome, why;
        if (!p.alive) { outcome = 'over'; why = p.elimReason === 'shotgun' ? 'Shot dead' : 'Ran out of cards'; }
        else if (winner === 'draw') { outcome = 'over'; why = 'Stalemate: no side wins'; }
        else if (side === winner) { outcome = 'clear'; why = 'On the winning side'; }
        else { outcome = 'over'; why = 'On the losing side'; }
        return { id: p.id, name: p.name, avatar: p.avatar, startRole: p.startRole, role: p.role, outcome, reason: why };
      }),
    };
    this.feed(room, winner === 'draw' ? 'Stalemate. Nobody clears the game.' : `The ${winner} win.`, 'alert');
    this.broadcast(room);
  }

  restart(code, token) {
    const { room, player } = this.auth(code, token);
    if (room.hostId !== player.id) bad('Only the host can restart.');
    if (room.phase !== 'ended') bad('The match is not over yet.');
    room.players = room.players.filter((p) => p.connected);
    room.players.forEach((p) => {
      Object.assign(p, { alive: true, role: 'human', startRole: 'human', suit: null, hand: [], shotgun: false, vaccines: 0, byes: 0,
        opponent: null, submission: null, lastResult: null, elimReason: null, autopilot: false });
    });
    room.phase = 'lobby'; room.round = 0; room.result = null; room.feed = []; room.history = new Set(); room.pairs = []; room.bye = null;
    clearTimeout(room.timer);
    this.touch(room);
    this.broadcast(room);
  }

  /* ---------- per-player view (the only data clients ever see) ---------- */

  view(room, p) {
    const inGame = room.phase !== 'lobby';
    const cfg = this.resolveSettings(room);
    const showPairs = room.phase === 'play' || room.phase === 'result';
    const view = {
      now: Date.now(), code: room.code, phase: room.phase, round: room.round, maxRounds: room.settings.rounds,
      phaseEndsAt: room.phaseEndsAt, hostId: room.hostId, meId: p.id,
      settings: { rounds: room.settings.rounds, playSeconds: room.settings.playSeconds, zombies: room.settings.zombies, vaccines: room.settings.vaccines, resolved: cfg },
      limits: { min: LIMITS.minPlayers, max: LIMITS.maxPlayers, maxCards: LIMITS.maxCardsPerDuel },
      players: room.players.map((q) => ({
        id: q.id, name: q.name, avatar: q.avatar, connected: q.connected, host: q.id === room.hostId,
        alive: q.alive, cards: inGame ? q.hand.length : 0,
        locked: room.phase === 'play' && q.alive && !!q.submission,
        opponent: showPairs && q.alive ? q.opponent : null,
        elim: q.elimReason,
        role: room.phase === 'ended' ? q.role : q.id === p.id ? q.role : null,
      })),
      me: null,
      feed: room.feed.slice(-40),
      chat: room.chat.filter((m) => !m.to || m.to === p.id || m.from === p.id).slice(-80),
      result: room.result,
    };
    if (inGame) {
      view.me = {
        role: p.role, startRole: p.startRole, suit: p.suit, alive: p.alive, shotgun: p.shotgun, vaccines: p.vaccines,
        opponent: p.opponent, bye: room.phase !== 'reveal' && p.alive && !p.opponent,
        hand: p.hand.slice().sort((a, b) => (a.s === b.s ? a.v - b.v : SUITS.indexOf(a.s) - SUITS.indexOf(b.s))),
        submission: p.submission ? { cards: p.submission.cards.map((c) => c.id), shotgun: p.submission.shotgun, vaccine: p.submission.vaccine, zombie: p.submission.zombie, auto: p.submission.auto } : null,
        lastResult: p.lastResult, elimReason: p.elimReason,
      };
    }
    return view;
  }
}

module.exports = { Hub, GameError, LIMITS, TIMING };
