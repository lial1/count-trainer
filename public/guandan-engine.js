// Guandan rules: two decks with four jokers, 27 cards each, two teams of two (seats 0+2 against 1+3).
// Play runs counterclockwise, so seat s is followed by seat s+1.
// Ranks are 2..14 (ace = 14), black joker 16, red joker 17. The level card ranks just under the
// black joker, and the heart of the level is wild.

export const SUITS = ['S', 'H', 'D', 'C'];
export const BJ = 16;
export const RJ = 17;
export const ACE = 14;
export const LEVEL_POWER = 15;
export const HAND_SIZE = 27;

export const team = (seat) => seat % 2;
export const partner = (seat) => (seat + 2) % 4;
export const nextSeat = (seat) => (seat + 1) % 4;
export const isWild = (c, level) => c.suit === 'H' && c.rank === level;
export const power = (rank, level) => (rank === level ? LEVEL_POWER : rank);

export function buildDeck() {
  const deck = [];
  let id = 0;
  for (let d = 0; d < 2; d += 1) {
    for (const suit of SUITS) for (let rank = 2; rank <= ACE; rank += 1) deck.push({ id: id++, rank, suit });
    deck.push({ id: id++, rank: BJ, suit: 'J' }, { id: id++, rank: RJ, suit: 'J' });
  }
  return deck;
}

export function shuffle(cards, rng = Math.random) {
  for (let i = cards.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

// Highest first: jokers, level cards (wild in front), then ace down to 2.
export function sortHand(cards, level) {
  const key = (c) => power(c.rank, level) * 10 + (isWild(c, level) ? 5 : 0) + SUITS.indexOf(c.suit) / 10;
  return cards.sort((a, b) => key(b) - key(a));
}

// Bombs outrank everything else. 4 of a kind < 5 < straight flush < 6 < ... < 10 < four jokers.
export function tier(m) {
  if (m.type === 'jokers') return 100;
  if (m.type === 'bomb') return m.size * 2;
  if (m.type === 'sf') return 11;
  return 0;
}

export function beats(a, b) {
  const ta = tier(a);
  const tb = tier(b);
  if (ta || tb) return ta !== tb ? ta > tb : a.key > b.key;
  return a.type === b.type && a.key > b.key;
}

// Top card of a run of `len` different ranks, or 0. The ace may sit below the 2.
function runTop(ranks, len) {
  if (ranks.length !== len || ranks[len - 1] > ACE) return 0;
  if (ranks[len - 1] - ranks[0] === len - 1) return ranks[len - 1];
  if (ranks[len - 1] === ACE && ranks[len - 2] === len) return len;
  return 0;
}

// Reads cards with no wilds left in them. A suit of '*' is a wild standing in, which fits any suit.
function readPlain(ranks, suits, level) {
  const n = ranks.length;
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
  const distinct = [...counts.keys()].sort((a, b) => a - b);
  if (distinct.length === 1) {
    const key = power(distinct[0], level);
    if (n === 1) return { type: 'single', key, size: 1 };
    if (n === 2) return { type: 'pair', key, size: 2 };
    if (n === 3) return { type: 'triple', key, size: 3 };
    return { type: 'bomb', key, size: n };
  }
  if (n === 4 && counts.get(BJ) === 2 && counts.get(RJ) === 2) return { type: 'jokers', key: 0, size: 4 };
  if (n === 5 && distinct.length === 2) {
    const triple = distinct.find((r) => counts.get(r) === 3);
    if (triple) return { type: 'fullhouse', key: power(triple, level), size: 5 };
  }
  if (n === 5 && distinct.length === 5) {
    const top = runTop(distinct, 5);
    if (top) {
      const real = suits.filter((s) => s !== '*');
      const flush = real.every((s) => s === real[0]);
      return { type: flush ? 'sf' : 'straight', key: top, size: 5 };
    }
  }
  if (n === 6 && distinct.length === 3 && distinct.every((r) => counts.get(r) === 2)) {
    const top = runTop(distinct, 3);
    if (top) return { type: 'tube', key: top, size: 6 };
  }
  if (n === 6 && distinct.length === 2 && distinct.every((r) => counts.get(r) === 3)) {
    const top = runTop(distinct, 2);
    if (top) return { type: 'plate', key: top, size: 6 };
  }
  return null;
}

// Types where a wild can stand for more than one card, so the same cards read higher or lower:
// 3 3 4 4 and a wild is a full house of 4s or of 3s.
const SLIDES = new Set(['fullhouse', 'straight', 'sf', 'tube', 'plate']);

// Every way a set of cards can be read, strongest first, keeping the highest reading of each type.
// With `every`, the lower readings of those types are kept too, for a player who wants one.
export function classify(cards, level, every = false) {
  const n = cards.length;
  if (n < 1 || n > 10) return [];
  const rest = cards.filter((c) => !isWild(c, level));
  const wilds = n - rest.length;
  const ranks = rest.map((c) => c.rank);
  const suits = rest.map((c) => c.suit);
  const best = new Map();
  const consider = (r) => {
    if (!r) return;
    const k = every && SLIDES.has(r.type) ? `${r.type}${r.key}` : r.type;
    if (!best.has(k) || best.get(k).key < r.key) best.set(k, r);
  };
  if (wilds === 0) consider(readPlain(ranks, suits, level));
  else if (wilds === 1) {
    for (let a = 2; a <= ACE; a += 1) consider(readPlain([...ranks, a], [...suits, '*'], level));
  } else {
    for (let a = 2; a <= ACE; a += 1) {
      for (let b = a; b <= ACE; b += 1) consider(readPlain([...ranks, a, b], [...suits, '*', '*'], level));
    }
  }
  return [...best.values()].sort((x, y) => tier(y) - tier(x) || y.key - x.key);
}

// Every combination a hand can play, wilds filling gaps. Not deduplicated.
export function allMoves(hand, level) {
  const by = {};
  for (let r = 2; r <= RJ; r += 1) by[r] = [];
  const wilds = [];
  for (const c of hand) (isWild(c, level) ? wilds : by[c.rank]).push(c);
  const W = wilds.length;
  const out = [];
  const push = (type, key, cards) => {
    const m = { type, key, cards, size: cards.length };
    if (cards.some((c) => isWild(c, level))) {
      const readings = classify(cards, level);
      const r = readings.find((x) => x.type === type) || readings[0];
      m.type = r.type;
      m.key = r.key;
    }
    out.push(m);
  };
  const low = (r) => (r === 1 ? ACE : r);

  for (let r = 2; r <= RJ; r += 1) if (by[r].length) push('single', power(r, level), [by[r][0]]);
  if (W && !by[level].length) push('single', LEVEL_POWER, [wilds[0]]);

  for (const n of [2, 3]) {
    for (let r = 2; r <= ACE; r += 1) {
      const have = by[r].length;
      const need = Math.max(0, n - have);
      if (have && need <= W) push(n === 2 ? 'pair' : 'triple', power(r, level), [...by[r].slice(0, n - need), ...wilds.slice(0, need)]);
    }
  }
  for (const r of [BJ, RJ]) if (by[r].length === 2) push('pair', r, [...by[r]]);
  if (W === 2 && !by[level].length) push('pair', LEVEL_POWER, [...wilds]);

  for (let r = 2; r <= ACE; r += 1) {
    const have = by[r].length;
    if (!have) continue;
    for (let n = 4; n <= have + W; n += 1) {
      const need = Math.max(0, n - have);
      push('bomb', power(r, level), [...by[r].slice(0, n - need), ...wilds.slice(0, need)]);
    }
  }
  if (by[BJ].length === 2 && by[RJ].length === 2) push('jokers', 0, [...by[BJ], ...by[RJ]]);

  for (let top = 5; top <= ACE; top += 1) {
    const ranks = [4, 3, 2, 1, 0].map((d) => low(top - d));
    const picked = ranks.map((r) => by[r][0]).filter(Boolean);
    const need = 5 - picked.length;
    if (need <= W && picked.length) {
      // Keep a plain straight plain: swap in another suit if the pick happens to be a flush.
      const flush = () => picked.every((c) => c.suit === picked[0].suit);
      if (flush()) {
        for (let i = 0; i < picked.length; i += 1) {
          const other = by[picked[i].rank].find((c) => c.suit !== picked[i].suit);
          if (other) { picked[i] = other; break; }
        }
      }
      if (!flush()) push('straight', top, [...picked, ...wilds.slice(0, need)]);
    }
    for (const suit of SUITS) {
      const flush = ranks.map((r) => by[r].find((c) => c.suit === suit)).filter(Boolean);
      const miss = 5 - flush.length;
      if (flush.length && miss <= W) push('sf', top, [...flush, ...wilds.slice(0, miss)]);
    }
  }

  const run = (type, top, len, each) => {
    const cards = [];
    let need = 0;
    for (let d = len - 1; d >= 0; d -= 1) {
      const own = by[low(top - d)].slice(0, each);
      cards.push(...own);
      need += each - own.length;
    }
    if (need <= W && cards.length) push(type, top, [...cards, ...wilds.slice(0, need)]);
  };
  for (let top = 3; top <= ACE; top += 1) run('tube', top, 3, 2);
  for (let top = 2; top <= ACE; top += 1) run('plate', top, 2, 3);

  for (let t = 2; t <= ACE; t += 1) {
    const haveT = by[t].length;
    const needT = Math.max(0, 3 - haveT);
    if (!haveT || needT > W) continue;
    for (let p = 2; p <= RJ; p += 1) {
      const haveP = by[p].length;
      if (p === t || !haveP || p === 15 || (p >= BJ && haveP < 2)) continue;
      const needP = Math.max(0, 2 - haveP);
      if (needT + needP > W) continue;
      push('fullhouse', power(t, level), [
        ...by[t].slice(0, 3 - needT), ...wilds.slice(0, needT),
        ...by[p].slice(0, 2 - needP), ...wilds.slice(needT, needT + needP),
      ]);
    }
  }
  return out;
}

// How cards can be played right now, strongest first: every reading on a lead, else the ones
// that beat `current`.
export function readingsFor(cards, level, current) {
  const all = classify(cards, level, true);
  return current ? all.filter((x) => beats(x, current)) : all;
}

export function legalMoves(hand, level, current) {
  const moves = allMoves(hand, level);
  return current ? moves.filter((m) => beats(m, current)) : moves;
}

// Cards a loser may pay as tribute: the highest they hold, never the wild. With more than one
// of that rank, which one goes is theirs to pick, so a straight flush need not be broken.
export function payable(hand, level) {
  const plain = hand.filter((c) => !isWild(c, level));
  const max = Math.max(...plain.map((c) => power(c.rank, level)));
  return plain.filter((c) => power(c.rank, level) === max);
}

// Cards a winner may hand back after tribute: 10 or lower, never the wild.
export function returnable(hand, level) {
  const plain = hand.filter((c) => !isWild(c, level));
  const small = plain.filter((c) => c.rank <= 10);
  if (small.length) return small;
  const min = Math.min(...plain.map((c) => power(c.rank, level)));
  return plain.filter((c) => power(c.rank, level) === min);
}

// The card a bot hands back: a low loner it will not miss.
export function pickReturn(hand, level) {
  const count = new Map();
  for (const c of hand) if (!isWild(c, level)) count.set(c.rank, (count.get(c.rank) || 0) + 1);
  const cost = (c) => {
    const n = count.get(c.rank);
    return (c.rank === level ? 100 : 0) + (n === 1 ? 0 : n === 2 ? 6 : n === 3 ? 9 : 30) + c.rank;
  };
  return returnable(hand, level).reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

// How good a pile looks to a computer player picking one of two in a 1v1 game.
export function pileStrength(cards, level) {
  const count = new Map();
  let score = 0;
  for (const c of cards) {
    count.set(c.rank, (count.get(c.rank) || 0) + 1);
    score += c.rank >= BJ ? 6 : isWild(c, level) ? 6 : c.rank === level ? 3 : c.rank / 14;
  }
  for (const n of count.values()) if (n >= 4) score += 8 + (n - 4) * 4;
  return score;
}

// Levels a 1v1 hand is worth, by the cards the loser is left holding.
export const duelGain = (left) => (left >= 10 ? 3 : left >= 5 ? 2 : 1);

// Hands a pair gets at its own top level before it is sent back to 2.
export const TOP_TRIES = 3;

export class Guandan {
  // humans: seats that pick their own tribute card and the card handed back (the rest do it themselves).
  // top: the level the game is played up to. tribute: whether losers pay tribute between hands.
  // duel: 1v1. Seats 0 and 1 play. The deck is still cut into four piles of 27: each player
  // looks at two of them and keeps one, so the other player's cards are among the 54 never seen.
  constructor(rng = Math.random, { humans = [0, 1, 2, 3], top = ACE, tribute = true, duel = false } = {}) {
    this.rng = rng;
    this.duel = duel;
    this.humans = humans;
    this.top = top;
    this.tributeOn = tribute;
    this.levels = [2, 2];
    this.level = 2;
    this.levelTeam = null;
    this.handNo = 0;
    this.last = null;
    this.deal();
  }

  static restore(data, rng = Math.random) {
    const g = Object.create(Guandan.prototype);
    Object.assign(g, data, { rng });
    return g;
  }

  toJSON() {
    const { rng, ...rest } = this;
    return rest;
  }

  deal() {
    const deck = shuffle(buildDeck(), this.rng);
    if (this.levelTeam !== null) this.level = this.levels[this.levelTeam];
    const piles = [0, 1, 2, 3].map((s) => sortHand(deck.slice(s * HAND_SIZE, (s + 1) * HAND_SIZE), this.level));
    this.handNo += 1;
    this.finished = [];
    this.trick = null;
    this.shown = [null, null, null, null];
    this.passes = 0;
    this.tribute = null;
    this.result = null;
    this.offers = null;
    this.passed = null;
    if (!this.duel) {
      this.hands = piles;
      this.begin();
      return;
    }
    this.hands = [[], [], [], []];
    this.offers = [[piles[0], piles[1]], [piles[2], piles[3]]];
    this.passed = [null, null];
    this.turn = null;
    this.phase = 'pick';
    for (const s of [0, 1]) {
      if (this.humans.includes(s)) continue;
      const [a, b] = this.offers[s];
      this.choose(s, pileStrength(b, this.level) > pileStrength(a, this.level) ? 1 : 0);
    }
  }

  // Seat still to pick one of its two piles (1v1).
  choosing(seat) {
    return this.phase === 'pick' && Boolean(this.offers?.[seat]);
  }

  choose(seat, i) {
    if (!this.choosing(seat)) throw new Error('No hand to pick');
    if (i !== 0 && i !== 1) throw new Error('Pick one of the two hands');
    this.hands[seat] = this.offers[seat][i];
    this.passed[seat] = this.offers[seat][1 - i];
    this.offers[seat] = null;
    if (this.offers.every((o) => !o)) {
      this.offers = null;
      this.begin();
    }
  }

  // Everyone holds their cards: tribute first if the last hand calls for it, then play.
  begin() {
    if (!this.last) {
      this.turn = Math.floor(this.rng() * (this.duel ? 2 : 4));
      this.phase = 'play';
    } else if (!this.tributeOn) {
      this.turn = this.last.order[0];
      this.phase = 'play';
    } else this.startTribute();
  }

  // The losers of the last hand pay their highest card to the winners, who hand a small one back.
  startTribute() {
    const o = this.last.order;
    const banker = o[0];
    const third = o[2];
    const dweller = o[o.length - 1];
    const double = o.length === 4 && team(third) === team(dweller);
    const payers = double ? [third, dweller] : [dweller];
    const t = { pays: [], refused: false, leader: null, payers, picks: {} };
    this.tribute = t;
    const held = (s) => this.hands[s].filter((c) => c.rank === RJ).length;
    const redJokers = payers.reduce((n, s) => n + held(s), 0);
    if (redJokers === 2) {
      t.refused = true;
      // Who showed the red jokers: one payer with both, or the two with one each.
      t.holders = payers.filter((s) => held(s) > 0);
      t.leader = banker;
      this.turn = banker;
      this.phase = 'play';
      return;
    }
    // A payer with a choice of suits picks; a lone highest card, or a computer player, pays at once.
    this.phase = 'tribute';
    for (const s of payers) {
      const opts = payable(this.hands[s], this.level);
      if (!this.humans.includes(s) || opts.every((c) => c.suit === opts[0].suit)) t.picks[s] = opts[0];
    }
    this.settleTribute();
  }

  // Seat still to pick its tribute card.
  paying(seat) {
    return this.phase === 'tribute' && this.tribute.payers.includes(seat) && !this.tribute.picks[seat];
  }

  payTribute(seat, cardId) {
    if (!this.paying(seat)) throw new Error('No tribute to pay');
    const card = payable(this.hands[seat], this.level).find((c) => c.id === cardId);
    if (!card) throw new Error('Tribute is one of your highest cards');
    this.tribute.picks[seat] = card;
    this.settleTribute();
  }

  // Once every payer has a card picked, the cards change hands and the winners hand one back.
  settleTribute() {
    const t = this.tribute;
    if (t.payers.some((s) => !t.picks[s])) return;
    const o = this.last.order;
    const [banker, second, third] = o;
    const dweller = o[o.length - 1];
    const double = t.payers.length === 2;
    const top = (s) => t.picks[s];
    const pw = (c) => power(c.rank, this.level);
    if (!double) {
      t.pays.push({ from: dweller, to: banker, card: top(dweller), back: null });
      t.leader = dweller;
    } else {
      const cards = { [third]: top(third), [dweller]: top(dweller) };
      if (pw(cards[third]) === pw(cards[dweller])) {
        for (const to of [banker, second]) t.pays.push({ from: nextSeat(to), to, card: cards[nextSeat(to)], back: null });
        t.leader = nextSeat(banker);
      } else {
        const hi = pw(cards[third]) > pw(cards[dweller]) ? third : dweller;
        const lo = hi === third ? dweller : third;
        t.pays.push({ from: hi, to: banker, card: cards[hi], back: null }, { from: lo, to: second, card: cards[lo], back: null });
        t.leader = hi;
      }
    }
    for (const p of t.pays) this.move(p.card, p.from, p.to);
    this.phase = 'return';
    for (const p of t.pays) if (!this.humans.includes(p.to)) this.giveBack(p.to, pickReturn(this.hands[p.to], this.level).id);
  }

  move(card, from, to) {
    const i = this.hands[from].findIndex((c) => c.id === card.id);
    if (i < 0) throw new Error('Card is not in that hand');
    this.hands[from].splice(i, 1);
    this.hands[to].push(card);
    sortHand(this.hands[to], this.level);
  }

  // Seat waiting to hand a card back, or null.
  owes(seat) {
    if (this.phase !== 'return') return null;
    return this.tribute.pays.find((p) => p.to === seat && !p.back) || null;
  }

  giveBack(seat, cardId) {
    const p = this.owes(seat);
    if (!p) throw new Error('Nothing to give back');
    const card = returnable(this.hands[seat], this.level).find((c) => c.id === cardId);
    if (!card) throw new Error('Give back a card that is 10 or lower');
    this.move(card, seat, p.from);
    p.back = card;
    if (this.tribute.pays.every((x) => x.back)) {
      this.turn = this.tribute.leader;
      this.phase = 'play';
    }
  }

  active(seat) { return this.hands[seat].length > 0; }

  nextActive(seat) {
    let s = nextSeat(seat);
    while (!this.active(s)) s = nextSeat(s);
    return s;
  }

  // How the selected cards would be read right now, playable readings only.
  readings(cards) {
    return readingsFor(cards, this.level, this.trick?.move);
  }

  // `type` and `key` pick one reading when the cards have several. Without them, the strongest.
  play(seat, ids, type, key) {
    if (this.phase !== 'play' || seat !== this.turn) throw new Error('Not your turn');
    const hand = this.hands[seat];
    const cards = [...new Set(ids)].map((id) => hand.find((c) => c.id === id));
    if (!cards.length || cards.some((c) => !c)) throw new Error('Those cards are not in your hand');
    const options = this.readings(cards);
    if (!options.length) throw new Error(this.trick ? 'That does not beat the cards on the table' : 'Those cards do not go together');
    const reading = (type && options.find((r) => r.type === type && r.key === key))
      || (type && options.find((r) => r.type === type)) || options[0];
    this.hands[seat] = hand.filter((c) => !cards.includes(c));
    if (!this.trick) this.shown = [null, null, null, null];
    const move = { ...reading, cards };
    this.trick = { by: seat, move };
    this.shown[seat] = move;
    this.passes = 0;
    if (!this.active(seat)) {
      this.finished.push(seat);
      if (this.checkEnd()) return move;
    }
    this.turn = this.nextActive(seat);
    return move;
  }

  pass(seat) {
    if (this.phase !== 'play' || seat !== this.turn) throw new Error('Not your turn');
    if (!this.trick) throw new Error('You lead, so play something');
    this.shown[seat] = 'pass';
    this.passes += 1;
    const by = this.trick.by;
    const others = [0, 1, 2, 3].filter((s) => s !== by && this.active(s)).length;
    if (this.passes < others) {
      this.turn = this.nextActive(seat);
      return;
    }
    // Nobody beat it. If the player who made it is already out, their partner leads.
    this.trick = null;
    this.passes = 0;
    this.turn = this.active(by) ? by : partner(by);
  }

  checkEnd() {
    const f = this.finished;
    let order;
    let place;
    let gain;
    if (this.duel) {
      // 1v1: the hand ends when one player is out. The more cards the loser holds, the more it is worth.
      if (!f.length) return false;
      order = [f[0], 1 - f[0]];
      place = 1;
      gain = duelGain(this.hands[order[1]].length);
    } else {
      const teamOut = f.length >= 2 && team(f[0]) === team(f[1]);
      if (!teamOut && f.length < 3) return false;
      const rest = [0, 1, 2, 3].filter((s) => !f.includes(s)).sort((a, b) => this.hands[a].length - this.hands[b].length);
      order = [...f, ...rest];
      place = order.indexOf(partner(order[0]));
      gain = place === 1 ? 3 : place === 2 ? 2 : 1;
    }
    const banker = order[0];
    const t = team(banker);
    const from = this.levels[t];
    // The game is won by winning a hand at the top level that was this team's own to play
    // (they took the hand before it), with the partner not last. Winning the other team's
    // top-level hand only earns the right to play their own next.
    const own = this.levelTeam === null || this.levelTeam === t;
    const won = from === this.top && this.level === this.top && own && place !== 3;
    if (!won) this.levels[t] = Math.min(this.top, from + gain);
    // A pair that plays its own top-level hand and does not win the game has failed it.
    // The third failure sends them back to 2.
    const d = this.levelTeam;
    this.fails ||= [0, 0];
    let reset = null;
    if (!won && d !== null && this.level === this.top && this.levels[d] === this.top) {
      this.fails[d] += 1;
      if (this.fails[d] >= TOP_TRIES) {
        this.levels[d] = 2;
        this.fails[d] = 0;
        reset = d;
      }
    }
    this.levelTeam = t;
    this.last = { order, team: t, gain, from, to: this.levels[t], won, reset, fails: [...this.fails] };
    this.result = this.last;
    this.trick = null;
    this.turn = null;
    this.phase = won ? 'over' : 'done';
    return true;
  }
}
