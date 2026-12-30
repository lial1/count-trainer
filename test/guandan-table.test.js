import test from 'node:test';
import assert from 'node:assert/strict';
import { GuandanTable } from '../public/guandan-table.js';
import { tuning } from '../public/guandan-bot.js';

tuning.sims = 0; // the look-ahead has its own test; whole games here run on the rules alone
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
    else if (g.phase === 'return' || g.phase === 'tribute') for (const s of t.waitingOn()) t.timeout(s);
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
  assert.deepEqual(back.cfg, { timer: 15, top: 14, tribute: true, bots: false, log: true, bank: 0, duel: false }, 'only the timer and the log change mid game');
});

test('anyone at the table can chat, and watchers are marked once the game is on', () => {
  const t = full();
  t.say('a', '  hello   there ');
  assert.equal(t.chat[0].text, 'hello there');
  assert.equal(t.chat[0].name, 'Sam');
  assert.equal(t.chat[0].watching, false);
  assert.throws(() => t.say('nobody', 'hi'), /Join/);
  assert.throws(() => t.say('a', '   '), /message/);
  t.start();
  t.join('w', 'Will');
  t.say('w', 'x'.repeat(500));
  assert.equal(t.chat[1].watching, true);
  assert.equal(t.chat[1].text.length, 200);
  assert.equal(t.view().waiting[0].name, 'Will', 'a late joiner watches');
  assert.deepEqual(t.log.at(-1), { n: t.log.at(-1).n, at: t.log.at(-1).at, k: 'join', name: 'Will', watching: true });
  for (let i = 0; i < 80; i += 1) t.say('a', `m${i}`);
  assert.equal(t.chat.length, 60, 'old messages fall off');
  assert.equal(t.chat.at(-1).text, 'm79');
});

test('the log has every move of a hand, in order, and never a card still in a hand', () => {
  const t = full();
  t.start();
  assert.equal(t.log.find((e) => e.k === 'hand').no, 1);
  const before = t.rev;
  const first = t.game.turn;
  step(t);
  const e = t.log.at(-1);
  assert.equal(e.k, 'play');
  assert.equal(e.lead, true);
  assert.equal(e.name, t.at(first).name);
  assert.ok(t.rev > before);
  let guard = 0;
  while (t.game.phase === 'play' && guard++ < 2000) step(t);
  assert.equal(t.game.phase, 'done');
  const kinds = t.log.map((x) => x.k);
  assert.ok(kinds.includes('pass') && kinds.includes('out'));
  const r = t.log.findLast((x) => x.k === 'result');
  assert.equal(r.names.length, 4);
  assert.equal(r.pair[0], r.names[0]);
  // Every card code in the log is a card that has left a hand, or was paid as tribute.
  const held = new Set(t.game.hands.flat().map((c) => `${c.rank}${c.suit}:${c.id}`));
  const played = t.log.filter((x) => x.k === 'play').flatMap((x) => x.cards.split(' '));
  assert.equal(played.length, 108 - held.size);
  assert.ok(t.log.length <= 140);
  // The next hand writes its header and the tribute.
  t.act('h', { t: 'next' });
  const tail = t.log.slice(-4).map((x) => x.k);
  assert.ok(tail.includes('hand'));
  assert.ok(tail.includes('tribute') || tail.includes('refused'));
  // A table saved before the log existed still opens.
  const old = JSON.parse(JSON.stringify(t));
  delete old.chat; delete old.log; delete old.rev;
  const back = GuandanTable.restore(old);
  back.say('h', 'still here');
  assert.equal(back.chat.length, 1);
});

test('the host can turn the log off, which empties it and stops new lines', () => {
  const t = full();
  assert.equal(t.cfg.log, true, 'on unless turned off');
  t.start();
  step(t);
  assert.ok(t.log.length > 0);
  const rev = t.rev;
  t.setCfg({ log: false });
  assert.equal(t.log.length, 0);
  assert.ok(t.rev > rev, 'everyone is sent the empty log');
  step(t);
  t.say('a', 'chat still works');
  assert.equal(t.log.length, 0);
  assert.equal(t.chat.length, 1);
  t.setCfg({ log: true });
  step(t);
  assert.equal(t.log.length, 1, 'back on mid game, from here on');
  assert.equal(t.cfg.top, 14);
});

test('time bank: a full bank each hand, charged as people think, then only the grace seconds', () => {
  const t = full({ bank: 5 });
  assert.equal(t.cfg.bank, 5);
  assert.equal(new GuandanTable('h', 'Lia', { bank: 7 }).cfg.bank, 0, 'only the listed lengths');
  t.start();
  assert.deepEqual(t.banks, [300000, 300000, 300000, 300000]);
  assert.deepEqual(t.view().g.banks, t.banks);
  assert.equal(t.allowance(1), 310000);
  t.charge(1, 250000);
  assert.equal(t.allowance(1), 60000);
  t.charge(1, 999999);
  assert.equal(t.banks[1], 0);
  assert.equal(t.allowance(1), 10000, 'ten seconds a move once the bank is gone');
  const token = t.turnToken();
  t.setCfg({ bank: 0 });
  assert.equal(t.cfg.bank, 5, 'not changed mid game');
  assert.equal(t.turnToken(), token);
  let guard = 0;
  while (t.game.phase === 'play' && guard++ < 2000) step(t);
  t.act('h', { t: 'next' });
  assert.deepEqual(t.banks, [300000, 300000, 300000, 300000], 'refilled for the next hand');
  const off = full();
  off.start();
  assert.equal(off.view().g.banks, null);
  off.charge(0, 1000);
  assert.equal(off.allowance(0), 10000);
});

test('hands stay hidden during play and are shown to everyone once the hand is over', () => {
  const t = full();
  t.start();
  assert.equal(t.view().g.left, null);
  let guard = 0;
  while (t.game.phase === 'play' && guard++ < 2000) step(t);
  const left = t.view().g.left;
  assert.equal(left.length, 4);
  assert.equal(left.flat().length, t.game.hands.flat().length);
  assert.ok(left.flat().length > 0);
  const lines = t.log.filter((e) => e.k === 'left');
  assert.equal(lines.length, left.filter((h) => h.length).length);
  assert.equal(t.log.at(-1).k, 'left', 'after the result line');
});

test('a guest move carries its own id, and the tribute card still gets through', async () => {
  const { payable, returnable } = await import('../public/guandan-engine.js');
  const t = full();
  t.start();
  const g = t.game;
  g.last = { order: [0, 1, 2, 3], team: 0, gain: 1 };
  g.levelTeam = 0;
  g.deal();
  let n = 0;
  while (g.phase === 'tribute') {
    const s = t.waitingOn()[0];
    t.act(t.at(s).pid, { t: 'pay', card: payable(g.hands[s], g.level)[0].id, id: `move-${n += 1}` });
  }
  if (!g.tribute.refused) {
    assert.equal(g.phase, 'return');
    const s = t.waitingOn()[0];
    assert.throws(() => t.act(t.at(s).pid, { t: 'give', id: 'move-x' }), /10 or lower/, 'the move id is not a card');
    t.act(t.at(s).pid, { t: 'give', card: returnable(g.hands[s], g.level)[0].id, id: 'move-y' });
  }
  assert.equal(g.phase, 'play');
});

test('1v1 table: two seats, a private pick of one of two hands, and the game runs', () => {
  const t = new GuandanTable('h', 'Lia', {}, seeded(4));
  t.join('a', 'Sam');
  t.join('b', 'Max');
  assert.equal(t.seatOf('b'), 2);
  t.setCfg({ duel: true });
  assert.equal(t.seatOf('b'), null, 'the third person stands when the table goes 1v1');
  assert.throws(() => t.sit('b', 2), /No such seat/);
  assert.equal(t.canStart(), true);
  t.start();
  const v = t.view();
  assert.equal(v.g.phase, 'pick');
  assert.deepEqual(v.g.picking, [0, 1]);
  assert.deepEqual(v.g.counts, [null, null, null, null], 'no card counts while hands are being picked');
  assert.equal(JSON.stringify(v).includes('offers'), false, 'piles are never in the shared view');
  assert.equal(v.seats[2], null);
  assert.deepEqual(t.pilesOf('h').offers.map((p) => p.length), [27, 27]);
  assert.equal(t.pilesOf('b'), null, 'a watcher sees no piles');
  assert.throws(() => t.act('b', { t: 'pick', pile: 0 }), /not in this game/);
  t.act('h', { t: 'pick', pile: 1 });
  assert.equal(t.pilesOf('h').offers, null);
  assert.equal(t.pilesOf('h').passed.length, 27);
  t.timeout(1);
  assert.equal(t.game.phase, 'play', 'the timer picks the first pile for a player who is away');
  assert.equal(t.handOf('a').length, 27);
  let guard = 0;
  while (t.game.phase === 'play') { assert.ok((guard += 1) < 3000); step(t); }
  const r = t.game.result;
  assert.equal(t.history.length, 1);
  assert.deepEqual(t.history[0].names, [t.nameAt(r.order[0])]);
  assert.equal(t.view().history[0].no, 1);
});

test('the tally keeps one line a hand, with the log on or off', () => {
  const t = full({ log: false, tribute: false });
  t.start();
  for (let hand = 1; hand <= 2; hand += 1) {
    let guard = 0;
    while (t.game.phase === 'play') { assert.ok((guard += 1) < 5000); step(t); }
    if (t.game.phase === 'over') break;
    const h = t.history[hand - 1];
    const r = t.game.result;
    assert.deepEqual([h.no, h.team, h.from, h.to], [hand, r.team, r.from, r.to]);
    assert.equal(h.names.length, 2);
    assert.equal(h.order.length, 4);
    t.act('h', { t: 'next' });
  }
  assert.ok(t.history.length >= 1);
  assert.equal(t.log.length, 0);
  const back = GuandanTable.restore(JSON.parse(JSON.stringify(t)), seeded(2));
  assert.deepEqual(back.history, t.history);
  t.toLobby();
  t.start();
  assert.equal(t.history.length, 0, 'a new game starts a new tally');
});

test('the host can pause the game: no moves, no computer players, no timeouts until it is on again', () => {
  const t = full({ bots: true });
  t.stand('c');
  t.start();
  const token = t.turnToken();
  t.setPaused(true);
  assert.equal(t.view().paused, true);
  assert.notEqual(t.turnToken(), token, 'the clocks are set again');
  const cards = t.game.hands.map((h) => h.length);
  assert.throws(() => t.act('h', { t: 'pass' }), /paused/);
  assert.equal(t.botStep(), false);
  t.timeout(t.game.turn);
  assert.deepEqual(t.game.hands.map((h) => h.length), cards, 'nothing was played');
  assert.equal(t.log.at(-1).k, 'pause');
  const back = GuandanTable.restore(JSON.parse(JSON.stringify(t)), seeded(2));
  assert.equal(back.paused, true, 'a host refresh keeps it paused');
  t.setPaused(false);
  if (t.isBot(t.game.turn)) assert.equal(t.botStep(), true); else step(t);
  t.setPaused(true);
  t.toLobby();
  assert.equal(t.paused, false);
  assert.throws(() => t.setPaused(true), /No game/);
});
