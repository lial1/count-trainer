// Table emotes for Guandan: tap a player's name, pick one, and everyone sees it fly across the
// felt. Eric drew the twelve and built the first version in his Jade edition.

import { play } from './sound.js';

const ART = [
  ['敬茶', 'Respect', 'M6 17h24q-2 13-12 13T6 17M10 33h16M13 13q5-4 0-9m8 9q5-4 0-9'],
  ['献花', 'Bravo', 'M18 14C5 0 0 21 13 19C0 31 20 36 18 23C23 37 38 22 24 19C39 13 25 0 21 14C27 0 11 0 18 14ZM19 23l5 11'],
  ['红包', 'Good luck', 'M7 3h22v30H7ZM7 10l11 7 11-7M18 14l5 5-5 5-5-5Z'],
  ['摇扇', 'Cool', 'M18 31 2 12Q18-3 34 12ZM18 31 10 8m8 23V5m0 26 8-23'],
  ['鸡蛋', 'Oops', 'M6 22C6 11 14 3 18 3s12 9 12 19a12 11 0 0 1-24 0ZM7 16l6 3 3-6 5 7 7-5'],
  ['板砖', 'Seriously?', 'M3 15 23 6l10 6v10l-20 9-10-6ZM3 15l10 6 20-9M13 21v10'],
  ['饺子', 'Thanks', 'M3 19Q18-7 33 19C31 34 5 34 3 19ZM3 19q4 5 7 1 4 5 8 1 4 4 8-1 4 4 7-1M10 20l2-5m6 6v-6m8 5-2-5'],
  ['神龙', 'Amazing', 'M4 3l9 7h10l9-7-4 11 5 5-8 3-2 9H13l-2-9-8-3 5-5ZM10 15l5 3m11-3-5 3M14 26h8'],
  ['点烛', 'Alas', 'M13 17h10v13H13ZM9 32h18M18 14Q9 12 19 2q8 10-1 12Z'],
  ['抱拳', 'Well played', 'M4 17l7-9 5 3 8-1 7 8-5 9H10ZM15 12l-4 7 6 3 4-6 4 3M4 29l6-5m22 5-6-5'],
  ['上香', 'Hoping', 'M5 22h26l-6 10H11ZM11 22 7 7m11 15V3m7 19 4-15'],
  ['妙手', 'Brilliant', 'M5 5h26v26H5ZM10 14h7m-4-5v16m-4-3 8-5m3-5h6m-7 5h8m-4-8v15m-4 0h8'],
];
// One emote every few seconds from each seat.
const GAP_MS = 3000;
const icon = (i) => `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="${ART[i][2]}"/></svg>`;

// Whether this browser shows emotes, and whether they make a sound. Both on until turned off.
const pref = (key) => { try { return localStorage.getItem(key) !== 'off'; } catch { return true; } };
export const emotePrefs = () => ({ show: pref('gd-emotes'), sound: pref('gd-emote-sound') });
export function setEmotes({ show, sound }) {
  try {
    if (show !== undefined) localStorage.setItem('gd-emotes', show ? 'on' : 'off');
    if (sound !== undefined) localStorage.setItem('gd-emote-sound', sound ? 'on' : 'off');
  } catch { /* private window */ }
}

const picker = document.createElement('div');
picker.popover = 'auto';
picker.className = 'emotes';
picker.innerHTML = `<b></b>${ART.map(([cn, en], i) => `<button type="button">${icon(i)}<span lang="zh">${cn}</span>${en}</button>`).join('')}`;
document.body.append(picker);

let ready = 0;
const last = new Map();
const seen = new Set();

// Makes a player's name a button that opens the picker. `send` takes the move.
export function profile(node, to, name, send) {
  node.setAttribute('role', 'button');
  node.setAttribute('aria-label', `Send an emote to ${name}`);
  node.tabIndex = 0;
  node.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); node.click(); }
  };
  node.onclick = () => {
    const on = emotePrefs().show;
    const head = picker.querySelector('b');
    head.textContent = on ? `To ${name}` : 'Emotes are off in Settings';
    picker.showPopover();
    const r = node.getBoundingClientRect();
    picker.style.left = `${Math.max(8, Math.min(innerWidth - picker.offsetWidth - 8, r.left + r.width / 2 - picker.offsetWidth / 2))}px`;
    picker.style.top = `${Math.max(8, Math.min(innerHeight - picker.offsetHeight - 8, r.bottom + 6))}px`;
    picker.querySelectorAll('button').forEach((btn, kind) => {
      btn.disabled = !on;
      btn.onclick = () => {
        if (Date.now() < ready) { head.textContent = `Wait ${Math.ceil((ready - Date.now()) / 1000)}s`; return; }
        ready = Date.now() + GAP_MS;
        picker.hidePopover();
        send({ t: 'emote', kind, to });
      };
    });
  };
}

// An emote is three small numbers: which one, from which seat, to which seat.
function valid({ kind, from, to }, view) {
  return [kind, from, to].every(Number.isInteger) && Boolean(ART[kind]) && from !== to && Boolean(view.seats?.[from]) && Boolean(view.seats[to]);
}

// Host side: checks an emote from `from`, passes it on to the table, and shows it here.
export function relay(from, { kind, to }, view, broadcast) {
  const at = Date.now();
  const event = { t: 'emote', kind, to, from, at };
  if (!valid(event, view) || (last.has(from) && at - last.get(from) < GAP_MS)) return;
  last.set(from, at);
  broadcast(event);
  receive(event, view);
}

// Shows an emote flying from the sender to the one it is for.
export function receive(event, view) {
  const prefs = emotePrefs();
  if (!prefs.show || !valid(event, view)) return;
  const { from, to, kind, at } = event;
  const key = `${from}-${at}`;
  if (seen.has(key)) return;
  seen.add(key);
  if (seen.size > 60) seen.delete(seen.values().next().value);
  const pos = (s) => {
    const r = view.anchor(s).getBoundingClientRect();
    return [Math.max(70, Math.min(innerWidth - 70, r.left + r.width / 2)), Math.max(56, Math.min(innerHeight - 60, r.top + r.height / 2))];
  };
  const [x, y] = pos(to);
  const [a, b] = pos(from);
  const token = document.createElement('div');
  token.className = 'flying';
  token.setAttribute('role', 'status');
  token.innerHTML = `${icon(kind)}<span></span>`;
  token.lastChild.textContent = `${view.name(from)} → ${view.name(to)} · ${ART[kind][1]}`;
  token.style.left = `${x}px`;
  token.style.top = `${y}px`;
  document.body.append(token);
  if (prefs.sound) play('emote');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frames = still ? [{ opacity: 1 }, { opacity: 1 }] : [
    { transform: `translate(${a - x}px, ${b - y}px) scale(.45)`, opacity: 0 },
    { transform: `translate(${(a - x) * 0.5}px, ${(b - y) * 0.5 - 42}px) rotate(-10deg)`, opacity: 1, offset: 0.16 },
    { transform: 'none', opacity: 1, offset: 0.32 }, { opacity: 1, offset: 0.8 }, { opacity: 0 },
  ];
  token.animate(frames, 1900).onfinish = () => token.remove();
}
