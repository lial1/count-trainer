import test from 'node:test';
import assert from 'node:assert/strict';
import { Guandan, sortHand, classify, readingsFor, beats, allMoves, returnable, payable, buildDeck, team, partner, nextSeat, power, isWild, RJ, BJ, duelGain } from '../public/guandan-engine.js';
import { chooseMove, turnsToEmpty, tuning } from '../public/guandan-bot.js';

const SIMS = tuning.sims;
tuning.sims = 0; // whole games below run on the rules alone; one test further down turns it back on

const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const RANK = { J: 11, Q: 12, K: 13, A: 14, BJ: 16, RJ: 17 };
let nextId = 1000;
// "5S" = five of spades, "10H", "AD", "BJ" / "RJ" = jokers.
const card = (s) => {
  if (s === 'BJ' || s === 'RJ') return { id: nextId++, rank: RANK[s], suit: 'J' };
  const suit = s.slice(-1);
  const r = s.slice(0, -1);
  return { id: nextId++, rank: RANK[r] || Number(r), suit };
};
const cards = (str) => str.split(' ').map(card);
const read = (str, level = 2) => classify(cards(str), level)[0] || null;
const is = (str, type, key, level = 2) => {
  const r = read(str, level);
  assert.ok(r, `${str} should be a ${type}`);
  assert.equal(r.type, type, str);
  if (key !== undefined) assert.equal(r.key, key, str);
};

test('the seven regular combinations', () => {
  is('7S', 'single', 7);
  is('7S 7D', 'pair', 7);
  is('7S 7D 7C', 'triple', 7);
  is('7S 7D 7C 9S 9D', 'fullhouse', 7);
  is('3S 4D 5C 6S 7D', 'straight', 7);
  is('3S 3D 4C 4S 5D 5C', 'tube', 5);
  is('3S 3D 3C 4S 4D 4C', 'plate', 4);
  assert.equal(read('7S 8D'), null);
  assert.equal(read('3S 4D 5C 6S'), null);
  assert.equal(read('3S 3D 4C 4S'), null);
});

test('a red and a black joker are not a pair, two of one colour are', () => {
  assert.equal(read('BJ RJ'), null);
  is('RJ RJ', 'pair', 17);
  is('7S 7D 7C BJ BJ', 'fullhouse', 7);
});

test('the ace runs high or low but a run does not wrap', () => {
  is('AS 2D 3C 4S 5D', 'straight', 5, 9);
  is('10S JD QC KS AD', 'straight', 14, 9);
  assert.equal(read('QS KD AC 2S 3D', 9), null);
  is('AS AD 2C 2S 3D 3C', 'tube', 3, 9);
  is('KS KD KC AS AD AC', 'plate', 14, 9);
  is('AS AD AC 2S 2D 2C', 'plate', 2, 9);
});

test('level cards rank just under the jokers but keep their place in runs', () => {
  assert.equal(power(6, 6), 15);
  is('6S', 'single', 15, 6);
  is('6S 6D', 'pair', 15, 6);
  is('4S 5D 6C 7S 8D', 'straight', 8, 6);
  assert.ok(beats(read('6S', 6), read('AS', 6)));
  assert.ok(beats(read('BJ', 6), read('6S', 6)));
});

test('bombs', () => {
  is('7S 7D 7C 7H', 'bomb', 7);
  is('BJ BJ RJ RJ', 'jokers');
  is('3S 4S 5S 6S 7S', 'sf', 7);
  const four = read('AS AD AC AH');
  const five = read('3S 3D 3C 3H 3S');
  const sf = read('3S 4S 5S 6S 7S');
  const six = read('4S 4D 4C 4H 4S 4D');
  const jokers = read('BJ BJ RJ RJ');
  assert.ok(beats(four, read('KS KD KC 9S 9D')), 'a bomb beats any regular play');
  assert.ok(!beats(read('KS KD KC 9S 9D'), four));
  assert.ok(beats(five, four), 'five small beat four big');
  assert.ok(beats(sf, five) && beats(six, sf), 'straight flush sits between five and six');
  assert.ok(beats(jokers, read('4S 4D 4C 4H 4S 4D 4C 4H')));
  assert.ok(beats(read('9S 9D 9C 9H'), read('8S 8D 8C 8H')) && !beats(read('8S 8D 8C 8H'), read('8S 8D 8C 8H')));
});

test('regular plays only beat the same type', () => {
  assert.ok(beats(read('8S 8D'), read('7S 7D')));
  assert.ok(!beats(read('8S 8D 8C'), read('7S 7D')));
  assert.ok(!beats(read('3S 3D 4C 4S 5D 5C'), read('3S 3D 3C 4S 4D 4C')));
  assert.ok(beats(read('2S 2D 2C 3S 3D', 2), read('AS AD AC KS KD', 2)));
});

test('the heart level card is wild', () => {
  is('6H', 'single', 15, 6);
  is('6H 9S', 'pair', 9, 6);
  is('6H 6H 9S', 'triple', 9, 6);
  is('6H 9S 9D 9C', 'bomb', 9, 6);
  is('3S 4D 5C 6H 7D', 'straight', 7, 6);
  is('3S 4D 5C 7D 6H', 'straight', 7, 6);
  is('3S 4S 5S 6S 6H', 'sf', 7, 6);
  is('9S 9D 6H KS KD', 'fullhouse', 13, 6);
  assert.equal(read('6H BJ', 6), null, 'a wild cannot stand in for a joker');
  assert.equal(read('BJ RJ RJ 6H', 6), null);
  const both = classify(cards('3S 3D 4C 4S 6H 6H'), 6).map((r) => `${r.type}${r.key}`);
  assert.deepEqual(both.sort(), ['plate4', 'tube5'], 'two wilds can make a tube or a plate');
});

test('every generated move reads back as what it claims to be', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const g = new Guandan(seeded(seed), { humans: [] });
    g.level = 2 + (seed % 13);
    for (const hand of g.hands) {
      for (const m of allMoves(hand, g.level)) {
        const r = classify(m.cards, g.level).find((x) => x.type === m.type);
        assert.ok(r, `${m.type} ${m.cards.map((c) => c.rank + c.suit).join(' ')} at level ${g.level}`);
        assert.equal(r.key, m.key);
        assert.equal(new Set(m.cards).size, m.cards.length);
        assert.ok(m.cards.every((c) => hand.includes(c)));
      }
    }
  }
});

test('the deal is 108 cards, 27 each', () => {
  assert.equal(buildDeck().length, 108);
  const g = new Guandan(seeded(3), { humans: [] });
  assert.deepEqual(g.hands.map((h) => h.length), [27, 27, 27, 27]);
  assert.equal(new Set(g.hands.flat().map((c) => c.id)).size, 108);
});

// Plays a hand out with bots in every seat.
function playHand(g) {
  let guard = 0;
  while (g.phase === 'play') {
    const seat = g.turn;
    const m = chooseMove(g, seat);
    if (m) g.play(seat, m.cards.map((c) => c.id), m.type);
    else g.pass(seat);
    assert.ok((guard += 1) < 2000, 'hand should end');
  }
}

test('bots play whole games to the end without breaking a rule', () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const g = new Guandan(seeded(seed * 7), { humans: [] });
    let hands = 0;
    while (g.phase !== 'over') {
      playHand(g);
      hands += 1;
      const { order, gain, team: t } = g.result;
      assert.equal(new Set(order).size, 4);
      assert.equal(gain, [0, 3, 2, 1][order.indexOf(partner(order[0]))]);
      assert.equal(t, team(order[0]));
      assert.ok(g.levels.every((l) => l >= 2 && l <= 14));
      if (g.phase === 'done') {
        g.deal();
        assert.equal(g.level, g.levels[t], 'the next hand is played at the winners level');
        assert.equal(g.phase, 'play', 'bots settle tribute themselves');
        assert.deepEqual(g.hands.map((h) => h.length), [27, 27, 27, 27]);
      }
      assert.ok(hands < 300, 'game should end');
    }
    assert.equal(g.levels[g.result.team], 14);
    assert.notEqual(g.result.order[3], partner(g.result.order[0]), 'cannot win with the partner last');
  }
});

// Starts a new hand after a made-up finishing order, with hands fixed by `stack`.
function afterOrder(order, stack, humans = []) {
  const g = new Guandan(seeded(11), { humans });
  g.last = { order, team: team(order[0]), gain: 1 };
  g.levelTeam = team(order[0]);
  const real = g.startTribute.bind(g);
  g.startTribute = () => { stack(g); real(); };
  g.deal();
  return g;
}
// Hands every card of `rank` to `seats` in turn, then evens the hands back out to 27 with low cards.
function place(g, rank, seats) {
  const found = g.hands.flat().filter((c) => c.rank === rank);
  g.hands = g.hands.map((h) => h.filter((c) => c.rank !== rank));
  found.forEach((c, i) => g.hands[seats[i]].push(c));
  const filler = (h) => h.findIndex((c) => c.rank <= 10 && c.rank !== g.level);
  for (const h of g.hands) {
    while (h.length > 27) {
      const to = g.hands.find((x) => x.length < 27);
      to.push(...h.splice(filler(h), 1));
    }
  }
  g.hands.forEach((h) => sortHand(h, g.level));
}
const placeRedJokers = (g, seats) => place(g, RJ, seats);

test('single tribute: last place pays its best card to first, gets a small one back, and leads', () => {
  const g = afterOrder([1, 0, 3, 2], (x) => placeRedJokers(x, [1, 0]));
  const [p] = g.tribute.pays;
  assert.equal(p.from, 2);
  assert.equal(p.to, 1);
  assert.ok(!isWild(p.card, g.level));
  assert.ok(g.hands[2].every((c) => isWild(c, g.level) || power(c.rank, g.level) <= power(p.card.rank, g.level)), 'it was the highest card');
  assert.ok(p.back.rank <= 10);
  assert.ok(g.hands[2].includes(p.back) && g.hands[1].includes(p.card));
  assert.equal(g.turn, 2);
  assert.deepEqual(g.hands.map((h) => h.length), [27, 27, 27, 27]);
});

test('tribute is refused when the payers hold both red jokers', () => {
  const solo = afterOrder([1, 0, 3, 2], (x) => placeRedJokers(x, [2, 2]));
  assert.ok(solo.tribute.refused);
  assert.equal(solo.turn, 1, 'first place leads');
  const pair = afterOrder([1, 3, 0, 2], (x) => placeRedJokers(x, [0, 2]));
  assert.ok(pair.tribute.refused, 'two losers hold one each');
  assert.deepEqual(solo.tribute.holders, [2], 'the one who held both is named');
  assert.deepEqual(pair.tribute.holders.sort(), [0, 2], 'one each names both');
  assert.equal(pair.turn, 1);
});

test('double tribute: the higher card goes to first place and its payer leads', () => {
  const g = afterOrder([1, 3, 0, 2], (x) => { placeRedJokers(x, [1, 3]); place(x, BJ, [2, 1]); });
  assert.equal(g.tribute.pays.length, 2);
  const toFirst = g.tribute.pays.find((p) => p.to === 1);
  const toSecond = g.tribute.pays.find((p) => p.to === 3);
  assert.equal(toFirst.from, 2, 'seat 2 held the black joker');
  assert.equal(toFirst.card.rank, BJ);
  assert.equal(toSecond.from, 0);
  assert.equal(g.turn, 2);
});

test('double tribute with equal cards: each winner trades with the player on their right', () => {
  const g = afterOrder([1, 3, 0, 2], (x) => { placeRedJokers(x, [1, 3]); place(x, BJ, [0, 2]); });
  for (const p of g.tribute.pays) assert.equal(p.from, nextSeat(p.to));
  assert.equal(g.turn, nextSeat(1));
});

test('a human winner picks the card to hand back, 10 or lower and never the wild', () => {
  const g = afterOrder([0, 1, 2, 3], (x) => placeRedJokers(x, [0, 1]), [0]);
  assert.equal(g.phase, 'return');
  const p = g.owes(0);
  assert.equal(p.from, 3);
  const ok = returnable(g.hands[0], g.level);
  assert.ok(ok.every((c) => c.rank <= 10 && !isWild(c, g.level)));
  const high = g.hands[0].find((c) => c.rank > 10);
  assert.throws(() => g.giveBack(0, high.id));
  g.giveBack(0, ok[0].id);
  assert.equal(g.phase, 'play');
  assert.equal(g.turn, 3);
});

test('when the winner of a trick is already out, their partner leads', () => {
  const g = new Guandan(seeded(5), { humans: [] });
  g.hands = [cards('9S'), cards('3S 4S'), cards('5S 6S'), cards('7S 8S')];
  g.turn = 0;
  g.play(0, [g.hands[0][0].id]);
  assert.deepEqual(g.finished, [0]);
  g.pass(1); g.pass(2); g.pass(3);
  assert.equal(g.trick, null);
  assert.equal(g.turn, 2);
});

test('promotion: 3 levels for first and second, 2 for first and third, 1 for first and last', () => {
  const finish = (plays) => {
    const g = new Guandan(seeded(5), { humans: [] });
    g.hands = [cards('9S'), cards('10S'), cards('JS'), cards('QS')];
    g.turn = plays[0];
    for (const s of plays) {
      if (g.phase !== 'play') break;
      while (g.turn !== s) g.pass(g.turn);
      g.play(s, [g.hands[s][0].id]);
    }
    return g;
  };
  let g = finish([0, 2]);
  assert.equal(g.phase, 'done');
  assert.deepEqual(g.levels, [5, 2]);
  g = finish([0, 1, 2]);
  assert.deepEqual(g.levels, [4, 2]);
  assert.deepEqual(g.result.order, [0, 1, 2, 3]);
  g = finish([0, 1, 3]);
  assert.deepEqual(g.levels, [3, 2]);
});

test('a team at ace wins only by winning a hand at ace with the partner not last', () => {
  const setup = (level) => {
    const g = new Guandan(seeded(5), { humans: [] });
    g.levels = [14, 8];
    g.level = level;
    g.hands = [cards('9S'), cards('10S'), cards('JS'), cards('QS')];
    g.turn = 0;
    return g;
  };
  const lead = (g, s) => { while (g.turn !== s) g.pass(g.turn); g.play(s, [g.hands[s][0].id]); };
  let g = setup(14);
  lead(g, 0); lead(g, 1); lead(g, 2);
  assert.equal(g.phase, 'over');
  g = setup(14);
  lead(g, 0); lead(g, 1); lead(g, 3);
  assert.equal(g.phase, 'done', 'partner came last, so no win yet');
  assert.deepEqual(g.levels, [14, 8]);
  g = setup(8);
  lead(g, 0); lead(g, 2);
  assert.equal(g.phase, 'done', 'the hand was played at the other team level');
  assert.deepEqual(g.levels, [14, 8]);
});

test('a payer with their highest card in two suits picks which one to pay', () => {
  const g = afterOrder([1, 0, 3, 2], (x) => { placeRedJokers(x, [1, 0]); place(x, BJ, [1, 0]); }, [2]);
  const opts = payable(g.hands[2], g.level);
  assert.ok(new Set(opts.map((c) => c.suit)).size > 1, 'the stacked hand has a choice');
  assert.equal(g.phase, 'tribute', 'the hand waits for the pick');
  assert.equal(g.tribute.pays.length, 0);
  assert.equal(g.hands[2].length, 27, 'nothing has moved yet');
  const low = g.hands[2].find((c) => !opts.includes(c));
  assert.throws(() => g.payTribute(2, low.id), /highest/);
  assert.throws(() => g.payTribute(1, opts[0].id), /No tribute/);
  const pick = opts[opts.length - 1];
  g.payTribute(2, pick.id);
  assert.equal(g.tribute.pays[0].card, pick, 'the card they picked is the one paid');
  assert.ok(g.hands[1].includes(pick) || g.tribute.pays[0].back, 'it went to first place');
  assert.equal(g.phase, 'play', 'a computer winner hands a card back at once');
  assert.equal(g.turn, 2);
});

test('a payer whose highest card has one suit pays without being asked', () => {
  const g = afterOrder([1, 0, 3, 2], (x) => placeRedJokers(x, [2, 1]), [0, 1, 2, 3]);
  assert.equal(g.tribute.pays[0].card.rank, RJ);
  assert.equal(g.phase, 'return', 'straight on to the card handed back');
});

test('the game is won only on a top-level hand that was the winners own to play', () => {
  const finish = (levelTeam) => {
    const g = new Guandan(seeded(5), { humans: [] });
    g.levels = [14, 14];
    g.level = 14;
    g.levelTeam = levelTeam;
    g.hands[0] = [];
    g.hands[2] = [];
    g.finished = [0, 2];
    g.checkEnd();
    return g;
  };
  const theirs = finish(1);
  assert.equal(theirs.phase, 'done', 'winning the other pair\'s A hand does not end the game');
  assert.equal(theirs.levelTeam, 0, 'but the next A hand is theirs');
  assert.equal(finish(0).phase, 'over');
});

test('three missed top-level hands of their own send a pair back to 2', () => {
  const g = new Guandan(seeded(7), { humans: [] });
  const miss = (first, second) => {
    g.levels[0] = 14;
    g.level = 14;
    g.levelTeam = 0;
    g.hands = g.hands.map((h, s) => (s === first || s === second ? [] : h.length ? h : [{ id: 1, rank: 3, suit: 'S' }]));
    g.finished = [first, second];
    g.checkEnd();
  };
  g.levels = [14, 5];
  miss(1, 3);
  assert.deepEqual(g.fails, [1, 0]);
  assert.equal(g.levels[0], 14);
  miss(1, 3);
  assert.equal(g.last.reset, null);
  miss(1, 3);
  assert.equal(g.levels[0], 2, 'back to 2 on the third miss');
  assert.equal(g.last.reset, 0);
  assert.deepEqual(g.fails, [0, 0], 'and the count starts over');
  assert.equal(g.phase, 'done');
});

test('winning their own top-level hand with the partner last is a miss too', () => {
  const g = new Guandan(seeded(8), { humans: [] });
  g.levels = [14, 5];
  g.level = 14;
  g.levelTeam = 0;
  g.hands[0] = [];
  g.hands[1] = [];
  g.hands[3] = [];
  g.finished = [0, 1, 3];
  g.checkEnd();
  assert.equal(g.phase, 'done');
  assert.deepEqual(g.fails, [1, 0]);
});

test('1v1: each player sees two piles of 27 and plays one, the other two are never seen', () => {
  const g = new Guandan(seeded(21), { humans: [0, 1], duel: true });
  assert.equal(g.phase, 'pick');
  assert.deepEqual(g.offers.map((o) => o.map((p) => p.length)), [[27, 27], [27, 27]]);
  const ids = new Set(g.offers.flat(2).map((c) => c.id));
  assert.equal(ids.size, 108, 'the four piles are the whole deck');
  assert.throws(() => g.choose(0, 2), /one of the two/);
  assert.throws(() => g.play(0, [g.offers[0][0][0].id]), /turn/);
  const want = g.offers[0][1].map((c) => c.id);
  g.choose(0, 1);
  assert.equal(g.phase, 'pick', 'still waiting on the other player');
  assert.throws(() => g.choose(0, 0), /No hand/);
  g.choose(1, 0);
  assert.equal(g.phase, 'play');
  assert.deepEqual(g.hands[0].map((c) => c.id), want);
  assert.deepEqual(g.hands.map((h) => h.length), [27, 27, 0, 0]);
  assert.deepEqual(g.passed.map((p) => p.length), [27, 27]);
  assert.ok([0, 1].includes(g.turn));
});

test('1v1: computer players play whole games, and a hand is worth more the more cards the loser holds', () => {
  assert.deepEqual([1, 4, 5, 9, 10, 26].map(duelGain), [1, 1, 2, 2, 3, 3]);
  for (let seed = 1; seed <= 6; seed += 1) {
    const g = new Guandan(seeded(seed * 13), { humans: [], duel: true, top: 6 });
    let guard = 0;
    while (g.phase !== 'over') {
      assert.ok((guard += 1) < 20000, 'game should end');
      if (g.phase === 'done') {
        const r = g.result;
        assert.deepEqual([...r.order].sort(), [0, 1]);
        assert.equal(g.hands[r.order[0]].length, 0);
        assert.equal(r.gain, duelGain(g.hands[r.order[1]].length));
        g.deal();
        assert.equal(g.phase, 'play', 'computer players pick, pay and hand back on their own');
        continue;
      }
      assert.ok([0, 1].includes(g.turn));
      const m = chooseMove(g, g.turn);
      if (m) g.play(g.turn, m.cards.map((c) => c.id), m.type);
      else g.pass(g.turn);
    }
    assert.ok(g.result.won);
  }
});

test('1v1 tribute: the loser pays the winner after both have picked a hand', () => {
  const g = new Guandan(seeded(5), { humans: [0, 1], duel: true });
  g.choose(0, 0);
  g.choose(1, 0);
  g.last = { order: [1, 0], team: 1, gain: 1 };
  g.levelTeam = 1;
  g.deal();
  assert.equal(g.phase, 'pick');
  assert.equal(g.tribute, null, 'no tribute until the hands are picked');
  g.choose(0, 0);
  g.choose(1, 1);
  assert.ok(['tribute', 'return', 'play'].includes(g.phase));
  if (g.phase === 'tribute') g.payTribute(0, payable(g.hands[0], g.level)[0].id);
  if (g.tribute.refused) { assert.deepEqual(g.tribute.holders, [0]); return; }
  assert.equal(g.phase, 'return');
  assert.deepEqual([g.tribute.pays[0].from, g.tribute.pays[0].to], [0, 1]);
  g.giveBack(1, returnable(g.hands[1], g.level)[0].id);
  assert.equal(g.phase, 'play');
  assert.equal(g.turn, 0, 'the payer leads');
  assert.deepEqual(g.hands.map((h) => h.length), [27, 27, 0, 0]);
});

test('a bot leads a straight that carries off its loose cards, and keeps a straight flush whole', () => {
  const g = new Guandan(seeded(5), { humans: [] });
  const give = (seat, str) => { g.hands[seat] = cards(str).map((c, i) => ({ ...c, id: 900 + seat * 30 + i })); };
  g.level = 2;
  g.trick = null;
  g.turn = 0;
  give(0, '3S 4D 5C 6S 7D 9H 9S KD KC AS');
  assert.equal(chooseMove(g, 0).type, 'straight');
  give(0, '3S 4S 5S 6S 7S 9H JD KC');
  const m = chooseMove(g, 0);
  assert.ok(m.type !== 'sf' && !m.cards.some((c) => c.suit === 'S'), 'leads a loose card, not a piece of the straight flush');
});

test('a bot counts the plays a hand needs', () => {
  const turns = (str, level = 2) => turnsToEmpty(cards(str), level);
  assert.equal(turns('3S 4D 5C 6S 7D'), 1, 'a straight');
  assert.equal(turns('3S 3D 3C 9S 9D'), 1, 'a full house');
  assert.equal(turns('3S 3D 4C 4S 5D 5H KS'), 2, 'a tube and a single');
  assert.equal(turns('3S 4D 5C 6S 7D 7S 7C 9H'), 3, 'a straight, a pair and a single');
  assert.equal(turns('5S 5D 5C 5H 9S'), 2, 'a bomb and a single');
  assert.equal(turns('9S 2H', 2), 1, 'a wild pairs up a single');
  assert.equal(turns('BJ BJ RJ RJ'), 1, 'four jokers');
});

test('a bot close to out wins the trick with a card nothing beats, then finishes', () => {
  const g = new Guandan(seeded(5), { humans: [] });
  const give = (seat, str) => { g.hands[seat] = cards(str); };
  g.level = 2;
  give(0, 'RJ 6S 6D');
  give(1, '9S 9D 10S JD QS');
  give(2, '3S 3D 8C');
  give(3, 'KS AD 7C 7D');
  g.turn = 0;
  g.trick = { move: { type: 'single', key: 13, size: 1, cards: cards('KS') }, by: 3 };
  assert.equal(chooseMove(g, 0).cards[0].rank, 17, 'red joker takes the lead back');
});

test('a wild that can stand for more than one card lets the player pick the lower reading', () => {
  const names = (str, level, cur) => readingsFor(cards(str), level, cur).map((r) => `${r.type}${r.key}`);
  assert.deepEqual(names('3S 3D 4C 4S 6H', 6), ['fullhouse4', 'fullhouse3']);
  assert.deepEqual(names('4S 5D 6C 7S 2H', 2), ['straight8', 'straight7']);
  assert.deepEqual(names('3S 3D 3C 6H 6H', 6), ['bomb3', 'fullhouse3'], 'a bomb can be played soft as a full house');
  assert.deepEqual(names('9S 6H', 6), ['pair9'], 'a pair reads one way');
  assert.deepEqual(names('6H', 6), ['single15'], 'alone it is a level card');
  const three = { type: 'fullhouse', key: 3, size: 5 };
  assert.deepEqual(names('3S 3D 4C 4S 6H', 6, three), ['fullhouse4'], 'following, only the readings that beat the table');
  assert.equal(classify(cards('3S 3D 4C 4S 6H'), 6).length, 1, 'computer players still see the highest only');

  const g = new Guandan(seeded(5), { humans: [] });
  g.level = 6;
  g.trick = null;
  g.turn = 0;
  g.hands[0] = cards('3S 3D 4C 4S 6H KS');
  const ids = g.hands[0].slice(0, 5).map((c) => c.id);
  assert.equal(g.play(0, ids, 'fullhouse', 3).key, 3, 'played as 3 3 3 4 4');
  g.trick = null;
  g.turn = 0;
  g.hands[0] = cards('3S 3D 4C 4S 6H KS');
  assert.equal(g.play(0, g.hands[0].slice(0, 5).map((c) => c.id), 'fullhouse').key, 4, 'no pick means the highest');
});

test('a bot that looks ahead plays hands to the end without breaking a rule, and gives the same answer twice', () => {
  tuning.sims = SIMS;
  try {
    for (const seed of [3, 8]) {
      const g = new Guandan(seeded(seed), { humans: [] });
      let moves = 0;
      while (g.phase === 'play') {
        const seat = g.turn;
        const m = chooseMove(g, seat);
        const again = chooseMove(g, seat);
        assert.deepEqual(again && again.cards.map((c) => c.id), m && m.cards.map((c) => c.id));
        if (m) g.play(seat, m.cards.map((c) => c.id), m.type, m.key);
        else g.pass(seat);
        moves += 1;
        assert.ok(moves < 2000);
      }
      assert.equal(new Set(g.result.order).size, 4);
    }
  } finally {
    tuning.sims = 0;
  }
});
