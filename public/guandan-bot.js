// A rule-of-thumb Guandan player. It sheds low cards first, keeps bombs and wilds for when they
// matter, leaves its partner alone, and goes after an opponent who is close to going out. It plans
// the fewest plays to empty its hand and counts which cards are still out.

import { allMoves, beats, isWild, partner, power, team, tier, ACE, LEVEL_POWER, BJ, RJ } from './guandan-engine.js';

// What one extra play to go out is worth when choosing a lead, and when choosing what to beat with.
// Picked by playing these bots against the ones before them (12/28).
const WASTE_LEAD = 10;
const WASTE_FOLLOW = 4;
// Kings, aces, level cards and jokers win the lead back later. Opening with them while the hand is
// still long gives that up, so each step above a queen costs this much on a lead.
const HOLD_HIGH = 4;

// Every number the play turns on, in one place so one can be changed and tried against the rest.
// closeRest: a top card takes the lead back only when one play is left after it (2 lost to 1 by 0.14
// levels a hand). sims: with simCards or fewer in hand, the best simK plays are each played out sims
// times against guessed hands, and one replaces the rule's choice when it does better by simMargin levels.
const P = { len: 2.2, key: 0.9, wasteLead: WASTE_LEAD, wasteFollow: WASTE_FOLLOW, hold: HOLD_HIGH, followCap: 14, bombTheirs: 8, bombRival: 6, bombMine: 8, closeRest: 1, overMate: 1, straight: 1, bombLead: 30, topLead: 40, sims: 20, simK: 3, simCards: 12, simMargin: 0.3 };
// The tests switch the look-ahead off where they play whole games, to stay quick.
export const tuning = P;

const GROUPS = new Set(['single', 'pair', 'triple', 'fullhouse']);

const spot = (c) => `${c.rank}${c.suit}`;

// Cards that sit in a straight flush made without wilds, counted by rank and suit. Spending the
// last copy of one on anything else throws a bomb away.
function flushCards(hand, moves, level) {
  const held = new Map();
  for (const m of moves) {
    if (m.type !== 'sf' || m.cards.some((c) => isWild(c, level))) continue;
    for (const c of m.cards) held.set(spot(c), 0);
  }
  for (const c of hand) if (!isWild(c, level) && held.has(spot(c))) held.set(spot(c), held.get(spot(c)) + 1);
  return held;
}

function costOf(m, counts, level, held) {
  let cost = 0;
  const used = new Map();
  const spent = new Map();
  for (const c of m.cards) {
    if (isWild(c, level)) { cost += 14; continue; }
    if (m.type !== 'sf' && held.has(spot(c))) {
      spent.set(spot(c), (spent.get(spot(c)) || 0) + 1);
      if (spent.get(spot(c)) === held.get(spot(c))) cost += 12;
    }
    used.set(c.rank, (used.get(c.rank) || 0) + 1);
    if (c.rank >= BJ) cost += 6;
    else if (c.rank === level) cost += 4;
  }
  for (const [rank, n] of used) {
    const have = counts.get(rank);
    if (n >= have) continue;
    if (have >= 4 && !tier(m)) cost += 18;
    else cost += GROUPS.has(m.type) ? 4 * (have - n) : 2;
  }
  return cost;
}

/* ---------- planning: how many plays a hand needs ---------- */

// Fewest plays that empty a hand, read off rank counts alone. Runs (straights, tubes, plates) are
// tried in every mix, the rest goes as bombs, full houses, triples, pairs and singles. Wilds join
// whatever they help most. Suits are ignored, so a straight flush counts as a straight.
const planMemo = new Map();

function flat(c, wilds) {
  let bombs = 0;
  let triples = 0;
  let pairs = 0;
  let singles = 0;
  for (let r = 2; r <= ACE; r += 1) {
    if (c[r] >= 4) bombs += 1;
    else if (c[r] === 3) triples += 1;
    else if (c[r] === 2) pairs += 1;
    else if (c[r] === 1) singles += 1;
  }
  if (c[BJ] === 2 && c[RJ] === 2) bombs += 1;
  else for (const j of [BJ, RJ]) { if (c[j] === 2) pairs += 1; else if (c[j] === 1) singles += 1; }
  for (let w = 0; w < wilds; w += 1) {
    if (pairs > triples) { pairs -= 1; triples += 1; } // a pair becomes the triple of a full house
    else if (singles) { singles -= 1; pairs += 1; }
    else if (!bombs && !triples && !pairs) singles += 1;
  }
  return bombs + triples + Math.max(0, pairs - triples) + singles;
}

const at = (r) => (r === 1 ? ACE : r);
const RUNS = [[5, 1], [3, 2], [2, 3]]; // length, cards of each rank

function plan(c, wilds, from) {
  const key = `${c.join('')}|${wilds}|${from}`;
  const known = planMemo.get(key);
  if (known !== undefined) return known;
  let best = flat(c, wilds);
  for (let s = from; s <= ACE; s += 1) {
    for (const [len, each] of RUNS) {
      if (s + len - 1 > ACE) continue;
      let ok = true;
      for (let d = 0; d < len; d += 1) if (c[at(s + d)] < each) { ok = false; break; }
      if (!ok) continue;
      for (let d = 0; d < len; d += 1) c[at(s + d)] -= each;
      best = Math.min(best, 1 + plan(c, wilds, s));
      for (let d = 0; d < len; d += 1) c[at(s + d)] += each;
    }
  }
  if (planMemo.size > 200000) planMemo.clear();
  planMemo.set(key, best);
  return best;
}

export function turnsToEmpty(hand, level) {
  if (!hand.length) return 0;
  const c = new Array(RJ + 1).fill(0);
  let wilds = 0;
  for (const card of hand) { if (isWild(card, level)) wilds += 1; else c[card.rank] += 1; }
  return plan(c, wilds, 1);
}

/* ---------- counting: what is still out there ---------- */

// Every card the bot cannot see is in one of the other three hands. It reads them as one pile, the
// way a player who has counted the table would: what is left, not who holds it.
function unseen(g, seat, level) {
  const c = new Array(RJ + 1).fill(0);
  let wilds = 0;
  for (let s = 0; s < 4; s += 1) {
    if (s === seat) continue;
    for (const card of g.hands[s]) { if (isWild(card, level)) wilds += 1; else c[card.rank] += 1; }
  }
  return { c, wilds };
}

// True when nothing left in the other hands can beat this play short of a bomb.
function isTop(m, out, level) {
  const n = { single: 1, pair: 2, triple: 3, fullhouse: 3 }[m.type];
  if (!n) return false;
  for (let r = 2; r <= RJ; r += 1) {
    if (r === 15 || power(r, level) <= m.key) continue;
    const spare = r >= BJ ? 0 : out.wilds;
    if (out.c[r] && out.c[r] + spare >= n) return false;
  }
  return !(n === 1 && out.wilds && LEVEL_POWER > m.key);
}

const oneMoveLeft = (hand, level) => hand.length > 0 && allMoves(hand, level).some((m) => m.cards.length === hand.length);

function pick(g, seat, options) {
  const hand = g.hands[seat];
  const level = g.level;
  const counts = new Map();
  for (const c of hand) if (!isWild(c, level)) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
  const moves = allMoves(hand, level);
  const held = flushCards(hand, moves, level);
  const cost = (m) => costOf(m, counts, level, held);
  // A straight is worth leading when it carries off cards that would otherwise go one at a time.
  const loners = (m) => m.cards.filter((c) => !isWild(c, level) && counts.get(c.rank) === 1 && c.rank < BJ).length;
  const mine = hand.length;
  const base = turnsToEmpty(hand, level);
  const restOf = (m) => hand.filter((c) => !m.cards.includes(c));
  const after = (m) => turnsToEmpty(restOf(m), level);
  // Plays this move costs beyond the one it takes: 0 when it is part of the shortest way out.
  const waste = (m) => after(m) - (base - 1);
  const out = unseen(g, seat, level);
  const rivals = [0, 1, 2, 3].filter((s) => team(s) !== team(seat) && g.active(s));
  const rivalMin = Math.min(...rivals.map((s) => g.hands[s].length));
  const mate = partner(seat);
  const mateLeft = g.hands[mate].length;

  const closes = (m, n) => !tier(m) && isTop(m, out, level) && after(m) <= n;

  if (!g.trick) {
    let best = null;
    let bestScore = -Infinity;
    for (const m of moves) {
      const left = mine - m.cards.length;
      if (left === 0) return m;
      let score = m.cards.length * P.len - m.key * P.key - cost(m);
      if (tier(m)) score -= P.bombLead;
      const rest = after(m);
      score -= (rest - (base - 1)) * P.wasteLead;
      // Nothing but a bomb beats it and one play is left after: take the lead back and go out.
      const top = !tier(m) && isTop(m, out, level);
      if (top && closes(m, P.closeRest)) score += P.topLead;
      else if (GROUPS.has(m.type) && m.key > 12 && rest > 2) score -= (m.key - 12) * P.hold;
      if (m.type === 'straight') score += (m.key * 0.5 + loners(m) * 2.5 - 4) * P.straight;
      if (left <= 10 && oneMoveLeft(hand.filter((c) => !m.cards.includes(c)), level)) score += tier(m) ? 60 : 25;
      if (m.type === 'single') {
        if (mateLeft === 1) score = 60 - m.key;
        else if (rivalMin === 1) score = -40 + m.key;
      }
      if (m.type === 'pair') {
        if (mateLeft === 2) score += 15;
        else if (rivalMin === 2) score -= 12;
      }
      if (score > bestScore) { bestScore = score; best = m; }
      if (options) options.push({ m, score });
    }
    return best;
  }

  const cur = g.trick.move;
  const by = g.trick.by;
  const legal = moves.filter((m) => beats(m, cur));
  if (!legal.length) return null;
  const finish = legal.find((m) => m.cards.length === mine);
  if (finish) return finish;
  const rank = (m) => m.key + cost(m) + waste(m) * P.wasteFollow;
  const plain = legal.filter((m) => !tier(m)).sort((a, b) => rank(a) - rank(b));
  const bombs = legal.filter((m) => tier(m)).sort((a, b) => tier(a) - tier(b) || a.key - b.key);
  const cheap = plain[0];
  if (options) for (const m of [cheap, plain[1], bombs[0], null]) if (m !== undefined) options.push({ m, score: 0 });

  if (by === mate) {
    if (tier(cur) || mateLeft <= 3) return null;
    const small = P.overMate && cheap && cur.key <= 9 && cheap.key <= 13 && cost(cheap) === 0 && cheap.cards.length <= 3;
    return small ? cheap : null;
  }

  const theirs = g.hands[by].length;
  // Close to out: win the trick with a play nothing but a bomb beats, then finish.
  const closer = plain.find((m) => closes(m, P.closeRest));
  if (closer) return closer;
  const urgent = theirs <= P.bombTheirs || rivalMin <= P.bombRival || mine <= P.bombMine || base <= 3 || (cur.cards.length >= 5 && mine <= 15);
  if (cheap && cost(cheap) < P.followCap) {
    const early = theirs > 12 && mine > 12;
    const spendsTop = cheap.key >= LEVEL_POWER && cheap.cards.length <= 2 && cur.key < 10;
    return early && spendsTop ? null : cheap;
  }
  if (urgent && bombs.length) return bombs[0];
  if (urgent && cheap) return cheap;
  return null;
}

/* ---------- looking ahead: play the hand out before choosing ---------- */

// A small repeatable random source, seeded from the position, so the same position gets the same answer.
function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function copyGame(g, hands) {
  const c = Object.create(Object.getPrototypeOf(g));
  for (const [k, v] of Object.entries(g)) c[k] = Array.isArray(v) ? [...v] : v;
  c.hands = hands;
  return c;
}

// The cards this seat cannot see, dealt out at random to the other seats in the numbers they hold.
function guess(g, seat, rnd) {
  const pool = [];
  for (let s = 0; s < 4; s += 1) if (s !== seat) pool.push(...g.hands[s]);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let at0 = 0;
  return g.hands.map((h, s) => {
    if (s === seat) return [...h];
    const part = pool.slice(at0, at0 + h.length);
    at0 += h.length;
    return part;
  });
}

function playOut(c, seat) {
  let guard = 0;
  while (c.phase === 'play' && guard < 600) {
    guard += 1;
    const s = c.turn;
    const m = pick(c, s);
    if (m) c.play(s, m.cards.map((x) => x.id), m.type, m.key);
    else c.pass(s);
  }
  if (!c.result) return 0;
  return c.result.team === team(seat) ? c.result.gain : -c.result.gain;
}

export function chooseMove(g, seat) {
  const options = P.sims ? [] : null;
  const first = pick(g, seat, options);
  const hand = g.hands[seat];
  if (!P.sims || hand.length > P.simCards || !options.length) return first;
  if (first && first.cards.length === hand.length) return first;
  const same = (a, b) => a === b || (a && b && a.type === b.type && a.key === b.key && a.cards.length === b.cards.length && a.cards.every((c, i) => c === b.cards[i]));
  const ranked = options.sort((a, b) => b.score - a.score);
  const tries = [first];
  for (const o of ranked) {
    if (tries.length >= P.simK + (g.trick ? 1 : 0)) break;
    if (!tries.some((t) => same(t, o.m))) tries.push(o.m);
  }
  if (tries.length < 2) return first;
  const rnd = dice(hand.reduce((n, c) => (n * 31 + c.id * 7 + 3) | 0, g.hands.reduce((n, h) => n * 29 + h.length, 17)));
  const sums = tries.map(() => 0);
  for (let r = 0; r < P.sims; r += 1) {
    const world = guess(g, seat, rnd);
    tries.forEach((m, i) => {
      const c = copyGame(g, world.map((h) => [...h]));
      if (m) c.play(seat, m.cards.map((x) => x.id), m.type, m.key);
      else c.pass(seat);
      sums[i] += playOut(c, seat);
    });
  }
  let best = 0;
  for (let i = 1; i < tries.length; i += 1) if (sums[i] > sums[best]) best = i;
  return (sums[best] - sums[0]) / P.sims > P.simMargin ? tries[best] : first;
}
