# Changelog

## 2026-12-24
- Guandan has a Chat button in the header (Lia and Will, mid game): a panel with Chat and Log tabs. It sits on the right on a wide screen and comes up from the bottom on a phone, and the button shows a dot when a message lands while it is closed.
- Chat: anyone at the table can talk, seated or watching, in the lobby too. The last 60 messages are kept.
- Watching: someone who opens the invite link after the game has started watches it. Their names show in a "Watching" chip above the table and at the top of the panel, only while their page is open. They never get a hand. The table now holds 16 people (was 8).
- Log: every play with its cards, passes, who went out in which place, the hand result, tribute and give back, and who joined, grouped by hand with a line before each new lead. The last 140 lines are kept.
- Chat and log are saved with the table in the host's browser and go out on their own retained message ("feed"), only when they change, so the table re-send every 8 seconds stays small. They use the room key, so everyone with the invite link can read them.
- The log is a table setting (Lia): "Log of every move" in the lobby, and in Settings for the host mid game, on by default. Off takes the Log tab away for everyone, writes nothing and throws away what was logged; turning it back on starts from that point. A host choice for the whole table rather than per person (Claude's call: the log shows every card played, so it changes the game for everyone).
- Time bank (asked for in the group chat): a lobby setting, Off or 2, 3, 5 or 10 minutes. Each player gets that much thinking time for a whole hand, refilled every hand. Once it is gone they get 10 seconds a move, and when that runs out the table passes for them (or leads their lowest card). Clocks show next to the other players and in the status line. With a bank on, the turn timer is ignored, handing a tribute card back gets a flat 30 seconds and costs no bank, and the bank cannot be changed mid game. If the host refreshes mid turn, the time already spent on that turn is not charged.
- When a hand ends, the cards everyone was still holding are shown in the result box and written to the log (asked for in the group chat). Hands are still never sent while the hand is being played.
- Pass ahead (Lia): while cards are on the table and it is not your turn, a "Pass on my turn" toggle (or P) sets your pass in advance; it goes the moment your turn comes, whatever was played in between. It clears itself if the trick ends first, and can be switched off before then. Lives in each player's browser, no table setting.
- Typing in a text box no longer triggers the P (pass) shortcut.
- Bombs (Lia did not like the chime): the sound is now an explosion, a low thump that drops, a crack and a rumble (sound.js `bomb`, synthesized); six of a kind and up and the four jokers go off twice. The cards slam down with a burst behind them, the felt shakes, and the name pops up over the cards ("Bomb ×4", "Straight flush", "Joker bomb"). No shake with reduced motion on.
- After this deploy the host has to refresh first, then everyone else: a guest on the new page talking to a host on the old one gets "Only the host can do that".

## 2026-12-22
- Guandan is now played online with friends instead of against the computer (Lia: no bots, no hints). /guandan opens a "create table" card; friends join with the invite link and a name.
- Lobby: two teams of two. People are seated in turn as they join, anyone can tap an open seat to switch team, and the host can Randomize teams, remove someone, and Start once all four seats are filled. After a game the host goes back to the lobby with the same teams.
- Table settings (host, in the lobby): turn timer (off, 15, 30, 60s; when it runs out you pass, or lead your lowest card), play to 6, 10 or ace, tribute on or off, and computer players in empty seats (off by default, for when there are fewer than four people). The timer can also be changed mid game. Settings button: sound, volume, copy invite link, and End game for the host.
- Hint button and the "nothing beats that" line are gone.
- Same relay as the home game (net.js: two public MQTT brokers, room key in the invite link). The host's browser runs the table and has to stay open; a refresh on either side picks the game back up. New seal.js: each player's hand and every move travel on a private line between that browser and the host (ECDH key pair per browser), because everyone at the table holds the room key and could otherwise read the other hands. Moves carry a counter so an old one cannot be sent again. Not covered: a player who forges the host's public messages.
- guandan-table.js holds the lobby and table rules, with tests. ?as=2 on the URL makes a tab a separate player in the same browser (used for testing four seats on one machine).

## 2026-12-21
- Added Guandan at /guandan ("Guandan" in the trainer header): the four player Chinese climbing game, you and North against East and West, three computer players. Rules follow guandan.org/intros: two decks with four jokers, 27 cards each, counterclockwise play, the seven regular combinations, bombs (4 to 10 of a kind, straight flush between 5 and 6, four jokers on top), level cards above the ace, heart level card wild, promotion by 3, 2 or 1 levels, tribute with the red joker refusal, counts shown only at 10 cards or fewer, and the game is won by winning a hand at ace with the partner not last.
- Calls the site leaves open, decided here: a random seat leads the first hand; tribute refusal is automatic; if two losers go unranked (the other team took first and second), the one with fewer cards left counts as third; a full house may use a joker pair; no "fail at ace three times, back to 2" rule.
- guandan-engine.js holds the rules, guandan-bot.js the computer player (rule of thumb, not a search). The game saves in the browser, so a refresh picks it back up.
- Header links were the default blue on every page; they now match the buttons. On phones the trainer's header buttons wrap to a second row, since six no longer fit in 390px.

## 2026-11-10
- Phone pass: the bank's top bar overflowed a 390px screen (475px wide); it now wraps onto its own row with short labels. The table is shorter on phones so table, status and buttons fit on one screen. Bigger phone cards, tighter dealer fan, smaller chips and totals in seats. Each seat shrinks its own cards to fit when splits or a sideways double would spill into the next seat. An automated overlap check (seats, dealer, tray, shoe, notice, chips, totals, results, sideways scroll) passed at 360, 390 and 430px with 6 players, a 3-way split, a double and a 6-card dealer hand, and over 10 live hands at 390px.
- Peel sound is now a game effect (soft rising build-up, then a reveal sting) instead of a card noise.
- Fixed table layout: the felt keeps one height and seats sit in fixed spots along the bottom curve (empty seats show as rings), so nothing moves as people bet. Cards shrink with more players and inside a seat that split. Checked with 6 players mid-hand at desktop and phone width.
- Max players (1 to 6, default 4) in the new-game form and Limits. Lowering it never unseats anyone.
- Pause flow: ⏸ Pause mid-hand warns everyone ("⏸ Pausing after this hand") and pauses once the hand is paid. While paused the bank gets ▶ Resume or Close and settle up (tap twice). Close is no longer in the top bar, so the table only closes from a pause.
- Players get a sign on the felt with a chime when the bank pauses ("Paused") or closes mid-hand ("Last hand"). Decided against a players' vote on pause or close: the bank covers every bet, and a two-person vote would just let one player block the other from quitting.
- Bank can Pause and Resume: no new hands while paused, bets can still go in. Close table mid-hand used to fail with an error only the bank saw; now it closes right after the hand is paid ("Closing after this hand"). Peels faster (0.7s, hold 0.45s). sound.js plays recordings from sounds/ when listed in SAMPLED, synth otherwise.
- Home game suspense: doubles are dealt face down and sideways. The dealer plays out first, then the table waits while you hold your double to peel it (or the bank hits "Turn over doubles"). A busted face-down double still makes the dealer draw, so nothing leaks. The dealer's hole card peels up and hangs a beat before it comes off, dealer draws land one at a time, and totals and results show after the last card.
- Sound (sound.js, synthesized with Web Audio, no files): deal, peel, flip, chips, your-turn ping, win, blackjack, lose, push.
- Settings button on the table: sound on or off, volume, and animations (Full with peels, Quick, Off). Saved per viewer in the browser.
- Home game lives at /play now (was /table.html). vercel.json turns on clean URLs, so no .html in addresses; /table and /table.html redirect to /play.
- Home game no longer uses peer to peer. A friend on another network could not connect (stuck on Connecting) because PeerJS's free relay and Metered's open relay are both dead. Moves now go through two free public MQTT brokers (HiveMQ and EMQX) at once, so it works on any network and survives one broker going down. Everything is AES-GCM encrypted with a key that only lives in the invite link after the # (never sent to any server); the room topic is a hash of code and key. Invite links are now CODE.KEY; old links show "Old invite link". Players see "Bank is away" if the bank's page closes. Removed PeerJS and the TURN hook.
- Home game connection fixes: a player whose network blocks the direct link now sees "Can't reach the bank" instead of spinning forever; a second tab of the same table in the bank's browser says "Already open" instead of fighting over the table. Found that PeerJS's free relay (TURN) is dead, so players on cell data or strict Wi-Fi cannot connect; added a TURN_CREDENTIALS_URL hook in table.js for a Metered free relay.
- Changing decks per shoe now shuffles a new shoe right away (or after the current hand), and the shoe label shows the cut point when penetration is fixed. Before, a deck change waited for the next shuffle, so 90% on "8 decks" could still be playing out an older shoe.
- Deck penetration now takes effect right away: changing it moves the cut card in the shoe you are playing, instead of waiting for the next shuffle.
- Added Home game (table.html, "Play online" in the header): private online blackjack with friends. The host is the bank and sets min bet, max bet, stop loss, decks, penetration and late surrender. Friends open the invite link, enter a name and buy-in, and the bank approves each seat and each rebuy. Players cash out between hands whenever they want. A ledger shows in, out, chips and net, plus who pays whom; the table closes itself when the bank hits the stop loss. Money never goes through the app, settle on Zelle.
- No server of ours: the bank's browser runs the table and friends connect peer to peer (PeerJS's free broker introduces them). Clients never get the shoe or the hole card. The bank's table is saved in its browser, so a refresh picks the game back up and players reconnect on their own.
- Added `npm run dev` (static server on 127.0.0.1:4173).
- Added a Deck penetration setting: Random 70 to 80% (the old behavior, still the default) or a fixed 50, 60, 65, 70, 75, 80, 85 or 90%. Takes effect on the next shuffle, same as decks per shoe.
- Lowered the minimum cards behind the cut from 20 to 10, so 90% on a 2 deck shoe really is 90%.

## 2026-11-07
- Fixed the score bar labels (Plays, Deviations, Count, Bets, Units) getting cut off once the coach feed filled up; the feed now scrolls under a full-size score bar.
- Added a deviation drill (Drill button): a hand, a dealer upcard, and a running count with decks left, never within 0.5 of the index so each answer is clear. Covers the Illustrious 18, plus the Fab 4 when late surrender is on.
- Spots you miss come up more often. Per-spot results are saved in the browser, and the three weakest show under the drill.

## 2026-11-06
- Built True Count: solo Hi-Lo blackjack trainer, static site in public/, no dependencies.
- Shoes are random 2, 4, 6 or 8 decks. Single deck is left out because the chart and indices are for multi-deck S17.
- Rules fixed at S17, DAS, 3:2. Illustrious 18 always on, Fab 4 only with late surrender on.
- Hands within 0.5 of an index accept either play, since real players estimate decks by eye.
- Deployed on Vercel at https://count-trainer-six.vercel.app.
- Added scripts/index-check.mjs, which measures where each deviation really flips. Insurance reading about +3 is its calibration check.
