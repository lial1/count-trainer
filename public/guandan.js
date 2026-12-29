import { faceArt, fan } from './deck.js';
// Guandan online. One browser hosts and runs the table (guandan-table.js); friends join with the
// invite link. Everything goes through the encrypted room in net.js, and each player's hand goes
// on a private line only that player can read (seal.js).

import { readingsFor, returnable, payable, isWild, power, tier, BJ, RJ, LEVEL_POWER } from './guandan-engine.js';
import { GuandanTable, cleanName, cleanText, TIMERS, TOPS, BANKS, GRACE, RETURN_SECS, PICK_SECS } from './guandan-table.js';
import { openRoom, newKey, validKey } from './net.js';
import { makeIdentity, tagOf, sharedKey, seal, unseal } from './seal.js';
import { profile, receive, relay } from './emotes.js';
import { play as sfx, soundPrefs, setSound } from './sound.js';

const PLACES = ['1st', '2nd', '3rd', 'last'];
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const FACE = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const TYPE = { single: 'single', pair: 'pair', triple: 'triple', fullhouse: 'full house', straight: 'straight', tube: 'tube', plate: 'plate', bomb: 'bomb', sf: 'straight flush', jokers: 'joker bomb' };
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PING_MS = 8000;
const AWAY_MS = 25000;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const face = (rank) => FACE[rank] || String(rank);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
const hostKey = (c) => `gd-host-${c}`;
const roomKey = (c) => `gd-key-${c}`;

let pid = store.get('tc-pid');
if (!pid) { pid = crypto.randomUUID(); store.set('tc-pid', pid); }
// ?as=2 makes this tab a separate player, so two people can share one browser.
const ALT = (new URLSearchParams(location.search).get('as') || '').replace(/[^a-z0-9]/gi, '').slice(0, 8);
if (ALT) pid = `${pid}:${ALT}`;
const NAME_KEY = ALT ? `gd-name-${ALT}` : 'gd-name';

const S = {
  role: null, code: '', key: '', id: null, room: null, net: 'connecting',
  view: null, seat: null, hand: [], piles: null,
  // host
  table: null, seen: new Map(), links: new Map(), peers: new Map(), acks: new Map(), token: null, deadline: 0, turnTimer: 0, botTimer: 0,
  // guest
  hostPub: '', hostSecret: null, stateAt: 0, youAt: 0, lastState: 0, hostAt: 0, recvAt: 0, n: 0, pending: null,
  queue: Promise.resolve(),
  selected: new Set(), flash: '', flashTimer: 0, lobbySig: '', endArm: false,
  heard: ['', '', '', ''], wasMyTurn: false, heardResult: 0,
  // chat and log
  feed: { chat: [], log: [], rev: 0 }, feedAt: 0, feedRev: -1, beats: 0,
  tab: ['log', 'tally'].includes(store.get('gd-tab')) ? store.get('gd-tab') : 'chat', sideOpen: window.innerWidth >= 900 && (store.get('gd-side') ?? false), readN: 0, sideSig: '',
};

/* ---------- timers ---------- */

// Browsers slow a hidden tab's timers to as little as one a minute, which would stall the turn
// timer, the computer players and the host's heartbeat. A worker's timers keep their pace.
const jobs = new Map();
let jobN = 0;
let clock = null;
try {
  const src = 'const t=new Map();onmessage=(e)=>{const[id,ms]=e.data;if(ms<0){clearTimeout(t.get(id));t.delete(id);}else t.set(id,setTimeout(()=>{t.delete(id);postMessage(id);},ms));};';
  clock = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  clock.onmessage = (e) => { const fn = jobs.get(e.data); jobs.delete(e.data); fn?.(); };
  clock.onerror = () => { clock = null; for (const [id, fn] of jobs) { jobs.delete(id); setTimeout(fn, 1000); } };
} catch { clock = null; }

function later(fn, ms) {
  if (!clock) return setTimeout(fn, ms);
  jobN += 1;
  jobs.set(jobN, fn);
  clock.postMessage([jobN, ms]);
  return jobN;
}

function cancel(id) {
  if (!id) return;
  if (jobs.delete(id)) clock?.postMessage([id, -1]);
  else clearTimeout(id);
}

function every(fn, ms) {
  const tick = () => { later(tick, ms); fn(); };
  later(tick, ms);
}

/* ---------- start ---------- */

async function boot() {
  S.id = await makeIdentity();
  const [rawCode = '', rawKey = ''] = location.hash.slice(1).split('.');
  const code = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) { nameCard('create'); return; }
  S.code = code;
  const saved = ALT ? null : store.get(hostKey(code));
  if (!saved) {
    if (!validKey(rawKey)) { card('<h2>Bad invite link</h2><p class="lede">This link is missing its key. Ask for the invite link again.</p>'); return; }
    S.key = rawKey;
    if (cleanName(store.get(NAME_KEY))) startGuest();
    else nameCard('join');
    return;
  }
  // Only one tab can host a table. If it is already open here, say so instead of fighting over it.
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel(`gd-host-${code}`) : null;
  let taken = false;
  if (bc) {
    bc.onmessage = (e) => { if (e.data === 'here') taken = true; };
    bc.postMessage('who');
  }
  setTimeout(() => {
    bc?.close();
    if (taken) { card('<h2>Already open</h2><p class="lede">This table is open in another tab in this browser. Use that tab.</p>'); return; }
    let key = store.get(roomKey(code));
    if (!validKey(key || '')) { key = newKey(); store.set(roomKey(code), key); }
    history.replaceState(null, '', `#${code}.${key}`);
    startHost(code, key, GuandanTable.restore(saved));
  }, 300);
}
window.addEventListener('hashchange', () => location.reload());

function card(html) {
  $('tableView').hidden = true;
  $('lobby').hidden = false;
  $('lobbyCard').innerHTML = html;
}

function nameCard(mode) {
  const name = cleanName(store.get(NAME_KEY));
  card(`
    <form id="nameForm" data-mode="${mode}">
      <div class="eyebrow">01 &nbsp; / &nbsp; 掼蛋</div><h2>Guandan</h2>
      <p class="lede">${mode === 'create' ? 'Team up for 2v2, play one-on-one, or practice against three bots.' : 'You have been invited to a table.'}</p>
      <label for="nameIn">Your name</label>
      <input class="in" id="nameIn" maxlength="16" autocomplete="nickname" value="${esc(name)}" placeholder="Enter a nickname" required>
      <button class="act primary" type="submit">${mode === 'create' ? 'Create table' : 'Join table'}</button>
      ${mode==='create'?'<button type="button" class="act" id="practice">Practice with bots</button>':''}
    </form>`);
  if(matchMedia('(pointer:fine)').matches)$('nameIn').focus();
}

document.addEventListener('click',e=>{
  if(e.target.id!=='practice') return;
  const name=cleanName($('nameIn').value)||'Player';
  const table=new GuandanTable(pid,name,{bots:true,duel:false});
  table.start();
  startHost('practice', '', table, true);
});

function createTable(name) {
  const code = Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => ALPHA[n % ALPHA.length]).join('');
  const key = newKey();
  store.set(roomKey(code), key);
  history.replaceState(null, '', `#${code}.${key}`);
  startHost(code, key, new GuandanTable(pid, name, store.get('gd-cfg') || {}));
}

/* ---------- host ---------- */

async function startHost(code, key, table, practice=false) {
  S.role = 'host';
  S.code = code;
  S.key = key;
  S.table = table;
  if(practice){
    S.practice=true;
    S.sideOpen=false;
    S.tab='log';
    $('openSide').textContent='History';
    S.net='online';
    document.body.classList.add('practice');
    publish();
    return;
  }
  S.net = 'connecting';
  if ('BroadcastChannel' in window) {
    S.hostChannel = new BroadcastChannel(`gd-host-${code}`);
    S.hostChannel.onmessage = (e) => { if (e.data === 'who') S.hostChannel.postMessage('here'); };
  }
  publish();
  S.room = await openRoom(code, key, {
    subs: ['in'],
    onStatus: (st) => { const was = S.net; S.net = st; if (st === 'online' && was !== 'online') { S.feedRev = -1; publish(false); } else draw(); },
    onMessage: (_, m) => { S.queue = S.queue.then(() => onHostMsg(m)).catch(() => {}); },
  });
  // Re-send the table now and then, so players can tell the host is still here.
  // The chat and log only go out when they change, plus now and then in case a broker missed them.
  every(() => {
    S.beats += 1;
    if (S.beats % 5 === 0) S.feedRev = -1;
    publish(false, false);
  }, PING_MS);
}

// Starts the turn timer and wakes computer players whenever the table waits on someone new.
function arm() {
  const t = S.table;
  const token = t.turnToken();
  if (token === S.token) return;
  S.token = token;
  cancel(S.turnTimer);
  cancel(S.botTimer);
  S.deadline = 0;
  // Whoever was thinking pays for it out of their time bank.
  if (S.thinking) t.charge(S.thinking.seat, Date.now() - S.thinking.at);
  S.thinking = null;
  // Paused: nobody is on the clock and the computer players wait.
  if (t.paused) return;
  const people = t.waitingOn().filter((s) => !t.isBot(s));
  let ms = 0;
  if (people.length && t.cfg.bank) {
    if (t.game.phase === 'play') {
      ms = t.allowance(people[0]);
      S.thinking = { seat: people[0], at: Date.now() };
    } else ms = (t.game.phase === 'pick' ? PICK_SECS : RETURN_SECS) * 1000;
  } else if (people.length && t.cfg.timer) ms = (t.game.phase === 'pick' ? PICK_SECS : t.cfg.timer) * 1000;
  if (ms) {
    S.deadline = Date.now() + ms;
    S.turnTimer = later(() => {
      for (const s of people) { try { t.timeout(s); } catch { /* they moved first */ } }
      publish();
    }, ms);
  }
  if (t.game?.phase === 'play' && t.isBot(t.game.turn)) {
    S.botTimer = later(() => {
      try { t.botStep(); } catch { /* table changed */ }
      publish();
    }, t.game.trick ? 900 : 1400);
  }
}

function publish(save = true, priv = true) {
  const t = S.table;
  if (save && !S.practice) store.set(hostKey(S.code), t);
  arm();
  const now = Date.now();
  const online = new Set([pid, ...[...S.seen].filter(([, at]) => now - at < AWAY_MS).map(([id]) => id)]);
  const tags = new Map([[pid, S.id.tag], ...[...S.peers].map(([id, link]) => [id, link.tag])]);
  S.view = { ...t.view({ online, tags, deadline: S.deadline }), hostPub: S.id.pub };
  S.seat = t.seatOf(pid);
  S.hand = t.handOf(pid);
  S.piles = t.pilesOf(pid);
  S.room?.publish('state', { t: 'state', view: S.view, at: now }, true);
  S.feed = t.feed();
  if (S.room?.online && S.feed.rev !== S.feedRev) {
    S.feedRev = S.feed.rev;
    S.room.publish('feed', { t: 'feed', ...S.feed, at: now }, true);
  }
  if (priv) for (const p of t.players) if (p.pid !== pid) tellHand(p, now);
  draw();
}

async function tell(who, data) {
  const link = S.peers.get(who);
  if (!link || !S.room) return;
  S.room.publish(`to/${link.tag}`, await seal(link.key, data));
}

// A player's own seat and cards, plus the last move of theirs that went through.
function tellHand(p, now = Date.now()) {
  tell(p.pid, { t: 'you', seat: p.seat, hand: S.table.handOf(p.pid), piles: S.table.pilesOf(p.pid), ack: S.acks.get(p.pid) || '', at: now });
}

async function onHostMsg(m) {
  if (!m || typeof m.pub !== 'string' || m.pub.length > 200) return;
  let link = S.links.get(m.pub);
  if (!link) {
    try { link = { key: await sharedKey(S.id.privateKey, m.pub), tag: await tagOf(m.pub), n: 0 }; } catch { return; }
    if (S.links.size > 60) S.links.clear();
    S.links.set(m.pub, link);
  }
  let msg;
  try { msg = await unseal(link.key, m); } catch { return; }
  // The counter stops an old move from being sent again by someone else at the table.
  if (!msg || typeof msg.pid !== 'string' || !(msg.n > link.n)) return;
  link.n = msg.n;
  const who = msg.pid.slice(0, 64);
  if (who === pid) return;
  const fresh = S.peers.get(who) !== link;
  S.peers.set(who, link);
  const away = !S.seen.has(who) || Date.now() - S.seen.get(who) > AWAY_MS;
  S.seen.set(who, Date.now());
  if (msg.t === 'emote') return react(who,msg);
  if (msg.t === 'ping') {
    if (fresh || away) publish(false);
    return;
  }
  // A move is sent again until we answer it, so one that already went through is only answered again.
  const id = typeof msg.id === 'string' ? msg.id.slice(0, 24) : '';
  if (id && S.acks.get(who) === id) {
    const p = S.table.player(who);
    if (p) tellHand(p);
    return;
  }
  try { apply(who, msg); } catch (e) {
    tell(who, { t: 'err', text: e.message, id });
    if (fresh) publish(false);
    return;
  }
  if (id) S.acks.set(who, id);
  publish();
}

function apply(who, msg) {
  const t = S.table;
  const host = who === pid;
  if (msg.t === 'hello') t.join(who, msg.name);
  else if (msg.t === 'chat') t.say(who, msg.text);
  else if (msg.t === 'sit') t.sit(who, Number(msg.seat));
  else if (msg.t === 'stand') t.stand(who);
  else if (['play', 'pass', 'give', 'pay', 'pick', 'next'].includes(msg.t)) t.act(who, msg);
  else if (!host) throw new Error('Only the host can do that');
  else if (msg.t === 'cfg') { t.setCfg(msg.cfg); store.set('gd-cfg', t.cfg); }
  else if (msg.t === 'shuffle') t.randomize();
  else if (msg.t === 'kick') t.remove(Number(msg.seat));
  else if (msg.t === 'start') t.start();
  else if (msg.t === 'lobby') t.toLobby();
  else if (msg.t === 'pause') t.setPaused(msg.on);
}

/* ---------- guest ---------- */

async function startGuest() {
  S.role = 'guest';
  draw();
  S.room = await openRoom(S.code, S.key, {
    subs: ['state', 'feed', `to/${S.id.tag}`],
    onStatus: (st) => {
      if (st === 'online') hello();
      else S.net = 'connecting';
      draw();
    },
    onMessage: (topic, m) => { S.queue = S.queue.then(() => onGuestMsg(topic, m)).catch(() => {}); },
  });
  every(() => {
    if (!S.room?.online) return;
    send({ t: 'ping' }, true);
    const away = !S.lastState || Date.now() - S.lastState > AWAY_MS;
    if (away && S.net !== 'away') { S.net = 'away'; draw(); }
  }, PING_MS);
}

async function onGuestMsg(topic, m) {
  if (topic === 'state') {
    // Two brokers can deliver out of order. Keep the newest table.
    if (!m || m.t !== 'state' || !m.view || m.at < S.stateAt) return;
    S.stateAt = m.at;
    if (m.view.hostPub !== S.hostPub) {
      S.hostSecret = await sharedKey(S.id.privateKey, m.view.hostPub);
      S.hostPub = m.view.hostPub;
      hello();
    }
    S.view = m.view;
    S.hostAt = m.at;
    S.recvAt = Date.now();
    S.lastState = Date.now();
    S.net = 'online';
    draw();
    return;
  }
  if (topic === 'feed') {
    if (!m || m.t !== 'feed' || !Array.isArray(m.chat) || !Array.isArray(m.log) || m.at < S.feedAt) return;
    S.feedAt = m.at;
    S.feed = { chat: m.chat, log: m.log, rev: m.rev };
    drawSide();
    return;
  }
  if (!S.hostSecret) return;
  let msg;
  try { msg = await unseal(S.hostSecret, m); } catch { return; }
  if (msg.t === 'emote') return receive(msg,tableView());
  if (msg.t === 'you') {
    if (S.pending && msg.ack === S.pending.msg.id) settle();
    if (msg.at < S.youAt) return;
    S.youAt = msg.at;
    S.seat = msg.seat;
    S.hand = Array.isArray(msg.hand) ? msg.hand : [];
    S.piles = msg.piles || null;
    draw();
  } else if (msg.t === 'err') {
    if (S.pending && msg.id === S.pending.msg.id) settle();
    flash(msg.text);
  }
}

// The host answered the move we were sending.
function settle() {
  S.pending = null;
  draw();
}

// A guest's move is sent again every second or two until the host answers it, so one lost on
// the way (or sent while the host was cut off) still lands, and the player can see it is on its way.
const MOVES = ['play', 'pass', 'give', 'pay', 'pick', 'next'];
every(() => {
  if (!S.pending) return;
  send(S.pending.msg, true);
  if (S.view?.phase === 'game') renderStatus(S.view);
}, 1500);

function sendingNote() {
  if (!S.pending) return '';
  const secs = (Date.now() - S.pending.at) / 1000;
  if (secs < 1) return '';
  return secs < 8 ? 'Sending your move…' : 'Still sending your move. The host is not answering, it will go through when they are back';
}

function hello() {
  send({ t: 'hello', name: cleanName(store.get(NAME_KEY)) }, true);
}

async function send(msg, quiet = false) {
  if (!S.room?.online || !S.hostSecret) {
    if (!quiet) flash('Not connected to the table yet');
    return;
  }
  S.n = Math.max(S.n + 1, Date.now());
  const sealed = await seal(S.hostSecret, { ...msg, pid, n: S.n });
  S.room.publish('in', { pub: S.id.pub, ...sealed });
}

// A move by whoever is at this browser.
function tableView(){
  return { seats:S.view?.g && S.view.seats, name:s=>nameOf(S.view,s),
    anchor:s=>rel(s)===0?$('hand'):$('seat'+rel(s)) };
}
function react(who,msg){
  relay(S.table.seatOf(who),msg,tableView(),event=>{
    for(const id of S.peers.keys())if(S.table.player(id))tell(id,event);
  });
}
function act(msg) {
  if (S.role === 'host') {
    if(msg.t==='emote')return react(pid,msg);
    try { apply(pid, msg); } catch (e) { flash(e.message); return; }
    publish();
  } else if (MOVES.includes(msg.t)) {
    S.pending = { msg: { ...msg, id: crypto.randomUUID().slice(0, 12) }, at: Date.now() };
    send(S.pending.msg);
  } else send(msg);
}

function flash(text) {
  S.flash = text;
  clearTimeout(S.flashTimer);
  S.flashTimer = setTimeout(() => { S.flash = ''; draw(); }, 4000);
  draw();
}

/* ---------- lobby ---------- */

const isHost = () => S.role === 'host';
const inviteUrl = () => `${location.origin}${location.pathname}#${S.code}.${S.key}`;
const netNote = () => (S.net === 'away' ? 'The host is away' : S.net !== 'online' ? 'Connecting…' : '');

function draw() {
  const v = S.view;
  $('openSettings').hidden = !v;
  $('openSide').hidden = !v;
  drawSide();
  if (!v) { card('<h2>Guandan</h2><p class="lede">Connecting to the table…</p>'); return; }
  if (v.phase === 'lobby') renderLobby(v);
  else {
    S.lobbySig = '';
    $('lobby').hidden = true;
    $('tableView').hidden = false;
    renderGame(v);
  }
}

function cfgLine(cfg) {
  return [
    ...(cfg.duel ? ['1v1'] : []),
    cfg.bank ? `${cfg.bank} min each a hand, then ${GRACE}s a move` : cfg.timer ? `${cfg.timer}s a turn` : 'No turn timer',
    `Play to ${cfg.top === 14 ? 'ace' : face(cfg.top)}`,
    cfg.tribute ? 'Tribute on' : 'Tribute off',
    cfg.log ? 'Log on' : 'Log off',
  ].join(' · ');
}

function renderLobby(v) {
  // The table is re-sent every few seconds. Only redraw when something changed, so an open menu stays open.
  const sig = JSON.stringify([v.seats, v.waiting, v.cfg, v.canStart, S.role, S.flash, netNote()]);
  $('tableView').hidden = true;
  $('lobby').hidden = false;
  if (sig === S.lobbySig) return;
  S.lobbySig = sig;
  const host = isHost();
  const hostName = v.seats.concat(v.waiting).find((p) => p?.host)?.name || 'the host';
  const slot = (s) => {
    const p = v.seats[s];
    if (!p) return `<button class="slot open" data-sit="${s}">Sit here</button>`;
    const mine = p.tag === S.id.tag;
    const side = mine ? '<button class="ghost" data-stand>Leave</button>'
      : host ? `<button class="ghost" data-kick="${s}" aria-label="Remove ${esc(p.name)}">✕</button>` : '';
    return `<div class="slot${mine ? ' me' : ''}${p.online ? '' : ' away'}"><span>${esc(p.name)}${p.host ? ' <b title="Host">★</b>' : ''}</span>${side}</div>`;
  };
  const opt = (vals, cur, fmt) => vals.map((x) => `<option value="${x}" ${x === cur ? 'selected' : ''}>${fmt(x)}</option>`).join('');
  const settings = host ? `
    <div class="grid2">
      <div><label for="cfgTimer">Turn timer</label><select class="in" id="cfgTimer" ${v.cfg.bank ? 'disabled' : ''}>${opt(TIMERS, v.cfg.timer, (x) => (x ? `${x} seconds` : 'Off'))}</select></div>
      <div><label for="cfgBank">Time bank</label><select class="in" id="cfgBank">${opt(BANKS, v.cfg.bank, (x) => (x ? `${x} min a hand` : 'Off'))}</select></div>
      <div><label for="cfgTop">Play to</label><select class="in" id="cfgTop">${opt(TOPS, v.cfg.top, (x) => (x === 14 ? 'Ace' : face(x)))}</select></div>
    </div>
    <label class="check-row"><input type="checkbox" id="cfgDuel" ${v.cfg.duel ? 'checked' : ''}> 1v1 (two players, each picks one of two hands)</label>
    <label class="check-row"><input type="checkbox" id="cfgTribute" ${v.cfg.tribute ? 'checked' : ''}> Tribute between hands</label>
    <label class="check-row"><input type="checkbox" id="cfgLog" ${v.cfg.log ? 'checked' : ''}> Log of every move</label>
    <label class="check-row"><input type="checkbox" id="cfgBots" ${v.cfg.bots ? 'checked' : ''}> ${v.cfg.duel ? 'Computer player in the empty seat' : 'Computer players in empty seats'}</label>`
    : `<p class="lede cfg">${cfgLine(v.cfg)}</p>`;
  $('lobbyCard').innerHTML = `
    <h2>Guandan</h2>
    <div class="teams">
      <div class="team"><h3>${v.cfg.duel ? 'Player 1' : 'Team 1'}</h3>${slot(0)}${v.cfg.duel ? '' : slot(2)}</div>
      <div class="team"><h3>${v.cfg.duel ? 'Player 2' : 'Team 2'}</h3>${slot(1)}${v.cfg.duel ? '' : slot(3)}</div>
    </div>
    ${v.waiting.length ? `<p class="lede waiting">Not seated: ${v.waiting.map((p) => esc(p.name)).join(', ')}</p>` : ''}
    <div class="lobby-row">
      <button class="act" id="copyInvite">Copy invite link</button>
      ${host ? `<button class="act" id="shuffle">${v.cfg.duel ? 'Randomize seats' : 'Randomize teams'}</button>` : ''}
    </div>
    ${settings}
    ${host ? `<button class="act primary" id="start" ${v.canStart ? '' : 'disabled'}>Start game</button>` : `<p class="lede">Waiting for ${esc(hostName)} to start</p>`}
    <p class="err">${esc(S.flash || netNote())}</p>`;
}

/* ---------- chat, who is watching, log ---------- */

const watchers = (v) => (v?.phase === 'game' ? v.waiting.filter((p) => p.online).map((p) => p.name) : []);
const unpack = (code) => ({ rank: parseInt(code, 10), suit: code.slice(-1) });

function logCard(code, level) {
  const c = unpack(String(code));
  const joker = c.rank >= BJ;
  const node = el('span', `lc${c.rank === RJ || c.suit === 'H' || c.suit === 'D' ? ' red' : ''}`, joker ? (c.rank === RJ ? 'Red joker' : 'Black joker') : `${face(c.rank)}${SUIT[c.suit] || ''}`);
  if (!joker) node.dataset.suit=SUIT_NAME[c.suit];
  if (!joker && level && isWild(c, level)) node.classList.add('wild');
  return node;
}

function logLine(e, level) {
  const p = el('p');
  const who = (name) => el('b', '', name);
  if (e.k === 'hand') return el('h3', 'log-hand', `Hand ${e.no} · level ${face(e.level)}`);
  if (e.k === 'join') p.append(who(e.name), e.watching ? ' is watching' : ' joined');
  else if (e.k === 'refused') p.append(`${e.names.join(' and ')} ${e.each ? 'each hold a red joker' : e.names.length === 1 ? 'holds both red jokers' : 'hold both red jokers'}, so no tribute`);
  else if (e.k === 'picked') { p.className = 'dim'; p.append(`${e.name} picked a hand`); }
  else if (e.k === 'tribute') p.append(who(e.name), ` gave ${e.to}`, logCard(e.card, level));
  else if (e.k === 'back') p.append(who(e.name), ` gave ${e.to} back`, logCard(e.card, level));
  else if (e.k === 'play') {
    if (e.lead) p.className = 'lead';
    p.append(who(e.name), ' ', el('small', '', TYPE[e.type] || ''));
    for (const code of String(e.cards).split(' ')) p.append(logCard(code, level));
  } else if (e.k === 'left') {
    p.append(who(e.name), ' ', el('small', '', 'was left with'));
    for (const code of String(e.cards).split(' ')) p.append(logCard(code, level));
  } else if (e.k === 'pass') { p.className = 'dim'; p.append(`${e.name} passed`); }
  else if (e.k === 'pause') { p.className = 'note'; p.append(e.on ? 'The host paused the game' : 'The host started the game again'); }
  else if (e.k === 'out') { p.className = 'note'; p.append(`${e.name} is out ${PLACES[e.place]}`); }
  else if (e.k === 'result') {
    p.className = 'note';
    const gain = e.won ? '' : e.to > e.from ? ` Up ${e.to - e.from}, to level ${face(e.to)}.` : ` Still at ${face(e.to)}.`;
    const solo = e.pair.length === 1;
    p.append(`${e.pair.join(' and ')} ${e.won ? (solo ? 'wins the game.' : 'win the game.') : solo ? 'takes the hand.' : 'take the hand.'}${gain} ${e.names.map((n, i) => `${n} ${PLACES[i]}`).join(', ')}.`);
  } else if (e.k === 'reset') { p.className = 'note'; p.append(`${e.names.join(' and ')} missed their top level three times and ${e.names.length === 1 ? 'goes' : 'go'} back to 2.`); }
  else return null;
  return p;
}

function drawSide() {
  const v = S.view;
  const open = Boolean(v) && Boolean(S.sideOpen);
  const side = $('side');
  side.hidden = !open;
  document.body.classList.toggle('side-open', open);
  const { chat, log } = S.feed;
  const lastN = chat.length ? chat[chat.length - 1].n : 0;
  if (open && (S.tab === 'chat' || (S.tab === 'log' && v.cfg.log === false))) S.readN = Math.max(S.readN, lastN);
  const btn = $('openSide');
  btn.classList.toggle('new', lastN > S.readN);
  btn.setAttribute('aria-pressed', String(open));
  if (!open) { S.sideSig = ''; return; }
  // The host can turn the log off for the table, which takes the tab away.
  const logOn = v.cfg.log !== false;
  const tab = logOn || S.tab !== 'log' ? S.tab : S.practice ? 'tally' : 'chat';
  const history = v.history || [];
  const names = watchers(v);
  // The table is re-sent every few seconds. Only redraw when something changed, so the list keeps its place.
  const sig = JSON.stringify([tab, logOn, S.feed.rev, chat.length, log.length, names, history.length, v.phase]);
  if (sig === S.sideSig) return;
  const first = !S.sideSig;
  S.sideSig = sig;
  for (const b of side.querySelectorAll('[data-tab]')) {
    b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    if (b.dataset.tab === 'log') b.hidden = !logOn;
  }
  const watch = $('watchers');
  watch.textContent = '';
  if (v.phase === 'game') {
    if (names.length) watch.append('Watching: ', el('b', '', names.join(', ')));
    else watch.append('Nobody is watching');
  }
  $('chatForm').hidden = tab !== 'chat';
  const list = $('sideList');
  const pinned = first || list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.textContent = '';
  if (tab === 'chat') {
    for (const m of chat) {
      const p = el('p');
      p.title = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      p.append(el('b', '', m.name), ' ');
      if (m.watching) p.append(el('small', '', 'watching'), ' ');
      p.append(String(m.text));
      list.append(p);
    }
    if (!chat.length) list.append(el('p', 'none', 'No messages yet'));
  } else if (tab === 'tally') {
    // Hands won by each side, then every hand so far, newest last.
    const duel = Boolean(v.cfg.duel);
    if (v.phase === 'game') {
      const score = el('p', 'tally-score');
      [0, 1].forEach((t, i) => {
        const side = (duel ? [t] : [t, t + 2]).map((x) => v.seats[x]?.name || '').join(' + ');
        if (i) score.append(' · ');
        score.append(`${side} `, el('b', '', String(history.filter((h) => h.team === t).length)));
      });
      list.append(score);
    }
    for (const h of history) {
      const p = el('p', 'tally-row');
      const solo = h.names.length === 1;
      const what = h.won ? (solo ? 'wins the game' : 'win the game') : h.to > h.from ? `up ${h.to - h.from} to ${face(h.to)}` : `still at ${face(h.to)}`;
      p.append(el('small', '', `Hand ${h.no} · level ${face(h.level)}`), el('br'), el('b', '', h.names.join(' + ')), ` ${what}`);
      if (h.reset != null) p.append(' · a miss at the top sent a side back to 2');
      if (!solo) p.append(el('br'), el('small', '', h.order.map((n, i) => `${n} ${PLACES[i]}`).join(', ')));
      list.append(p);
    }
    if (!history.length) list.append(el('p', 'none', 'No hands finished yet'));
  } else {
    let level = 0;
    for (const e of log) {
      if (e.k === 'hand') level = e.level;
      const node = logLine(e, level);
      if (node) list.append(node);
    }
    if (!log.length) list.append(el('p', 'none', 'Nothing has happened yet'));
  }
  if (pinned) list.scrollTop = list.scrollHeight;
}

function setSide(open, tab = S.tab) {
  S.sideOpen = open;
  S.tab = tab;
  if(!S.practice){
    store.set('gd-side', open);
    store.set('gd-tab', tab);
  }
  S.sideSig = '';
  // The table gets narrower or wider with the panel, so the hand is laid out again.
  draw();
}

/* ---------- table ---------- */

const me = () => S.seat ?? 0;
const playing = () => S.seat !== null && S.seat !== undefined;
const duel = () => Boolean(S.view?.cfg.duel);
// Where a seat sits on this screen: 0 is the bottom, 2 across. In a 1v1 game the other player is across.
const rel = (seat) => (duel() ? (seat === me() ? 0 : 2) : (seat - me() + 4) % 4);
const seatsIn = () => (duel() ? [0, 1] : [0, 1, 2, 3]);
// The names on one side: a pair, or one player in a 1v1 game.
const sideOf = (v, t) => (duel() ? nameOf(v, t) : `${nameOf(v, t)} and ${lower(nameOf(v, t + 2))}`);
const solo = (v, t) => duel() && nameOf(v, t) !== 'You';
const nameOf = (v, seat) => (playing() && seat === me() ? 'You' : v.seats[seat]?.bot ? 'Bot '+(seat+1) : v.seats[seat]?.name || 'Empty seat');
const lower = (name) => (name === 'You' ? 'you' : name);
const cardName = (c) => (c.rank === RJ ? 'red joker' : c.rank === BJ ? 'black joker' : `${face(c.rank)}${SUIT[c.suit]}`);

function cardEl(c, level, tag = 'div') {
  const joker = c.rank >= BJ;
  const red = c.rank === RJ || c.suit === 'H' || c.suit === 'D';
  const node = el(tag, `card${red ? ' red' : ''}${joker ? ' joker' : ''}`);
  const wild = isWild(c, level);
  if (!joker && c.rank === level) node.classList.add('lvl');
  if (wild) node.classList.add('wild');
  if (!joker) node.dataset.suit=SUIT_NAME[c.suit];
  node.innerHTML = faceArt(joker ? 'JK' : face(c.rank), joker ? 'JK' : SUIT_NAME[c.suit], true);
  node.setAttribute('aria-label', joker ? cardName(c) : `${face(c.rank)} of ${SUIT_NAME[c.suit]}${wild ? ', wild' : ''}`);
  return node;
}

const myTurn = (g) => playing() && g.phase === 'play' && g.turn === me();
const iOwe = (g) => playing() && g.owes.includes(me());
const iPay = (g) => playing() && Boolean(g.paying?.includes(me()));
const iPick = (g) => playing() && Boolean(g.picking?.includes(me()));
// Nothing has been played yet this hand.
const opening = (g) => g.by === null && g.shown.every((x) => x === null) && !g.finished.length;

function secondsLeft(v) {
  if (!v.deadline) return null;
  const hostNow = isHost() ? Date.now() : S.hostAt + (Date.now() - S.recvAt);
  return Math.max(0, Math.ceil((v.deadline - hostNow) / 1000));
}

// What is left of a seat's time bank, in ms. Below zero means the bank is gone and the grace seconds are running.
function bankLeft(v, seat) {
  const g = v.g;
  if (!g.banks) return null;
  if (!v.deadline || g.phase !== 'play' || g.turn !== seat) return g.banks[seat];
  const hostNow = isHost() ? Date.now() : S.hostAt + (Date.now() - S.recvAt);
  return v.deadline - hostNow - GRACE * 1000;
}

function clockText(ms) {
  if (ms < 0) return `${Math.max(0, Math.ceil(ms / 1000 + GRACE))}s`;
  const secs = Math.ceil(ms / 1000);
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

// The clocks next to the other players. Runs twice a second while a time bank is on.
function tickClocks(v) {
  for (const node of document.querySelectorAll('[data-clock]')) {
    const seat = Number(node.dataset.clock);
    const ms = bankLeft(v, seat);
    node.textContent = clockText(ms);
    node.classList.toggle('low', ms <= 0);
    node.classList.toggle('run', v.g.phase === 'play' && v.g.turn === seat);
  }
}

function renderBar(v) {
  const g = v.g;
  const bar = $('bar');
  bar.textContent = '';
  const chip = (html, on) => {
    const c = el('div', `gd-chip${on ? ' on' : ''}`);
    c.innerHTML = html;
    bar.append(c);
  };
  chip(`Level <b>${face(g.level)}</b>`);
  chip(`Wild <b>${face(g.level)}</b><span class="heart">♥</span>`);
  const mine = me() % 2;
  for (const t of [mine, 1 - mine]) {
    // At the top level, the hands already missed there show next to it.
    const tries = g.levels[t] === g.top && g.fails?.[t] ? ` · missed ${g.fails[t]} of 3` : '';
    const who = duel() ? esc(nameOf(v, t)) : `${esc(nameOf(v, t))} + ${esc(nameOf(v, t + 2))}`;
    // A phone has no room for four names in the bar, so the pairs get short labels there.
    const short = duel() ? who : playing() ? (t === mine ? 'Us' : 'Them') : `Team ${t + 1}`;
    chip(`<span class="gd-wide">${who}</span><span class="gd-narrow">${short}</span> <b>${face(g.levels[t])}</b>${tries}`, g.levelTeam === t);
  }
  const names = watchers(v);
  if (names.length) chip(`Watching <b>${esc(names.join(', '))}</b>`);
}

function renderSeats(v) {
  const g = v.g;
  // A 1v1 game leaves the two side seats empty.
  for (const r of [1, 3]) { $(`seat${r}`).hidden = duel(); if (duel()) $(`seat${r}`).textContent = ''; }
  for (const s of seatsIn()) {
    const r = rel(s);
    if (r === 0) continue;
    const seat = $(`seat${r}`);
    const p = v.seats[s];
    seat.textContent = '';
    seat.classList.toggle('turn', g.phase === 'play' && g.turn === s);
    seat.classList.toggle('away', Boolean(p && !p.online));
    const name = el('div', 'gd-name', p?.bot ? 'Bot ' + (s + 1) : p?.name || '');
    if (playing() && r === 2 && !duel()) name.append(el('small', '', 'partner'));
    if(p && playing())profile(name,s,nameOf(v,s),act);
    seat.append(name);
    const place = g.finished.indexOf(s);
    if (g.banks && p && !p.bot && place < 0 && g.phase !== 'done' && g.phase !== 'over') {
      const clock = el('div', 'gd-clock');
      clock.dataset.clock = s;
      seat.append(clock);
    }
    if(place>=0){
      const badge=el('div','gd-place',PLACES[place]);
      const stamp=g.handNo+'-'+place;
      if(seat.dataset.finish!==stamp){badge.classList.add('finish');seat.dataset.finish=stamp}
      seat.append(badge);
    }
    else {
      // Counts are only called at 10 cards or fewer.
      const left = g.counts[s];
      const back = el('div', 'gd-back', left === null ? '' : String(left));
      back.setAttribute('aria-label', left === null ? 'More than 10 cards' : `${left} cards left`);
      seat.append(back);
    }
  }
}

function renderPlays(v) {
  const g = v.g;
  if (duel()) for (const r of [1, 3]) $(`play${r}`).textContent = '';
  for (const s of seatsIn()) {
    const zone = $(`play${rel(s)}`);
    zone.textContent = '';
    const shown = g.shown[s];
    zone.classList.toggle('top', g.by === s);
    if (shown === 'pass') zone.append(el('span', 'gd-pass', 'Pass'));
    else if (shown) {
      const row = el('div', 'cards');
      const order = [...shown.cards].sort((a, b) => (isWild(a, g.level) - isWild(b, g.level)) || a.rank - b.rank);
      for (const c of order) row.append(cardEl(c, g.level));
      row.setAttribute('aria-label', `${nameOf(v, s)}: ${TYPE[shown.type]}`);
      zone.append(row);
    }
  }
}

function tributeLines(v) {
  const t = v.g.tribute;
  if (!t) return [];
  if (t.refused) {
    // Calling off tribute means showing the jokers, so everyone sees who held them.
    const who = (t.holders || t.payers).map((s) => nameOf(v, s));
    const one = who.length === 1 && who[0] !== 'You';
    const what = t.holders?.length === 2 ? 'each hold a red joker' : one ? 'holds both red jokers' : 'hold both red jokers';
    return [`${who.map((n, i) => (i ? lower(n) : n)).join(' and ')} ${what}, so no tribute.`];
  }
  return t.pays.map((p) => {
    const gave = `${nameOf(v, p.from)} gave ${lower(nameOf(v, p.to))} the ${cardName(p.card)}`;
    return p.back ? `${gave} and got the ${cardName(p.back)} back.` : `${gave}.`;
  });
}

function renderNotice(v) {
  const g = v.g;
  const box = $('notice');
  box.textContent = '';
  if (g.phase === 'done' || g.phase === 'over') {
    const r = g.result;
    const names = sideOf(v, r.team);
    const s1 = solo(v, r.team);
    box.append(el('h3', '', `${names} ${g.phase === 'over' ? (s1 ? 'wins the game' : 'win the game') : s1 ? 'takes the hand' : 'take the hand'}`));
    if (!duel()) box.append(el('p', '', r.order.map((s, i) => `${nameOf(v, s)} ${PLACES[i]}`).join(', ')));
    if (g.phase === 'done') {
      if (r.reset !== r.team) box.append(el('p', '', r.to > r.from ? `Up ${r.to - r.from}, to level ${face(r.to)}.` : `Still at ${face(r.to)}.${duel() ? '' : ' The partner has to finish better than last.'}`));
      if (r.reset != null) box.append(el('p', '', `${sideOf(v, r.reset)} missed level ${face(g.top)} three times and ${solo(v, r.reset) ? 'goes' : 'go'} back to 2.`));
    }
    // The cards people were still holding.
    (g.left || []).forEach((cards, s) => {
      if (!cards.length) return;
      const p = el('p', 'gd-left');
      p.append(el('b', '', `${nameOf(v, s)} had`));
      for (const c of cards) p.append(logCard(`${c.rank}${c.suit}`, g.level));
      box.append(p);
    });
    return;
  }
  if (opening(g)) {
    const lines = tributeLines(v);
    if (lines.length) {
      box.append(el('h3', '', 'Tribute'));
      for (const line of lines) box.append(el('p', '', line));
    }
  }
}

function freshIds(g) {
  const ids = new Set();
  if (!g.tribute || !opening(g) || !playing()) return ids;
  for (const p of g.tribute.pays) {
    if (p.to === me()) ids.add(p.card.id);
    if (p.from === me() && p.back) ids.add(p.back.id);
  }
  return ids;
}

// Lays cards out in a box the way a hand is held: one column a rank, highest on the left.
function layCards(box, hand, level, make) {
  const cols = [];
  for (const c of hand) {
    const key = power(c.rank, level);
    if (cols.length && cols[cols.length - 1].key === key) cols[cols.length - 1].cards.push(c);
    else cols.push({ key, cards: [c] });
  }
  const width = box.clientWidth;
  const tallest = Math.max(1,...cols.map(col=>col.cards.length));
  const overlap = tallest > 4 ? .67 : .76;
  // Reserve space for all ranks before laying out the hand. Leave duel offers independent.
  const available = box.id==='hand' ? innerHeight-box.getBoundingClientRect().top-scrollY-36-tallest : Infinity;
  const cap = Math.floor(available / (1.4 + (tallest-1)*overlap));
  const cw = Math.max(42, Math.min(64, Math.round(width / 8.2), cap));
  const step = cols.length > 1 ? Math.min(cw * 1.1, (width - cw) / (cols.length - 1)) : 0;
  const down = Math.round(cw * overlap) + 1;
  const left = (width - (cw + step * (cols.length - 1))) / 2;
  box.style.setProperty('--cw', `${cw}px`);
  box.style.height = `${(tallest - 1) * down + cw * 1.4 + 14}px`;
  cols.forEach((col, i) => {
    col.cards.forEach((c, j) => {
      const node = make(c);
      if(j<col.cards.length-1 || (step<cw*.82 && i<cols.length-1 && cols[i+1].cards.length>j)) node.classList.add('covered');
      node.style.left = `${left + i * step}px`;
      node.style.top = `${12 + j * down}px`;
      node.style.zIndex = String(j + 1);
      box.append(node);
    });
  });
}

// 1v1: the two piles this player was dealt, to pick one from.
function renderOffers(box, g) {
  box.style.height = '';
  S.piles.offers.forEach((cards, i) => {
    const wrap = el('div', 'gd-offer');
    const head = el('div', 'gd-offer-head');
    head.append(el('b', '', `Hand ${i + 1}`), button('Play this hand', '', { primary: true, data: { pile: i } }));
    const pile = el('div', 'gd-pile');
    pile.setAttribute('aria-label', `Hand ${i + 1}`);
    wrap.append(head, pile);
    box.append(wrap);
    layCards(pile, cards, g.level, (c) => cardEl(c, g.level));
  });
}

function renderHand(v) {
  const g = v.g;
  const box = $('hand');
  box.textContent = '';
  if (iPick(g) && S.piles?.offers) { S.selected.clear(); renderOffers(box, g); return; }
  const hand = playing() ? S.hand : [];
  for (const id of S.selected) if (!hand.some((c) => c.id === id)) S.selected.delete(id);
  if (!hand.length) { box.style.height = '0px'; return; }
  const allowed = iPay(g) ? new Set(payable(hand, g.level).map((c) => c.id))
    : iOwe(g) ? new Set(returnable(hand, g.level).map((c) => c.id)) : null;
  const fresh = freshIds(g);
  layCards(box, hand, g.level, (c) => {
    const b = cardEl(c, g.level, 'button');
    b.type = 'button';
    b.dataset.card = c.id;
    if (S.selected.has(c.id)) b.classList.add('sel');
    if (fresh.has(c.id)) b.classList.add('fresh');
    b.setAttribute('aria-pressed', String(S.selected.has(c.id)));
    if (allowed && !allowed.has(c.id)) { b.classList.add('dim'); b.disabled = true; }
    return b;
  });
}

const picked = () => S.hand.filter((c) => S.selected.has(c.id));

function statusText(v) {
  const g = v.g;
  if (S.flash) return S.flash;
  const sending = sendingNote();
  if (sending) return sending;
  const net = netNote();
  if (net) return net;
  if (v.paused) return isHost() ? 'Game paused' : 'The host paused the game';
  const left = secondsLeft(v);
  const banked = g.banks && g.phase === 'play' && left !== null;
  const clock = left === null ? '' : ` · ${banked ? clockText(bankLeft(v, g.turn)) : `${left}s`}`;
  if (g.phase === 'over' || g.phase === 'done') return '';
  if (g.phase === 'pick') {
    if (iPick(g)) return `Pick the hand you want to play${clock}`;
    return `Waiting for ${g.picking.map((s) => nameOf(v, s)).join(' and ')} to pick a hand${clock}`;
  }
  if (g.phase === 'tribute') {
    if (iPay(g)) return `Pick which of your highest cards to pay as tribute${clock}`;
    return `Waiting for ${g.paying.map((s) => nameOf(v, s)).join(' and ')} to pick a tribute card${clock}`;
  }
  if (g.phase === 'return') {
    if (iOwe(g)) {
      const pay = g.tribute.pays.find((p) => p.to === me() && !p.back);
      return `Give ${nameOf(v, pay.from)} back a card, 10 or lower${clock}`;
    }
    return `Waiting for ${g.owes.map((s) => nameOf(v, s)).join(' and ')} to give a card back${clock}`;
  }
  if (myTurn(g)) return `${g.by === null ? 'Your lead' : 'Your turn'}${clock}`;
  const place = playing() ? g.finished.indexOf(me()) : -1;
  const turn = `${nameOf(v, g.turn)}'s turn${clock}`;
  return place >= 0 ? `You are out ${PLACES[place]} · ${turn}` : turn;
}

function renderStatus(v) {
  const status = $('status');
  status.classList.toggle('bad', Boolean(S.flash));
  status.textContent = statusText(v);
}

function button(label, id, { primary = false, disabled = false, key = '', data = {} } = {}) {
  const b = el('button', `act${primary ? ' primary' : ''}`, label);
  b.type = 'button';
  if (id) b.id = id;
  b.disabled = disabled;
  Object.assign(b.dataset, data);
  if (key) b.append(el('kbd', '', key));
  return b;
}

// What a reading is called on its button. The ones a wild can slide say where they stand:
// "full house, 4s", "straight to 7".
function readingName(r, level) {
  if (r.type === 'fullhouse') return `${TYPE[r.type]}, ${face(r.key === LEVEL_POWER ? level : r.key)}s`;
  if (['straight', 'sf', 'tube', 'plate'].includes(r.type)) return `${TYPE[r.type]} to ${face(r.key)}`;
  return TYPE[r.type];
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

function renderControls(v) {
  const g = v.g;
  const box = $('controls');
  box.textContent = '';
  if (g.phase === 'over') {
    if (isHost()) box.append(button('Back to lobby', 'toLobby', { primary: true }));
    return;
  }
  if (v.paused) {
    if (isHost()) box.append(button('Resume game', 'pauseGame', { primary: true }));
    return;
  }
  if (!playing()) return;
  if (g.phase === 'done') {
    box.append(button('Next hand', 'nextHand', { primary: true, key: 'Enter' }));
    return;
  }
  if (g.phase === 'pick') return;
  // 1v1: the pile this player let go can be looked at again at any time.
  if (g.duel && S.piles?.passed) box.append(button('Hand I passed', 'openPile'));
  if (g.phase === 'tribute') {
    if (iPay(g)) box.append(button('Pay tribute', 'payTribute', { primary: true, disabled: S.selected.size !== 1, key: 'Enter' }));
    return;
  }
  if (g.phase === 'return') {
    if (iOwe(g)) box.append(button('Give', 'giveBack', { primary: true, disabled: S.selected.size !== 1, key: 'Enter' }));
    return;
  }
  if (!myTurn(g)) {
    // Not up yet: the pass can be set ahead, and goes the moment the turn comes round.
    if (canPrepass(g)) {
      const b = button('Pass on my turn', 'prepass', { key: 'P' });
      b.setAttribute('aria-pressed', String(Boolean(S.prepass)));
      box.append(b);
    }
    return;
  }
  const cards = picked();
  const options = cards.length ? readingsFor(cards, g.level, g.move) : [];
  box.append(button('Pass', 'pass', { disabled: g.by === null, key: 'P' }));
  // A wild can make the same cards read more than one way (a full house of 4s or of 3s, a tube
  // or a plate), so the player picks. Strongest first.
  if (options.length > 1) {
    for (const r of options) box.append(button(cap(readingName(r, g.level)), '', { primary: true, data: { play: r.type, key: String(r.key) } }));
  } else {
    box.append(button('Play', '', { primary: true, disabled: !options.length, key: 'Enter', data: { play: '' } }));
  }
}

function sounds(v) {
  if(S.lastDeal!==v.g.handNo){S.lastDeal=v.g.handNo;sfx('shuffle')}
  const g = v.g;
  g.shown.forEach((shown, s) => {
    const sig = shown && shown !== 'pass' ? `${g.handNo}:${shown.cards.map((c) => c.id).join()}` : '';
    if (sig && sig !== S.heard[s]) {
      const big = tier(shown);
      sfx(!big?'deal':shown.type==='jokers'?'crown':shown.type==='sf'?'flush':shown.cards.length>=6?'heavy':shown.cards.length===5?'five':'four',0,shown.cards.length);
      // Not on the first draw, so a refresh does not replay a bomb that is already on the table.
      if (big && S.live) bang(s, shown);
    }
    S.heard[s] = sig;
  });
  S.live = true;
  const mine = myTurn(g) || iOwe(g) || iPay(g) || iPick(g);
  if (mine && !S.wasMyTurn) sfx('turn');
  S.wasMyTurn = mine;
  if ((g.phase === 'done' || g.phase === 'over') && S.heardResult !== g.handNo) {
    S.heardResult = g.handNo;
    if (playing()) sfx(g.result.order[0] % 2 === me() % 2 ? 'win' : 'lose');
  }
}

// A bomb lands: the cards slam down with a burst behind them, its name pops up, and the felt shakes.
function bang(seat, shown) {
  const zone = $(`play${rel(seat)}`);
  const felt = zone.closest('.gd-felt');
  zone.dataset.bang = shown.type === 'jokers' ? 'Joker bomb' : shown.type === 'sf' ? 'Straight flush' : `Bomb ×${shown.cards.length}`;
  for (const [node, cls] of [[zone, 'bang'], [felt, 'shake']]) {
    node.classList.remove(cls);
    void node.offsetWidth; // restarts the animation if one is still running
    node.classList.add(cls);
  }
  clearTimeout(S.bangTimer);
  S.bangTimer = setTimeout(() => {
    felt.classList.remove('shake');
    for (const z of felt.querySelectorAll('.gd-play.bang')) z.classList.remove('bang');
  }, 1300);
}

// A pass can be set ahead while cards are on the table and this player is still in the hand.
const canPrepass = (g) => playing() && g.phase === 'play' && g.by !== null && g.turn !== me() && !g.finished.includes(me());

// Sends the pass that was set ahead, or drops it when the trick ended before the turn came.
function prepass(v) {
  const g = v.g;
  if (!S.prepass || v.paused) return;
  if (myTurn(g) && g.by !== null) {
    S.prepass = false;
    // After this draw is done: for the host a move redraws the table right away.
    setTimeout(pass, 0);
  } else if (!canPrepass(g)) S.prepass = false;
}

function renderGame(v) {
  // While this player picks a hand, the empty felt makes way so both piles fit on the screen.
  $('tableView').classList.toggle('picking', iPick(v.g) && Boolean(S.piles?.offers));
  prepass(v);
  renderBar(v);
  renderSeats(v);
  tickClocks(v);
  renderPlays(v);
  renderNotice(v);
  renderStatus(v);
  renderControls(v);
  renderHand(v);
  sounds(v);
}

setInterval(() => {
  if (S.view?.phase === 'game' && S.view.deadline) { renderStatus(S.view); tickClocks(S.view); }
}, 500);

/* ---------- moves ---------- */

let drag=null,ignoreUntil=0;
const rack=$('hand');
rack.addEventListener('pointerdown',e=>{
 const card=e.target.closest('[data-card]');
 if(!card||!e.isPrimary||e.button!==0||iPay(S.view.g)||iOwe(S.view.g))return;
 const id=Number(card.dataset.card);
 drag={id,x:e.clientX,y:e.clientY,select:!S.selected.has(id),moved:false};
 rack.setPointerCapture(e.pointerId);
});
rack.addEventListener('pointermove',e=>{
 if(!drag||!e.isPrimary)return;
 if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
 const mark=id=>{if(S.selected.has(id)!==drag.select)tapCard(id)};
 if(!drag.moved){drag.moved=true;mark(drag.id)}
 const steps=Math.ceil(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)/8);
 for(let i=1;i<=steps;i++){
   const c=document.elementFromPoint(drag.x+(e.clientX-drag.x)*i/steps,drag.y+(e.clientY-drag.y)*i/steps)?.closest('[data-card]');
   if(c&&rack.contains(c))mark(Number(c.dataset.card));
 }
 drag.x=e.clientX;drag.y=e.clientY;
});
rack.addEventListener('pointerup',()=>{
 if(drag){if(!drag.moved)tapCard(drag.id);ignoreUntil=performance.now()+300}
 drag=null;
});
rack.addEventListener('pointercancel',()=>drag=null);

function tapCard(id) {
  const g = S.view?.g;
  if (!g) return;
  if (iOwe(g) || iPay(g)) S.selected = new Set(S.selected.has(id) ? [] : [id]);
  else if (S.selected.has(id)) S.selected.delete(id);
  else S.selected.add(id);
  renderHand(S.view);
  renderControls(S.view);
}

function playCards(type, key) {
  const g = S.view?.g;
  if (!g || S.view.paused || !myTurn(g) || S.pending) return;
  const cards = picked();
  if (!cards.length) return;
  if (!readingsFor(cards, g.level, g.move).length) {
    flash(g.by === null ? 'Those cards do not go together' : 'That does not beat the cards on the table');
    return;
  }
  act({ t: 'play', ids: cards.map((c) => c.id), type: type || undefined, key: key ? Number(key) : undefined });
  S.selected = new Set();
}

function pass() {
  const g = S.view?.g;
  if (!g || S.view.paused || !myTurn(g) || g.by === null || S.pending) return;
  act({ t: 'pass' });
  S.selected = new Set();
}

function togglePrepass() {
  const g = S.view?.g;
  if (!g || !canPrepass(g)) return;
  S.prepass = !S.prepass;
  renderControls(S.view);
}

function pickPile(i) {
  const g = S.view?.g;
  if (!g || !iPick(g) || S.pending) return;
  act({ t: 'pick', pile: i });
}

function openPile() {
  const g = S.view?.g;
  if (!g || !S.piles?.passed) return;
  const body = $('pileBody');
  body.textContent = '';
  for (const c of S.piles.passed) body.append(logCard(`${c.rank}${c.suit}`, g.level));
  $('pileDlg').showModal();
}

function payTribute() {
  const g = S.view?.g;
  if (!g || !iPay(g) || S.selected.size !== 1 || S.pending) return;
  act({ t: 'pay', card: [...S.selected][0] });
  S.selected = new Set();
}

function giveBack() {
  const g = S.view?.g;
  if (!g || !iOwe(g) || S.selected.size !== 1 || S.pending) return;
  act({ t: 'give', card: [...S.selected][0] });
  S.selected = new Set();
}

/* ---------- settings ---------- */

function openSettings() {
  const v = S.view;
  const prefs = soundPrefs();
  const opt = (vals, cur, fmt) => vals.map((x) => `<option value="${x}" ${x === cur ? 'selected' : ''}>${fmt(x)}</option>`).join('');
  const inGame = v?.phase === 'game';
  $('setBody').innerHTML = `
    <button class="ghost" id="openMix">Music, suits and emotes ↗</button>
    <div class="field"><label for="setSound">Sound effects</label><input type="checkbox" id="setSound" ${prefs.on ? 'checked' : ''}></div>
    <div class="field"><label for="setVol">Effects volume</label><input type="range" id="setVol" min="0" max="1" step="0.05" value="${prefs.volume}"></div>
    <details class="audition"><summary>Preview guzheng bomb sounds</summary>
      ${[['four','Four'],['five','Five'],['flush','Straight flush'],['heavy','Six'],['heavy','Eight'],['heavy','Ten'],['crown','Joker bomb']].map(([cue,label],i)=>`<button class="ghost" data-cue="${cue}" data-count="${[4,5,5,6,8,10,4][i]}">${label}</button>`).join('')}
    </details>
    ${isHost() && inGame && !v.cfg.bank ? `<div class="field"><label for="setTimer">Turn timer</label><select id="setTimer">${opt(TIMERS, v.cfg.timer, (x) => (x ? `${x} seconds` : 'Off'))}</select></div>` : ''}
    ${isHost() && inGame ? `<div class="field"><label for="setLog">Log of every move</label><input type="checkbox" id="setLog" ${v.cfg.log ? 'checked' : ''}></div>` : ''}
    ${!isHost() && inGame ? `<p class="lede cfg">${cfgLine(v.cfg)}</p>` : ''}
    <div class="row-actions">
      <button class="act" id="copyInvite">Copy invite link</button>
      ${isHost() && inGame && v.g.phase !== 'over' ? `<button class="act" id="pauseGame">${v.paused ? 'Resume game' : 'Pause game'}</button>` : ''}
      ${isHost() && inGame ? '<button class="act" id="endGame">End game</button>' : ''}
    </div>`;
  $('setDlg').showModal();
}

async function copyInvite() {
  try { await navigator.clipboard.writeText(inviteUrl()); flash('Invite link copied'); } catch { flash(inviteUrl()); }
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if(t.id==='openMix'){$('setDlg').close();$('mix').click();return}
  if(t.dataset.cue){sfx(t.dataset.cue,0,Number(t.dataset.count));return}
  if ('close' in t.dataset) { t.closest('dialog').close(); return; }
  if (t.dataset.card) {if(e.detail===0||performance.now()>ignoreUntil)tapCard(Number(t.dataset.card));}
  else if ('play' in t.dataset) playCards(t.dataset.play, t.dataset.key);
  else if (t.id === 'pass') pass();
  else if (t.id === 'prepass') togglePrepass();
  else if (t.id === 'giveBack') giveBack();
  else if (t.id === 'payTribute') payTribute();
  else if (t.dataset.pile) pickPile(Number(t.dataset.pile));
  else if (t.id === 'openPile') openPile();
  else if (t.id === 'nextHand') act({ t: 'next' });
  else if (t.id === 'toLobby') act({ t: 'lobby' });
  else if (t.dataset.sit) act({ t: 'sit', seat: Number(t.dataset.sit) });
  else if ('stand' in t.dataset) act({ t: 'stand' });
  else if (t.dataset.kick) act({ t: 'kick', seat: Number(t.dataset.kick) });
  else if (t.id === 'shuffle') act({ t: 'shuffle' });
  else if (t.id === 'start') act({ t: 'start' });
  else if (t.id === 'copyInvite') copyInvite();
  else if (t.id === 'openSettings') openSettings();
  else if (t.id === 'openRules') $('rules').showModal();
  else if (t.id === 'openSide') setSide(!S.sideOpen);
  else if (t.id === 'closeSide') setSide(false);
  else if (t.dataset.tab) setSide(true, t.dataset.tab);
  else if (t.id === 'pauseGame') {
    if ($('setDlg').open) $('setDlg').close();
    act({ t: 'pause', on: !S.view.paused });
  } else if (t.id === 'endGame') {
    // Ending the game takes a second tap, so a stray tap does not throw it away.
    if (!S.endArm) {
      S.endArm = true;
      t.textContent = 'End it for everyone?';
      setTimeout(() => { S.endArm = false; if (t.isConnected) t.textContent = 'End game'; }, 3000);
      return;
    }
    S.endArm = false;
    $('setDlg').close();
    act({ t: 'lobby' });
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'cfgTimer' || t.id === 'setTimer') act({ t: 'cfg', cfg: { timer: Number(t.value) } });
  else if (t.id === 'cfgBank') act({ t: 'cfg', cfg: { bank: Number(t.value) } });
  else if (t.id === 'cfgTop') act({ t: 'cfg', cfg: { top: Number(t.value) } });
  else if (t.id === 'cfgDuel') act({ t: 'cfg', cfg: { duel: t.checked } });
  else if (t.id === 'cfgTribute') act({ t: 'cfg', cfg: { tribute: t.checked } });
  else if (t.id === 'cfgLog' || t.id === 'setLog') act({ t: 'cfg', cfg: { log: t.checked } });
  else if (t.id === 'cfgBots') act({ t: 'cfg', cfg: { bots: t.checked } });
  else if (t.id === 'setSound') setSound({ on: t.checked });
  else if (t.id === 'setVol') { setSound({ volume: Number(t.value) }); sfx('deal'); }
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'chatForm') {
    e.preventDefault();
    const text = cleanText($('chatIn').value);
    if (!text) return;
    act({ t: 'chat', text });
    $('chatIn').value = '';
    return;
  }
  if (e.target.id !== 'nameForm') return;
  e.preventDefault();
  const name = cleanName($('nameIn').value);
  if (!name) return;
  store.set(NAME_KEY, name);
  if (e.target.dataset.mode === 'create') createTable(name);
  else startGuest();
});

window.addEventListener('keydown', (e) => {
  const g = S.view?.g;
  if (!g || S.view.phase !== 'game' || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  // Typing a message is not a move: P would pass.
  if (e.target.closest?.('input, textarea, select, .emotes, [role=button]')) return;
  const k = e.key.toLowerCase();
  if (k === 'enter') {
    if (e.target.closest?.('button.act, button.ghost, input, select')) return;
    e.preventDefault();
    if (g.phase === 'done') { if (playing()) act({ t: 'next' }); } else if (iPay(g)) payTribute();
    else if (iOwe(g)) giveBack();
    else playCards();
  } else if (k === 'p') { if (myTurn(g)) pass(); else togglePrepass(); }
});

let resizing = null;
window.addEventListener('resize', () => {
  clearTimeout(resizing);
  resizing = setTimeout(() => { if (S.view?.phase === 'game') renderHand(S.view); }, 80);
});

boot();
