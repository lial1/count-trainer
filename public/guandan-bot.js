// A plain rule-of-thumb Guandan player. It sheds low cards first, keeps bombs and wilds for when
// they matter, leaves its partner alone, and goes after an opponent who is close to going out.

import { allMoves, beats, isWild, partner, team, tier, LEVEL_POWER, BJ } from './guandan-engine.js';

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

const oneMoveLeft = (hand, level) => hand.length > 0 && allMoves(hand, level).some((m) => m.cards.length === hand.length);

export function chooseMove(g, seat) {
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
  const rivals = [0, 1, 2, 3].filter((s) => team(s) !== team(seat) && g.active(s));
  const rivalMin = Math.min(...rivals.map((s) => g.hands[s].length));
  const mate = partner(seat);
  const mateLeft = g.hands[mate].length;

  if (!g.trick) {
    let best = null;
    let bestScore = -Infinity;
    for (const m of moves) {
      const left = mine - m.cards.length;
      if (left === 0) return m;
      let score = m.cards.length * 2.2 - m.key * 0.9 - cost(m);
      if (tier(m)) score -= 30;
      if (m.type === 'straight') score += m.key * 0.5 + loners(m) * 2.5 - 4;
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
    }
    return best;
  }

  const cur = g.trick.move;
  const by = g.trick.by;
  const legal = moves.filter((m) => beats(m, cur));
  if (!legal.length) return null;
  const out = legal.find((m) => m.cards.length === mine);
  if (out) return out;
  const rank = (m) => m.key + cost(m);
  const plain = legal.filter((m) => !tier(m)).sort((a, b) => rank(a) - rank(b));
  const bombs = legal.filter((m) => tier(m)).sort((a, b) => tier(a) - tier(b) || a.key - b.key);
  const cheap = plain[0];

  if (by === mate) {
    if (tier(cur) || mateLeft <= 3) return null;
    const small = cheap && cur.key <= 9 && cheap.key <= 13 && cost(cheap) === 0 && cheap.cards.length <= 3;
    return small ? cheap : null;
  }

  const theirs = g.hands[by].length;
  const urgent = theirs <= 8 || rivalMin <= 6 || mine <= 8 || (cur.cards.length >= 5 && mine <= 15);
  if (cheap && cost(cheap) < 14) {
    const early = theirs > 12 && mine > 12;
    const spendsTop = cheap.key >= LEVEL_POWER && cheap.cards.length <= 2 && cur.key < 10;
    return early && spendsTop ? null : cheap;
  }
  if (urgent && bombs.length) return bombs[0];
  if (urgent && cheap) return cheap;
  return null;
}
