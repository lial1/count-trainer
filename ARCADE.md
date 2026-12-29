# True Count • Jade edition

A local redesign of [lial1/count-trainer](https://github.com/lial1/count-trainer). This copy preserves the original game engines and their rules.

## Start playing

On Windows with Python 3 installed, double-click **Play.cmd**. Leave the window open while playing. Press Ctrl+C in that window to stop the server. On other systems run `python3 scripts/launch.py` from this directory. Opening the HTML files directly will prevent the browser from loading the game modules.

- **Trainer** — Pick a chip and deal. Show count reveals the running and true counts. Drill opens a separate practice session. During a hand H hits, S stands, D doubles, P splits and R surrenders when enabled.
- **Home game** — Enter your name and limits. Expand Table rules & limits for the stop loss, shoe settings, player limit and rule options. After creation the host approves requests and acts as the bank.
- **Guandan** — Practice with bots starts a temporary offline game with three computer players. Refresh to leave practice. Create table opens the multiplayer lobby with team and rule choices.
- **Music** — Music is on by default when you enter a game. If your browser requires interaction, tap inside the game to start. Use the top right music control or the Music checkbox in the gear menu to turn it off. The menu also has volume, Next, four-color suits and four backgrounds. Preferences are saved in this browser.

The launcher serves this device only. An invite pointing to 127.0.0.1 works on the same machine in a different browser profile. Friends on other devices need their own running copy at the same address or a shared HTTPS deployment of this version. Online play needs internet access to the original public MQTT services. Keep the host tab open and share invite links only with intended players.


## Jade edition changes

The homepage opens a three-game menu. Guandan is first. Choose Practice with bots for an offline game, or enter a nickname and create a table. The History link opens the practice log. Select the True Count logo to return home. All three games use a subtle lattice pattern with a choice of Jade Green, Antique Gold, Ink Blue or Red Sandalwood. Number cards use traditional pip layouts in blackjack and compact indices in Guandan. A color setting under the gear menu distinguishes diamonds in blue and clubs in green. In Guandan, tap a card or drag across several. Bomb sound effects vary by strength.

All games share three original tracks, Jade Current, Lantern Circuit and Cloud Race. Each cycle plays all three in shuffled order and avoids an immediate repeat. Select a title in the gear menu to listen to it immediately. Previous returns to the last track. Next moves forward and starts music. The active title is marked with a note.

In Guandan, tap another player’s name to send one of twelve illustrated reactions. The table sees the sender and recipient. You can send one every three seconds. Turn off reactions or their sounds independently in the gear menu. Emote sounds also follow the master sound effects setting. Practice bots can receive reactions.

Open Settings during play and expand Preview guzheng bomb sounds to hear examples at different strengths. Enable sound effects first. The tracks and card sounds were created with Sound. Font and MQTT.js licenses are in public/assets.

The folded crane, lattice, and three mode symbols are original SVG designs. The numbered mode menu and flat controls draw on [Arknights](https://ak.hypergryph.com/) while the pixel details and card feedback draw on [Balatro](https://www.playbalatro.com/). The interface draws on typography and contrast principles from [Just Type](https://www.artofplay.com/blogs/stories/paula-scher-designs-playing-cards) and [Xbox Accessibility Guideline 102](https://docs.xbox.com/build/game-principles/accessibility/xag-deep-dives/xag-102-contrast).

Run the tests with Node 24 using `node --test "test/*.test.js"`.
