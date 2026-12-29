// A Guandan table: the lobby (who sits where, the two teams, the settings) and the game itself.
// The host's browser runs this. Seats 0 and 2 are one team, seats 1 and 3 the other.

import { Guandan, pickReturn, payable } from './guandan-engine.js';
import { chooseMove } from './guandan-bot.js';

export const TIMERS = [0, 15, 30, 60];
export const TOPS = [6, 10, 14];
// Time bank: minutes each player gets for a whole hand. Once it is used up, every move gets GRACE seconds.
export const BANKS = [0, 2, 3, 5, 10];
export const GRACE = 10;
// With a time bank on, handing a tribute card back gets this many seconds and costs no bank.
export const RETURN_SECS = 30;
// In a 1v1 game with a timer or a time bank on, picking one of the two piles gets this long.
export const PICK_SECS = 60;
export const DEFAULT_CFG = { timer: 0, top: 14, tribute: true, bots: false, log: true, bank: 0, duel: false };
export const HISTORY_KEEP = 200;
export const MAX_PEOPLE = 16;
export const CHAT_KEEP = 60;
export const LOG_KEEP = 140;
export const CHAT_LEN = 200;
const BOT_NAMES = ['Computer 1', 'Computer 2', 'Computer 3', 'Computer 4'];

export function cleanCfg(c = {}) {
  const cfg = { ...DEFAULT_CFG, ...c };
  cfg.timer = TIMERS.includes(Number(cfg.timer)) ? Number(cfg.timer) : 0;
  cfg.bank = BANKS.includes(Number(cfg.bank)) ? Number(cfg.bank) : 0;
  cfg.top = TOPS.includes(Number(cfg.top)) ? Number(cfg.top) : 14;
  cfg.tribute = Boolean(cfg.tribute);
  cfg.bots = Boolean(cfg.bots);
  cfg.log = Boolean(cfg.log);
  cfg.duel = Boolean(cfg.duel);
  return cfg;
}

export const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 16);
export const cleanText = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, CHAT_LEN);
// Cards in the log travel as short codes: rank then suit, "14S" for the ace of spades, "17J" for a red joker.
const code = (c) => `${c.rank}${c.suit}`;

export class GuandanTable {
  constructor(hostPid, hostName, cfg = {}, rng = Math.random) {
    this.rng = rng;
    this.hostPid = hostPid;
    this.cfg = cleanCfg(cfg);
    this.phase = 'lobby';
    this.players = [];
    this.game = null;
    this.chat = [];
    this.log = [];
    this.history = [];
    this.rev = 0;
    this.paused = false;
    this.join(hostPid, hostName);
  }

  static restore(data, rng = Math.random) {
    const t = Object.create(GuandanTable.prototype);
    Object.assign(t, { chat: [], log: [], history: [], rev: 0 }, data, { rng });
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
  // Seats in play: two in a 1v1 game, else all four.
  seats() { return this.cfg.duel ? [0, 1] : [0, 1, 2, 3]; }
  nameAt(seat) { return this.at(seat)?.name || BOT_NAMES[seat]; }

  // One line in the log of what happened at the table.
  note(entry) {
    if (!this.cfg.log) return;
    this.rev += 1;
    this.log.push({ n: this.rev, at: Date.now(), ...entry });
    if (this.log.length > LOG_KEEP) this.log.splice(0, this.log.length - LOG_KEEP);
  }

  // Anyone at the table can talk, seated or watching.
  say(pid, rawText) {
    const p = this.player(pid);
    if (!p) throw new Error('Join the table first');
    const text = cleanText(rawText);
    if (!text) throw new Error('Type a message first');
    this.rev += 1;
    this.chat.push({ n: this.rev, at: Date.now(), name: p.name, watching: this.phase === 'game' && p.seat === null, text });
    if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
  }

  feed() { return { chat: this.chat, log: this.log, rev: this.rev }; }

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
      const open = this.seats().find((s) => !this.at(s));
      if (open !== undefined) p.seat = open;
    }
    if (pid !== this.hostPid) this.note({ k: 'join', name, watching: this.phase === 'game' });
    return p;
  }

  lobbyOnly() {
    if (this.phase !== 'lobby') throw new Error('The game has already started');
  }

  sit(pid, seat) {
    this.lobbyOnly();
    const p = this.player(pid);
    if (!p) throw new Error('Join the table first');
    if (!this.seats().includes(seat)) throw new Error('No such seat');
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
    const seats = this.seats();
    const playing = [...seated, ...waiting].slice(0, seats.length);
    for (let i = seats.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    for (const p of this.players) p.seat = null;
    playing.forEach((p, i) => { p.seat = seats[i]; });
  }

  setCfg(part) {
    const next = cleanCfg({ ...this.cfg, ...part });
    // Only the turn timer and the log can change once cards are out.
    const was = this.cfg.log;
    this.cfg = this.phase === 'lobby' ? next : { ...this.cfg, timer: next.timer, log: next.log };
    // Going 1v1 leaves two seats: anyone in the other two moves over if there is room, else stands.
    if (this.phase === 'lobby' && this.cfg.duel) {
      for (const p of this.players) {
        if (p.seat === null || p.seat < 2) continue;
        const open = [0, 1].find((s) => !this.at(s));
        p.seat = open === undefined ? null : open;
      }
    }
    if (was !== this.cfg.log) {
      // Off means no log at all: nothing is written, and what was there is thrown away.
      this.log = [];
      this.rev += 1;
    }
  }

  seated() { return this.seats().filter((s) => this.at(s)).length; }
  canStart() { return this.cfg.bots ? this.seated() >= 1 : this.seated() === this.seats().length; }

  start() {
    this.lobbyOnly();
    if (!this.canStart()) throw new Error(this.cfg.duel ? 'Both seats need a player' : 'All four seats need a player');
    // Anyone left in a seat that is not in play watches.
    for (const p of this.players) if (p.seat !== null && !this.seats().includes(p.seat)) p.seat = null;
    const humans = this.seats().filter((s) => this.at(s));
    this.game = new Guandan(this.rng, { humans, top: this.cfg.top, tribute: this.cfg.tribute, duel: this.cfg.duel });
    this.history = [];
    this.phase = 'game';
    this.paused = false;
    this.fillBanks();
    this.noteDeal();
  }

  // The host stops the game while someone is away: no moves, no clocks, until it is started again.
  setPaused(on) {
    if (this.phase !== 'game' || this.game.phase === 'over') throw new Error('No game to pause');
    if (this.paused === Boolean(on)) return;
    this.paused = Boolean(on);
    this.note({ k: 'pause', on: this.paused });
  }

  // Everyone gets a full time bank at the start of each hand.
  fillBanks() {
    this.banks = this.cfg.bank ? [0, 1, 2, 3].map(() => this.cfg.bank * 60000) : null;
  }

  // Takes thinking time off a seat's bank.
  charge(seat, ms) {
    if (this.banks && ms > 0) this.banks[seat] = Math.max(0, this.banks[seat] - ms);
  }

  // How long a seat may take over one move: what is left in the bank, plus the grace seconds.
  allowance(seat) {
    return (this.banks?.[seat] ?? 0) + GRACE * 1000;
  }

  noteDeal() {
    const g = this.game;
    this.note({ k: 'hand', no: g.handNo, level: g.level });
    this.noteOpening();
  }

  // What happened before the first card: tribute, or the red jokers that called it off.
  noteOpening() {
    const g = this.game;
    const t = g.tribute;
    if (!t) return;
    if (t.refused) { this.note({ k: 'refused', names: (t.holders || t.payers).map((s) => this.nameAt(s)), each: t.holders?.length === 2 }); return; }
    // Still being picked: it is written once the cards change hands.
    if (g.phase !== 'tribute') this.noteTribute();
  }

  noteTribute() {
    const t = this.game.tribute;
    for (const p of t.pays) this.note({ k: 'tribute', name: this.nameAt(p.from), to: this.nameAt(p.to), card: code(p.card) });
    for (const p of t.pays) if (p.back) this.noteBack(p);
  }

  noteBack(p) {
    this.note({ k: 'back', name: this.nameAt(p.to), to: this.nameAt(p.from), card: code(p.back) });
  }

  // One move by a seat, written to the log. Players, computer players and the timer all go through here.
  move(seat, msg) {
    const g = this.game;
    if (msg.t === 'play') {
      const lead = !g.trick;
      const m = g.play(seat, msg.ids, msg.type, msg.key);
      const cards = [...m.cards].sort((a, b) => a.rank - b.rank).map(code).join(' ');
      this.note({ k: 'play', name: this.nameAt(seat), type: m.type, cards, lead });
      if (!g.active(seat)) this.note({ k: 'out', name: this.nameAt(seat), place: g.finished.indexOf(seat) });
      const r = g.result;
      const side = (t) => (g.duel ? [t] : [t, t + 2]).map((s) => this.nameAt(s));
      if (r) this.note({ k: 'result', names: r.order.map((s) => this.nameAt(s)), pair: side(r.team), from: r.from, to: r.to, won: r.won });
      if (r && r.reset !== null) this.note({ k: 'reset', names: side(r.reset) });
      // The tally of hands, kept whether or not the log is on.
      if (r) {
        this.history.push({ no: g.handNo, level: g.level, team: r.team, names: side(r.team), order: r.order.map((s) => this.nameAt(s)), from: r.from, to: r.to, won: r.won, reset: r.reset, levels: [...g.levels] });
        if (this.history.length > HISTORY_KEEP) this.history.shift();
      }
      if (r) for (const s of [0, 1, 2, 3]) if (g.hands[s].length) this.note({ k: 'left', name: this.nameAt(s), cards: g.hands[s].map(code).join(' ') });
    } else if (msg.t === 'pass') {
      g.pass(seat);
      this.note({ k: 'pass', name: this.nameAt(seat) });
    } else if (msg.t === 'pick') {
      g.choose(seat, msg.pile);
      this.note({ k: 'picked', name: this.nameAt(seat) });
      if (g.phase !== 'pick') this.noteOpening();
    } else if (msg.t === 'pay') {
      g.payTribute(seat, msg.id);
      if (g.phase !== 'tribute') this.noteTribute();
    } else if (msg.t === 'give') {
      const p = g.owes(seat);
      g.giveBack(seat, msg.id);
      this.noteBack(p);
    }
  }

  toLobby() {
    this.game = null;
    this.paused = false;
    this.phase = 'lobby';
  }

  act(pid, msg) {
    const seat = this.seatOf(pid);
    const g = this.game;
    if (this.phase !== 'game' || seat === null) throw new Error('You are not in this game');
    if (this.paused) throw new Error('The game is paused');
    if (msg.t === 'play') {
      const ids = Array.isArray(msg.ids) ? msg.ids.slice(0, 10).map(Number) : [];
      const key = Number.isInteger(msg.key) ? msg.key : undefined;
      this.move(seat, { t: 'play', ids, type: typeof msg.type === 'string' ? msg.type : undefined, key });
    } else if (msg.t === 'pass') this.move(seat, { t: 'pass' });
    // The card travels as `card`: a guest's move carries its own `id`, the one the host answers.
    else if (msg.t === 'give') this.move(seat, { t: 'give', id: Number(msg.card) });
    else if (msg.t === 'pay') this.move(seat, { t: 'pay', id: Number(msg.card) });
    else if (msg.t === 'pick') this.move(seat, { t: 'pick', pile: Number(msg.pile) });
    else if (msg.t === 'next') { if (g.phase === 'done') { g.deal(); this.fillBanks(); this.noteDeal(); } }
    else throw new Error('Unknown move');
  }

  // Seats the table is waiting on: whoever is to play, to pick a tribute card, or to hand one back.
  waitingOn() {
    const g = this.game;
    if (!g) return [];
    if (g.phase === 'play') return [g.turn];
    if (g.phase === 'pick') return [0, 1].filter((s) => g.choosing(s));
    if (g.phase === 'tribute') return g.tribute.payers.filter((s) => g.paying(s));
    if (g.phase === 'return') return g.tribute.pays.filter((p) => !p.back).map((p) => p.to);
    return [];
  }

  // Plays one move for a computer player, if one is up.
  botStep() {
    const g = this.game;
    if (!g || this.paused || g.phase !== 'play' || !this.isBot(g.turn)) return false;
    const seat = g.turn;
    const m = chooseMove(g, seat);
    if (m) this.move(seat, { t: 'play', ids: m.cards.map((c) => c.id), type: m.type });
    else this.move(seat, { t: 'pass' });
    return true;
  }

  // The turn timer ran out: pass, or lead the lowest card, or hand back a low loner.
  timeout(seat) {
    const g = this.game;
    if (!g || this.paused) return;
    if (g.choosing(seat)) this.move(seat, { t: 'pick', pile: 0 });
    else if (g.paying(seat)) this.move(seat, { t: 'pay', id: payable(g.hands[seat], g.level)[0].id });
    else if (g.phase === 'return' && g.owes(seat)) this.move(seat, { t: 'give', id: pickReturn(g.hands[seat], g.level).id });
    else if (g.phase === 'play' && g.turn === seat) {
      if (g.trick) this.move(seat, { t: 'pass' });
      else this.move(seat, { t: 'play', ids: [g.hands[seat][g.hands[seat].length - 1].id] });
    }
  }

  // Changes whenever the table starts waiting on someone new.
  turnToken() {
    const g = this.game;
    if (!g) return '';
    const left = g.hands.reduce((n, h) => n + h.length, 0);
    return [g.handNo, g.phase, this.waitingOn().join(), g.passes, left, this.cfg.timer, this.cfg.bank, this.paused ? 'p' : ''].join(':');
  }

  // What everyone at the table may see. Hands are never in here, only counts once they are 10 or lower.
  view({ online = new Set(), tags = new Map(), deadline = 0 } = {}) {
    const g = this.game;
    const face = (p) => ({ name: p.name, tag: tags.get(p.pid) || '', online: online.has(p.pid), host: p.pid === this.hostPid });
    return {
      phase: this.phase,
      paused: Boolean(this.paused),
      cfg: this.cfg,
      canStart: this.canStart(),
      seats: [0, 1, 2, 3].map((s) => {
        const p = this.at(s);
        if (p) return face(p);
        return this.phase === 'game' && this.seats().includes(s) ? { name: BOT_NAMES[s], bot: true, online: true, tag: '' } : null;
      }),
      history: this.history,
      waiting: this.players.filter((p) => p.seat === null).map(face),
      deadline,
      g: g && {
        phase: g.phase,
        duel: Boolean(g.duel),
        picking: g.phase === 'pick' ? this.waitingOn() : [],
        handNo: g.handNo,
        level: g.level,
        levels: g.levels,
        levelTeam: g.levelTeam,
        fails: g.fails || [0, 0],
        top: g.top,
        turn: g.turn,
        shown: g.shown,
        by: g.trick ? g.trick.by : null,
        move: g.trick ? { type: g.trick.move.type, key: g.trick.move.key, size: g.trick.move.size } : null,
        finished: g.finished,
        counts: g.hands.map((h) => (g.phase !== 'pick' && h.length <= 10 ? h.length : null)),
        // A card picked while the other payer is still choosing stays out of sight.
        tribute: g.tribute && { ...g.tribute, picks: undefined },
        paying: g.phase === 'tribute' ? this.waitingOn() : [],
        owes: g.phase === 'return' ? this.waitingOn() : [],
        result: g.result,
        banks: this.cfg.bank ? this.banks : null,
        // Once the hand is over, the cards people were left holding are shown to everyone.
        left: g.phase === 'done' || g.phase === 'over' ? g.hands : null,
      },
    };
  }

  handOf(pid) {
    const seat = this.seatOf(pid);
    return this.game && seat !== null ? this.game.hands[seat] : [];
  }

  // 1v1 only, and for that player's eyes only: the two piles to pick from, then the one let go.
  pilesOf(pid) {
    const seat = this.seatOf(pid);
    const g = this.game;
    if (!g || !g.duel || seat === null) return null;
    return { offers: g.offers?.[seat] || null, passed: g.passed?.[seat] || null };
  }
}
