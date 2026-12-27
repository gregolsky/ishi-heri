# Ishi-heri Flying Taxi!

A stone-age pedal-copter taxi game for the browser, inspired by the 1992 game Ugh!: 35 levels, alone or with a friend over
WebRTC (no server of our own).

**Play it: https://gregolsky.pl/ishi-heri/** (a computer with a keyboard or gamepad, in Firefox or Chromium, or a phone held sideways).

## How to play

Land beside a waiting passenger; the cloud over their head shows their stop as a Roman numeral. Take them there quickly
and gently: they pay in gold nuggets, less for waiting and bumps, with a tip for a perfect landing. Pedalling tires you;
rest on the ground or on water, but resting only brings back a third of your strength: for the rest, drop the stone
on the tree and fly into the fruit that falls: it fills the bar. Touch a passenger in flight and you knock them off; if they fall in water, float near
them before they drown, and if they fall onto lower ground they are lost for good. At least 85 % of a level's passengers must arrive, or it fails; the first three levels allow one loss. Between levels, spend nuggets on upgrades in the workshop. Each cleared level gives a word that
brings you back to the next one.

| Does | Left pilot | Right pilot |
|---|---|---|
| pedal | W | Up |
| lean | A, D | Left, Right |
| down: fall faster | S | Down |
| stone: pick up, drop, lean to throw | Space | Enter |
| use the workshop gear (turbo, whistle or horn) | left Shift | right Shift |

Alone at the keyboard, use either side or both. Esc opens the menu in a level: continue, restart when alone, leave.

A gamepad works too, beside the keyboard. Browsers hide a pad until one of its buttons is pressed. A pad the browser knows flies
with the d-pad or left stick; A is the stone (and chooses in menus), B or X the gear (and sells in the workshop), Start the menu.
Any other pad opens a short set-up on the title screen that asks for each action once; Controls, "Set up a gamepad" does it again.
Unplugged while you play alone, it pauses the game. Pads need https or localhost in some browsers.

On a phone or tablet, buttons show in flight: arrows to lean under the left thumb (slide from one to the other), a big pedal under
the right one with down, the stone and the gear near it, and the menu at the top. Everything else is tapped. A key or a gamepad puts the
buttons away. The game asks for the whole screen where the browser allows it (iPhones do not: add it to the home screen instead), and
pauses when you turn the phone upright or leave the page. Opened upright, it shows what the game is and asks you to turn. Hosting co-op, keep the phone awake: the game runs on it.

**Two players, one computer** (title menu, and in the race menu): each chooses a pilot with their own keys, then both try their keys
together before they fly. The first pad that is pressed there flies pilot 2 and leaves the whole keyboard to pilot 1; two pads fly one
each. Either pauses and carries on; starting again, leaving and going on take both stone keys. The workshop is by turns, pilot 1
first, each with their own nuggets.

On menus the arrows or W, A, S, D move, Enter or Space chooses and Esc goes back. In the workshop X sells and Esc goes to
Next level. Leaving a game asks once more; the menu and the failed screen show the level's code, to come back with.

M turns all sound on and off anywhere; sound and music have their own volume in the title menu (Settings) and in the pause menu.

**Where to start**: Play alone, Invite a friend and Two players, one computer all ask first: continue at the furthest level reached in
this browser, start a new game from level 1 (nuggets and gear stay), or type a level code. A level code or an old level never lowers what was
reached; a code raises it once that level is cleared. The title's Continue goes back to the last level played the way it was played:
alone at once, or two at one computer through their screen with both pilots already chosen.

**Online co-op**: *Invite a friend* opens a room. Share link hands its link to the phone's share menu, or copies it on a computer; the
friend opens it, picks a pilot and is in. Or tell them the room code for *Join with a room code*. The game starts when they are in. You can
leave for a chat app to send the link and come back; the friend waits until you do. The link works while the room is open, for whoever has it.

Race: two laps through the gates, against the clock or against a friend (who follows your link, or joins with the code). A crash puts you back at your
last gate. Your best time on each course stays in this browser.

Who sees what in co-op: your friend's browser learns your IP address, a random player id that stays the same for this game,
your pilot and your upgrades. Google's and Cloudflare's STUN servers and six public Nostr relays (docs/PROTOCOL.md) learn your IP address and
that you are connecting, but not the room code; an invite link keeps it in the part after #, which is not sent to the web server. The game itself goes straight between the two browsers.

Progress (the level reached, nuggets, upgrades, sound settings, race times, gamepads) is kept in the browser, separately for each address: what you
earned on localhost does not move to https://gregolsky.pl/ishi-heri/ or back. A level's code works everywhere.

## Commands

Needs Node 22.12 or newer.

    npm install
    npm run dev        # play at the address it prints
    npm test           # rules, levels, networking
    npm run check      # type check + tests
    npm run build      # static site in dist/
    npm run e2e:coop   # two headless Chromiums play co-op (needs internet)

`python3 art/sfx/build.py ship` rebuilds the sounds in `public/sounds` from `art/sfx/picks.txt`; its `STYLE` line picks the
16-bit or the clean version (needs ffmpeg and numpy).

`npm run build:sprites`, `build:backgrounds` and `build:terrain` rebuild the art in `public/`; run `build:terrain` after
changing a map's rock, caves or water, or the terrain painter (a test says when a bake is stale). In the address, `?level=N` starts at level N and `?debug` shows the collision boxes.
The art and sound builds need sources and a pixel library that are not in the repository; the built files are.

A push to `main` type-checks, tests, builds and puts the game on GitHub Pages (`.github/workflows/deploy.yml`); if a test
fails, the page stays as it was. `dist/` works in any folder of any site, as all its paths are relative.

## Sound credits

Three sounds are used under CC BY ([3.0](https://creativecommons.org/licenses/by/3.0/), the man's call [4.0](https://creativecommons.org/licenses/by/4.0/)):

- The women's call for help: ["help me.wav"](https://freesound.org/s/360851/) by Deathstardude; trimmed, compressed, loudness and speed changed.
- The men's: ["sw_HelpVariations_2011_06_08.wav"](https://freesound.org/s/122058/) by jppi_Stu; trimmed, compressed, loudness and speed changed.
- The blizzard: ["Cold howling wind"](https://freesound.org/s/145230/) by alanmckinney; trimmed, compressed, loudness changed, made into a loop.

The other sounds are CC0 or made for this game. All sources and licences: `art/sfx/LICENSES.md`.

The music's source takes are not in the repository; `public/music` holds the finished loops.

## Folders

- `src/core` game rules, no browser · `src/level` map loading and checks · `src/net` co-op · `src/app` screen and keys
  (the terrain is a baked PNG per level, drawn with Canvas2D; the water over it is drawn live. `files.ts` and `levelFiles.ts` fetch the pictures of a level
  before it starts, and the next level's while it is played)
- `levels` maps (edit in Tiled) · `public` built art · `art` its sources · `tools` build scripts · `test` tests
- `docs` decisions (`DESIGN.md`), co-op messages (`PROTOCOL.md`), levels, weather, water, music
