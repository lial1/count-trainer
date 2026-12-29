# True Count

## Play and download

**[Download the latest Jade edition (ZIP)](https://github.com/lial1/count-trainer/archive/refs/heads/main.zip)** · [Browse the game files](public/) · [Game guide](ARCADE.md)

1. Extract the ZIP and open the `count-trainer-main` folder.
2. With Python 3 installed, double-click **Play.cmd** on Windows. On macOS or Linux, run `python3 scripts/launch.py` from that folder.
3. Keep the terminal open and choose **Guandan**, **Trainer**, or **Home game** in the browser. Press Ctrl+C in the terminal to stop the server.

In Guandan, choose **Practice with bots** for an offline game. Tap another player's name to send an emote. Open the gear menu to choose a background, four-color suits or one of three music tracks.

### Hosted game links

[Home](https://count-trainer-six.vercel.app/) · [Guandan](https://count-trainer-six.vercel.app/guandan) · [Home game](https://count-trainer-six.vercel.app/play)

The hosted site deploys separately from GitHub. If you see the original blackjack trainer on the homepage, use the ZIP above for the updated three-game menu.

### Original version

[Browse the original backup](https://github.com/lial1/count-trainer/tree/backup/original-2b41626c99) · [Download the original ZIP](https://github.com/lial1/count-trainer/archive/2b41626c99b1a02c55fe8df8afe71a41a180a33e.zip)

## Blackjack trainer

A Hi-Lo card counting trainer for blackjack. Play solo hands from a random 2, 4, 6 or 8 deck shoe, keep the running and true count, and get coached on the Illustrious 18 (plus the Fab 4 with late surrender on).

### What it does
- Deals a real shoe and checks your count when asked.
- Bet ramp tied to the true count.
- Deviation drill that quizzes index plays and repeats the ones you miss.
- Rules: dealer stands on soft 17 (hits soft 17 is a setting in the trainer and when creating a table), double after split, blackjack pays 3:2.

## Also in here
- Home game (`/play`): private online blackjack with friends, one of you is the bank.
- Guandan (`/guandan`): the Chinese climbing card game online with friends. Lobby with two teams (pick or randomize), turn timer, levels, wild cards, bombs and tribute. Hands are sent on a private line per player.

## How it was checked
- `npm run sim` plays millions of hands. Over 3M hands, flat-betting basic strategy loses about 0.43%, close to the expected 0.4%; deviations and the bet ramp move it positive.
- `npm run index-check` measures where each deviation actually flips, so the indices are tested, not just copied from a table.
- `npm test` runs the engine tests.

Plain HTML, CSS and JavaScript in `public/`, no dependencies.
