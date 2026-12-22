// A Guandan table: the lobby (who sits where, the two teams, the settings) and the game itself.
// The host's browser runs this. Seats 0 and 2 are one team, seats 1 and 3 the other.

import { Guandan, pickReturn } from './guandan-engine.js';
import { chooseMove } from './guandan-bot.js';

export const TIMERS = [0, 15, 30, 60];
export const TOPS = [6, 10, 14];
export const DEFAULT_CFG = { timer: 0, top: 14, tribute: true, bots: false };
export const MAX_PEOPLE = 8;
const BOT_NAMES = ['Computer 1', 'Computer 2', 'Computer 3', 'Computer 4'];

export function cleanCfg(c = {}) {
  const cfg = { ...DEFAULT_CFG, ...c };
  cfg.timer = TIMERS.includes(Number(cfg.timer)) ? Number(cfg.timer) : 0;
  cfg.top = TOPS.includes(Number(cfg.top)) ? Number(cfg.top) : 14;
  cfg.tribute = Boolean(cfg.tribute);
  cfg.bots = Boolean(cfg.bots);
  return cfg;
}

export const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 16);

export class GuandanTable {
  constructor(hostPid, hostName, cfg = {}, rng = Math.random) {
    this.rng = rng;
    this.hostPid = hostPid;
    this.cfg = cleanCfg(cfg);
    this.phase = 'lobby';
    this.players = [];
    this.game = null;
    this.join(hostPid, hostName);
  }

  static restore(data, rng = Math.random) {
    const t = Object.create(GuandanTable.prototype);
    Object.assign(t, data, { rng });
    if (data.game) t.game = Guandan.restore(data.game, rng);
    return t;
  }

  toJSON() {
    const { rng, ...rest } = this;
    return rest;
  }

  player(pid) { return this.players.find((p) => p.pid === pid) || null; }
  at(seat) { return this.players.find((p) => p.seat === seat) || null; }
  seatOf(pid) { return this.player(pid)?.seat ?? null; }
  isBot(seat) { return this.phase === 'game' && !this.at(seat); }

  // New people take the first open seat, which fills the two teams in turn.
  join(pid, rawName) {
    const name = cleanName(rawName);
    if (!name) throw new Error('Put in your name');
    const known = this.player(pid);
    if (known) { known.name = name; return known; }
    if (this.players.length >= MAX_PEOPLE) throw new Error('This table is full');
    const p = { pid, name, seat: null };
    this.players.push(p);
    if (this.phase === 'lobby') {
      const open = [0, 1, 2, 3].find((s) => !this.at(s));
      if (open !== undefined) p.seat = open;
    }
    return p;
  }

  lobbyOnly() {
    if (this.phase !== 'lobby') throw new Error('The game has already started');
  }

  sit(pid, seat) {
    this.lobbyOnly();
    const p = this.player(pid);
    if (!p) throw new Error('Join the table first');
    if (![0, 1, 2, 3].includes(seat)) throw new Error('No such seat');
    const there = this.at(seat);
    if (there && there !== p) throw new Error('That seat is taken');
    p.seat = seat;
  }

  stand(pid) {
    this.lobbyOnly();
    const p = this.player(pid);
    if (p) p.seat = null;
  }

  remove(seat) {
    this.lobbyOnly();
    const p = this.at(seat);
    if (p && p.pid !== this.hostPid) this.players = this.players.filter((x) => x !== p);
  }

  // Deals the people at the table into random seats, which also draws the teams.
  randomize() {
    this.lobbyOnly();
    const seated = this.players.filter((p) => p.seat !== null);
    const waiting = this.players.filter((p) => p.seat === null);
    const playing = [...seated, ...waiting].slice(0, 4);
    const seats = [0, 1, 2, 3];
    for (let i = seats.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    for (const p of this.players) p.seat = null;
    playing.forEach((p, i) => { p.seat = seats[i]; });
  }

  setCfg(part) {
    const next = cleanCfg({ ...this.cfg, ...part });
    // Only the turn timer can change once cards are out.
    this.cfg = this.phase === 'lobby' ? next : { ...this.cfg, timer: next.timer };
  }

  seated() { return this.players.filter((p) => p.seat !== null).length; }
  canStart() { return this.cfg.bots ? this.seated() >= 1 : this.seated() === 4; }

  start() {
    this.lobbyOnly();
    if (!this.canStart()) throw new Error('All four seats need a player');
    const humans = [0, 1, 2, 3].filter((s) => this.at(s));
    this.game = new Guandan(this.rng, { humans, top: this.cfg.top, tribute: this.cfg.tribute });
    this.phase = 'game';
  }

  toLobby() {
    this.game = null;
    this.phase = 'lobby';
  }

  act(pid, msg) {
    const seat = this.seatOf(pid);
    const g = this.game;
    if (this.phase !== 'game' || seat === null) throw new Error('You are not in this game');
    if (msg.t === 'play') {
      const ids = Array.isArray(msg.ids) ? msg.ids.slice(0, 10).map(Number) : [];
      g.play(seat, ids, typeof msg.type === 'string' ? msg.type : undefined);
    } else if (msg.t === 'pass') g.pass(seat);
    else if (msg.t === 'give') g.giveBack(seat, Number(msg.id));
    else if (msg.t === 'next') { if (g.phase === 'done') g.deal(); }
    else throw new Error('Unknown move');
  }

  // Seats the table is waiting on: whoever is to play, or whoever owes a card back.
  waitingOn() {
    const g = this.game;
    if (!g) return [];
    if (g.phase === 'play') return [g.turn];
    if (g.phase === 'return') return g.tribute.pays.filter((p) => !p.back).map((p) => p.to);
    return [];
  }

  // Plays one move for a computer player, if one is up.
  botStep() {
    const g = this.game;
    if (!g || g.phase !== 'play' || !this.isBot(g.turn)) return false;
    const seat = g.turn;
    const m = chooseMove(g, seat);
    if (m) g.play(seat, m.cards.map((c) => c.id), m.type);
    else g.pass(seat);
    return true;
  }

  // The turn timer ran out: pass, or lead the lowest card, or hand back a low loner.
  timeout(seat) {
    const g = this.game;
    if (!g) return;
    if (g.phase === 'return' && g.owes(seat)) g.giveBack(seat, pickReturn(g.hands[seat], g.level).id);
    else if (g.phase === 'play' && g.turn === seat) {
      if (g.trick) g.pass(seat);
      else g.play(seat, [g.hands[seat][g.hands[seat].length - 1].id]);
    }
  }

  // Changes whenever the table starts waiting on someone new.
  turnToken() {
    const g = this.game;
    if (!g) return '';
    const left = g.hands.reduce((n, h) => n + h.length, 0);
    return [g.handNo, g.phase, this.waitingOn().join(), g.passes, left, this.cfg.timer].join(':');
  }

  // What everyone at the table may see. Hands are never in here, only counts once they are 10 or lower.
  view({ online = new Set(), tags = new Map(), deadline = 0 } = {}) {
    const g = this.game;
    const face = (p) => ({ name: p.name, tag: tags.get(p.pid) || '', online: online.has(p.pid), host: p.pid === this.hostPid });
    return {
      phase: this.phase,
      cfg: this.cfg,
      canStart: this.canStart(),
      seats: [0, 1, 2, 3].map((s) => {
        const p = this.at(s);
        if (p) return face(p);
        return this.phase === 'game' ? { name: BOT_NAMES[s], bot: true, online: true, tag: '' } : null;
      }),
      waiting: this.players.filter((p) => p.seat === null).map(face),
      deadline,
      g: g && {
        phase: g.phase,
        handNo: g.handNo,
        level: g.level,
        levels: g.levels,
        levelTeam: g.levelTeam,
        top: g.top,
        turn: g.turn,
        shown: g.shown,
        by: g.trick ? g.trick.by : null,
        move: g.trick ? { type: g.trick.move.type, key: g.trick.move.key, size: g.trick.move.size } : null,
        finished: g.finished,
        counts: g.hands.map((h) => (h.length <= 10 ? h.length : null)),
        tribute: g.tribute,
        owes: g.phase === 'return' ? this.waitingOn() : [],
        result: g.result,
      },
    };
  }

  handOf(pid) {
    const seat = this.seatOf(pid);
    return this.game && seat !== null ? this.game.hands[seat] : [];
  }
}
