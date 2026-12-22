// Guandan against three computer players. You are South, North is your partner.

import { Guandan, legalMoves, returnable, isWild, power, team, tier, BJ, RJ } from './guandan-engine.js';
import { chooseMove } from './guandan-bot.js';
import { play as sfx, soundPrefs, setSound } from './sound.js';

const KEY = 'tc-guandan';
const NAMES = ['You', 'East', 'North', 'West'];
const PLACES = ['1st', '2nd', '3rd', 'last'];
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const FACE = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const TYPE = { single: 'single', pair: 'pair', triple: 'triple', fullhouse: 'full house', straight: 'straight', tube: 'tube', plate: 'plate', bomb: 'bomb', sf: 'straight flush', jokers: 'joker bomb' };
const BOT_MS = 800;

const $ = (id) => document.getElementById(id);
const face = (rank) => FACE[rank] || String(rank);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

let g;
let selected = new Set();
let hints = null;
let hintAt = -1;
let message = '';
let timer = null;

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY));
    if (data?.hands?.length === 4) return Guandan.restore(data);
  } catch { /* start fresh */ }
  return new Guandan();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* private window */ }
}

const cardName = (c) => (c.rank === RJ ? 'red joker' : c.rank === BJ ? 'black joker' : `${face(c.rank)}${SUIT[c.suit]}`);

function cardEl(c, tag = 'div') {
  const joker = c.rank >= BJ;
  const red = c.rank === RJ || c.suit === 'H' || c.suit === 'D';
  const node = el(tag, `card${red ? ' red' : ''}${joker ? ' joker' : ''}`);
  if (!joker && c.rank === g.level) node.classList.add('lvl');
  if (isWild(c, g.level)) node.classList.add('wild');
  const corner = el('span', 'corner', joker ? 'JK' : face(c.rank));
  corner.append(el('i', '', joker ? '★' : SUIT[c.suit]));
  node.append(corner, el('span', 'pip', joker ? '★' : SUIT[c.suit]));
  node.setAttribute('aria-label', joker ? cardName(c) : `${face(c.rank)} of ${SUIT_NAME[c.suit]}${isWild(c, g.level) ? ', wild' : ''}`);
  return node;
}

const myTurn = () => g.phase === 'play' && g.turn === 0;
// Nothing has been played yet this hand.
const opening = () => !g.trick && g.shown.every((x) => x === null) && !g.finished.length;

function renderBar() {
  const bar = $('bar');
  bar.textContent = '';
  const chip = (html, on) => {
    const c = el('div', `gd-chip${on ? ' on' : ''}`);
    c.innerHTML = html;
    bar.append(c);
  };
  chip(`Level <b>${face(g.level)}</b>`);
  chip(`Wild <b>${face(g.level)}</b><span class="heart">♥</span>`);
  chip(`You + North <b>${face(g.levels[0])}</b>`, g.levelTeam === 0);
  chip(`East + West <b>${face(g.levels[1])}</b>`, g.levelTeam === 1);
}

function renderSeats() {
  for (const s of [1, 2, 3]) {
    const seat = $(`seat${s}`);
    seat.textContent = '';
    seat.classList.toggle('turn', g.phase === 'play' && g.turn === s);
    const name = el('div', 'gd-name', NAMES[s]);
    if (s === 2) name.append(el('small', '', 'partner'));
    seat.append(name);
    const left = g.hands[s].length;
    const place = g.finished.indexOf(s);
    if (place >= 0) seat.append(el('div', 'gd-place', PLACES[place]));
    else {
      // Counts are only called at 10 cards or fewer.
      const back = el('div', 'gd-back', left <= 10 ? String(left) : '');
      back.setAttribute('aria-label', left <= 10 ? `${left} cards left` : 'More than 10 cards');
      seat.append(back);
    }
  }
}

function renderPlays() {
  for (let s = 0; s < 4; s += 1) {
    const zone = $(`play${s}`);
    zone.textContent = '';
    const shown = g.shown[s];
    zone.classList.toggle('top', Boolean(g.trick && g.trick.by === s));
    if (shown === 'pass') zone.append(el('span', 'gd-pass', 'Pass'));
    else if (shown) {
      const row = el('div', 'cards');
      const order = [...shown.cards].sort((a, b) => (isWild(a, g.level) - isWild(b, g.level)) || a.rank - b.rank);
      for (const c of order) row.append(cardEl(c));
      row.setAttribute('aria-label', `${NAMES[s]}: ${TYPE[shown.type]}`);
      zone.append(row);
    }
  }
}

function tributeLines() {
  const t = g.tribute;
  if (!t) return [];
  if (t.refused) {
    const who = t.payers.map((s) => NAMES[s]).join(' and ');
    return [`${who} ${t.payers.length === 1 && t.payers[0] !== 0 ? 'holds' : 'hold'} both red jokers, so no tribute.`];
  }
  return t.pays.map((p) => {
    const gave = `${NAMES[p.from]} gave ${NAMES[p.to] === 'You' ? 'you' : NAMES[p.to]} the ${cardName(p.card)}`;
    return p.back ? `${gave} and got the ${cardName(p.back)} back.` : `${gave}.`;
  });
}

function renderNotice() {
  const box = $('notice');
  box.textContent = '';
  if (g.phase === 'done' || g.phase === 'over') {
    const r = g.result;
    const us = r.team === 0;
    const names = us ? 'You and North' : 'East and West';
    box.append(el('h3', '', g.phase === 'over' ? `${names} win the game` : us ? 'Your team takes the hand' : 'East and West take the hand'));
    box.append(el('p', '', r.order.map((s, i) => `${NAMES[s]} ${PLACES[i]}`).join(', ')));
    if (g.phase === 'done') {
      box.append(el('p', '', r.to > r.from ? `${names} go up ${r.to - r.from}, to level ${face(r.to)}.` : `${names} stay at ace. Partner has to finish better than last.`));
    }
    return;
  }
  if (opening()) {
    const lines = tributeLines();
    if (lines.length) {
      box.append(el('h3', '', 'Tribute'));
      for (const line of lines) box.append(el('p', '', line));
    }
  }
}

function freshIds() {
  const ids = new Set();
  if (!g.tribute || !opening()) return ids;
  for (const p of g.tribute.pays) {
    if (p.to === 0) ids.add(p.card.id);
    if (p.from === 0 && p.back) ids.add(p.back.id);
  }
  return ids;
}

function renderHand() {
  const box = $('hand');
  box.textContent = '';
  const hand = g.hands[0];
  if (!hand.length) { box.style.height = '0px'; return; }
  const cols = [];
  for (const c of hand) {
    const key = power(c.rank, g.level);
    if (cols.length && cols[cols.length - 1].key === key) cols[cols.length - 1].cards.push(c);
    else cols.push({ key, cards: [c] });
  }
  const width = box.clientWidth;
  const cw = Math.round(Math.max(40, Math.min(56, width / 8.5)));
  const step = cols.length > 1 ? Math.min(cw + 6, (width - cw) / (cols.length - 1)) : 0;
  const down = Math.round(cw * 0.76) + 1;
  const left = (width - (cw + step * (cols.length - 1))) / 2;
  const tallest = Math.max(...cols.map((c) => c.cards.length));
  box.style.setProperty('--cw', `${cw}px`);
  box.style.height = `${(tallest - 1) * down + cw * 1.4 + 14}px`;
  const giving = g.owes(0);
  const allowed = giving ? new Set(returnable(hand, g.level).map((c) => c.id)) : null;
  const fresh = freshIds();
  cols.forEach((col, i) => {
    col.cards.forEach((c, j) => {
      const b = cardEl(c, 'button');
      b.type = 'button';
      b.style.left = `${left + i * step}px`;
      b.style.top = `${12 + j * down}px`;
      b.style.zIndex = String(j + 1);
      if (selected.has(c.id)) b.classList.add('sel');
      if (fresh.has(c.id)) b.classList.add('fresh');
      b.setAttribute('aria-pressed', String(selected.has(c.id)));
      if (allowed && !allowed.has(c.id)) { b.classList.add('dim'); b.disabled = true; }
      b.addEventListener('click', () => tap(c.id));
      box.append(b);
    });
  });
}

function tap(id) {
  if (g.owes(0)) selected = new Set(selected.has(id) ? [] : [id]);
  else if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  message = '';
  hintAt = -1;
  renderHand();
  renderControls();
}

const picked = () => g.hands[0].filter((c) => selected.has(c.id));

function button(label, fn, { primary = false, disabled = false, key = '' } = {}) {
  const b = el('button', `act${primary ? ' primary' : ''}`, label);
  b.type = 'button';
  b.disabled = disabled;
  if (key) b.append(el('kbd', '', key));
  b.addEventListener('click', fn);
  return b;
}

function renderControls() {
  const box = $('controls');
  const status = $('status');
  box.textContent = '';
  status.classList.toggle('bad', Boolean(message));
  const say = (text) => { status.textContent = message || text; };

  if (g.phase === 'over') {
    say('');
    box.append(button('New game', newGame, { primary: true }));
    return;
  }
  if (g.phase === 'done') {
    say('');
    box.append(button('Next hand', nextHand, { primary: true, key: 'Enter' }));
    return;
  }
  const owed = g.owes(0);
  if (owed) {
    say(`Give ${NAMES[owed.from]} back a card, 10 or lower`);
    box.append(button('Give', giveBack, { primary: true, disabled: selected.size !== 1, key: 'Enter' }));
    return;
  }
  if (!myTurn()) {
    const place = g.finished.indexOf(0);
    say(place >= 0 ? `You are out ${PLACES[place]}` : `${NAMES[g.turn]}'s turn`);
    return;
  }
  const cards = picked();
  const options = cards.length ? g.readings(cards) : [];
  const stuck = g.trick && !legalMoves(g.hands[0], g.level, g.trick.move).length;
  say(!g.trick ? 'Your lead' : stuck ? 'Nothing in your hand beats that' : 'Your turn');
  box.append(button('Pass', pass, { disabled: !g.trick, primary: Boolean(stuck), key: 'P' }));
  box.append(button('Hint', hint, { disabled: Boolean(stuck), key: 'H' }));
  // Two wilds can turn the same six cards into a tube or a plate, so the leader picks.
  const plain = options.filter((r) => !tier(r));
  if (!g.trick && !tier(options[0] || {}) && plain.length > 1) {
    for (const r of plain) box.append(button(`Play as ${TYPE[r.type]}`, () => playCards(r.type), { primary: true }));
  } else {
    box.append(button('Play', () => playCards(), { primary: !stuck, disabled: !options.length, key: 'Enter' }));
  }
}

function render() {
  renderBar();
  renderSeats();
  renderPlays();
  renderNotice();
  renderHand();
  renderControls();
}

function settle() {
  selected = new Set();
  hints = null;
  hintAt = -1;
  message = '';
  save();
  render();
  if (g.phase === 'done' || g.phase === 'over') sfx(g.result.team === 0 ? 'win' : 'lose');
  else if (myTurn()) sfx('turn');
  drive();
}

function drive() {
  clearTimeout(timer);
  if (g.phase !== 'play' || g.turn === 0) return;
  // A beat longer before a new lead, so the passes can be read.
  timer = setTimeout(() => {
    const seat = g.turn;
    const m = chooseMove(g, seat);
    if (m) {
      const made = g.play(seat, m.cards.map((c) => c.id), m.type);
      sfx(tier(made) ? 'reveal' : 'deal');
    } else g.pass(seat);
    settle();
  }, g.trick ? BOT_MS : BOT_MS * 1.5);
}

function playCards(type) {
  if (!myTurn()) return;
  try {
    const made = g.play(0, [...selected], type);
    sfx(tier(made) ? 'reveal' : 'deal');
    settle();
  } catch (err) {
    message = err.message;
    renderControls();
  }
}

function pass() {
  if (!myTurn() || !g.trick) return;
  g.pass(0);
  settle();
}

function hint() {
  if (!myTurn()) return;
  if (!hints) {
    const sig = (m) => m.cards.map((c) => c.id).sort((a, b) => a - b).join(',');
    const seen = new Set();
    const first = chooseMove(g, 0);
    const rest = legalMoves(g.hands[0], g.level, g.trick?.move)
      .sort((a, b) => tier(a) - tier(b) || a.key - b.key || a.cards.length - b.cards.length);
    hints = [first, ...rest].filter((m) => m && !seen.has(sig(m)) && seen.add(sig(m)));
  }
  if (!hints.length) return;
  hintAt = (hintAt + 1) % hints.length;
  selected = new Set(hints[hintAt].cards.map((c) => c.id));
  message = '';
  renderHand();
  renderControls();
}

function giveBack() {
  if (!g.owes(0) || selected.size !== 1) return;
  try {
    g.giveBack(0, [...selected][0]);
    sfx('deal');
    settle();
  } catch (err) {
    message = err.message;
    renderControls();
  }
}

function nextHand() {
  if (g.phase !== 'done') return;
  g.deal();
  sfx('deal');
  settle();
}

function newGame() {
  clearTimeout(timer);
  g = new Guandan();
  settle();
}

// New game mid-game takes a second tap, so a stray tap does not throw the game away.
let armed = null;
$('newGame').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (g.phase === 'over' || armed) {
    clearTimeout(armed);
    armed = null;
    b.textContent = 'New game';
    newGame();
    return;
  }
  b.textContent = 'Start over?';
  armed = setTimeout(() => { armed = null; b.textContent = 'New game'; }, 3000);
});

const soundBtn = $('soundBtn');
const showSound = () => {
  const on = soundPrefs().on;
  soundBtn.textContent = on ? '🔊' : '🔇';
  soundBtn.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
  soundBtn.setAttribute('aria-pressed', String(on));
};
soundBtn.addEventListener('click', () => { setSound({ on: !soundPrefs().on }); showSound(); });

$('openRules').addEventListener('click', () => $('rules').showModal());
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close());

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'enter') {
    if (e.target.closest?.('button.act, button.ghost')) return;
    e.preventDefault();
    if (g.phase === 'done') nextHand();
    else if (g.owes(0)) giveBack();
    else playCards();
  } else if (k === 'p') pass();
  else if (k === 'h') hint();
});

let resizing = null;
window.addEventListener('resize', () => {
  clearTimeout(resizing);
  resizing = setTimeout(renderHand, 80);
});

g = load();
showSound();
render();
drive();
