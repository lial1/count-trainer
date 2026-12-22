import test from 'node:test';
import assert from 'node:assert/strict';
import { GuandanTable } from '../public/guandan-table.js';
import { Guandan, legalMoves } from '../public/guandan-engine.js';

const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const full = (cfg = {}) => {
  const t = new GuandanTable('h', 'Lia', cfg, seeded(4));
  t.join('a', 'Sam');
  t.join('b', 'Max');
  t.join('c', 'Jo');
  return t;
};
const pidAt = (t, seat) => t.at(seat).pid;
// Plays the first legal move for whoever is up, or passes.
function step(t) {
  const g = t.game;
  const seat = g.turn;
  const m = legalMoves(g.hands[seat], g.level, g.trick?.move)[0];
  t.act(pidAt(t, seat), m ? { t: 'play', ids: m.cards.map((c) => c.id), type: m.type } : { t: 'pass' });
}

test('people fill the two teams in turn as they join', () => {
  const t = full();
  assert.deepEqual(t.players.map((p) => p.seat), [0, 1, 2, 3]);
  t.join('d', 'Extra');
  assert.equal(t.seatOf('d'), null, 'a fifth person waits');
  assert.equal(t.view().waiting[0].name, 'Extra');
  assert.throws(() => t.join('e', '   '), /name/);
});

test('players pick their own seat, and a taken seat stays taken', () => {
  const t = new GuandanTable('h', 'Lia');
  t.join('a', 'Sam');
  assert.throws(() => t.sit('a', 0), /taken/);
  t.sit('a', 2);
  assert.equal(t.seatOf('a'), 2, 'same team as the host now');
  t.stand('a');
  assert.equal(t.seatOf('a'), null);
  t.sit('h', 3);
  assert.equal(t.seatOf('h'), 3);
});

test('randomize seats everyone, four at most', () => {
  const t = full();
  t.join('d', 'Extra');
  t.randomize();
  const seats = t.players.map((p) => p.seat).filter((s) => s !== null);
  assert.deepEqual([...seats].sort(), [0, 1, 2, 3]);
  const orders = new Set();
  for (let i = 0; i < 20; i += 1) { t.randomize(); orders.add(t.players.map((p) => p.seat).join()); }
  assert.ok(orders.size > 3, 'the draw changes');
});

test('the game needs four people unless computer players are on', () => {
  const t = new GuandanTable('h', 'Lia');
  t.join('a', 'Sam');
  assert.ok(!t.canStart());
  assert.throws(() => t.start(), /four seats/);
  t.setCfg({ bots: true });
  t.start();
  assert.equal(t.phase, 'game');
  assert.deepEqual(t.game.humans, [0, 1]);
  assert.ok(t.isBot(2) && !t.isBot(0));
  assert.equal(t.view().seats[2].bot, true);
});

test('the shared view never carries a hand', () => {
  const t = full();
  t.start();
  const v = t.view();
  assert.ok(!JSON.stringify(v).includes('"hands"'));
  assert.deepEqual(v.g.counts, [null, null, null, null], 'counts stay hidden above 10');
  assert.equal(t.handOf('a').length, 27);
  assert.equal(t.handOf('nobody').length, 0);
  step(t);
  const shown = t.view().g.shown.flat().filter(Boolean);
  assert.ok(shown.length >= 1, 'played cards are public');
});

test('only the player whose turn it is can move, and only with their own cards', () => {
  const t = full();
  t.start();
  const g = t.game;
  const other = (g.turn + 1) % 4;
  assert.throws(() => t.act(pidAt(t, other), { t: 'play', ids: [g.hands[other][0].id] }), /turn/);
  assert.throws(() => t.act(pidAt(t, g.turn), { t: 'play', ids: [g.hands[other][0].id] }), /not in your hand/);
  assert.throws(() => t.act('stranger', { t: 'pass' }), /not in this game/);
  assert.throws(() => t.sit('a', 1), /already started/);
});

test('a whole game runs through the table, tribute and all', () => {
  const t = full({ top: 6 });
  t.start();
  let guard = 0;
  while (t.game.phase !== 'over') {
    const g = t.game;
    if (g.phase === 'play') step(t);
    else if (g.phase === 'return') for (const s of t.waitingOn()) t.timeout(s);
    else t.act('h', { t: 'next' });
    assert.ok((guard += 1) < 20000);
  }
  assert.equal(t.game.levels[t.game.result.team], 6, 'the game ends at the level the host picked');
  assert.ok(t.game.levels.every((l) => l <= 6));
  t.toLobby();
  assert.equal(t.phase, 'lobby');
  assert.deepEqual(t.players.map((p) => p.seat), [0, 1, 2, 3], 'teams are kept for the next game');
});

test('when the timer runs out the player passes, or leads their lowest card', () => {
  const t = full();
  t.start();
  const g = t.game;
  const leader = g.turn;
  const lowest = g.hands[leader][26];
  const before = t.turnToken();
  t.timeout(leader);
  assert.deepEqual(g.shown[leader].cards, [lowest]);
  assert.notEqual(t.turnToken(), before, 'the timer restarts for the next player');
  const next = g.turn;
  t.timeout(next);
  assert.equal(g.shown[next], 'pass');
  t.timeout((g.turn + 2) % 4);
  assert.equal(g.shown[(g.turn + 2) % 4] === 'pass', (g.turn + 2) % 4 === next, 'a timeout for someone not up does nothing');
});

test('with tribute off, first place leads the next hand', () => {
  const g = new Guandan(seeded(2), { humans: [], tribute: false });
  g.last = { order: [2, 0, 1, 3], team: 0, gain: 3 };
  g.levelTeam = 0;
  g.deal();
  assert.equal(g.phase, 'play');
  assert.equal(g.turn, 2);
  assert.equal(g.tribute, null);
});

test('a saved table picks up where it left off', () => {
  const t = full({ timer: 30 });
  t.start();
  step(t);
  const back = GuandanTable.restore(JSON.parse(JSON.stringify(t)), seeded(9));
  assert.deepEqual(back.view(), t.view());
  assert.deepEqual(back.handOf('b'), t.handOf('b'));
  step(back);
  assert.equal(back.cfg.timer, 30);
  back.setCfg({ timer: 15, top: 6, bots: true });
  assert.deepEqual(back.cfg, { timer: 15, top: 14, tribute: true, bots: false }, 'only the timer changes mid game');
});
