# Network protocol, number 8

How the two browsers of a co-op game talk. The code is `src/net`; the tests are `test/net`, `peer`, `link` and `trystero.test.ts`.

`PROTOCOL` in `protocol.ts` is the number of this protocol, sent as `v` in `hello` and `welcome`. **Raise it with any change to
a message, a shared field, an event or an upgrade.** A different number, or none, counts as another version: the guest does not join,
both sides are told "The other player has another version. Both: reload the page" (in a running game: "Another version: both reload the page"), and nothing else in that message is read. (A build from before the
number existed has no such words: it only shows that nobody comes.)

Number 8 (2027-01-02, user): the caves moved after the volcano (they are inside its mountain), so the indexes 28 to 41 name
other maps again: 28–34 the volcano, 35–41 the caves. A build with number 7 would fly other rock without a word. No message changed.
Number 7 (2026-12-31, user): seven cave levels came in between winter and volcano, so a level's index (`level` in every message) means
another map from 28 on, and the race courses after the levels moved too: a build with number 6 would fly other rock without a word.
On a level with torches `snap` also has an optional `lit` (places in the level's list, ≤ 16), so a guest who joins late sees those
already burning; a bad list is left out, and a guest never sends one. The build with number 6 says "Both: get the same one" instead of "reload".

Still number 6 (2026-12-27), on purpose: the falling baskets add an optional `baskets` field to `snap`, the event `basketCaught`
and an optional `baskets: true` in `hello`. A build from before ignores unknown fields, but would refuse a whole `snap` with the
new event; so the host plans baskets, and sends the field and the event, only when its guest's `hello` said `baskets: true`. An older
guest: no baskets while it is in the game (if it joins mid-level the rest are dropped; what the host found is still paid). An older host: it never sends them, and a newer guest shows
none. A one-time item caught in a basket reaches the guest through `kit`, which it now takes from the host as it stands.
The workshop's bonuses change what the known upgrades do and add the optional `spare` (active items at home, in `hello`, `ready` and `snap`). An older host
ignores `spare` and knows no bonuses: no extra tip or patience, while a newer guest's own copter has its own bonuses (respawn, extra crash,
stamina, speed). A newer host gives an older guest the tip and patience it can see from its gear; that guest's own copter has none. Nothing is refused.
The user wants no version check for this, so the number stayed 6 although the rule above asks for a new one.
Number 6 (2026-12-25): the upgrade `chute`, the passenger states `floating` and `landed`, and the count `floated` in `stats`.
Number 5 (2026-12-24): no messages changed, but both sides must step copters alike (the guest predicts its own): a copter
whose middle is past the edge of the rock it touches slides off instead of landing, and the race stamina bar burns 4 a
second instead of 8. An older build would disagree with the host about who is parked and who is tired.
Number 4 (2026-12-24): the message `loaded`; the title card waits for the pictures on both sides.
Number 3 (2026-12-24): the event `passengerFell` (passenger, weight, x, y) and the count `fell` in `stats`.
Number 2 (2026-12-23): the races (`passed` and `finish` in a flight), failed levels and the shared fields that came with them.

## Channel

- Trystero 0.27, Nostr strategy. Public relays carry only the handshake; the game then talks browser to browser over one
  WebRTC data channel (`createDataChannel("data")`: ordered, reliable). One Trystero action, `m`, carries every message as JSON.
- Relays: our own list of six instead of Trystero's pick of five, one of which was dead (nostr.chaima.info)
  and one took only ten events a minute (relay.notoshi.win). Each passed three tries from Firefox with Trystero's own kind of event: both
  ways, and 24 of 24 events of 1.9 KB in 3 s. All are free and need no sign-up. All six are asked at once; one that both players reach is
  enough. bucket.coracle.social, relay.nostrhub.fr and yabu.me were in the old pick, so old and new copies still find each other
  there. The page's `connect-src` allows exactly these six: change both together (test/trystero.test.ts compares them).
- `trickleIce: false`: a player's network addresses travel inside the handshake's offer and answer, not after them. Sent after
  (Trystero's default), they were thrown away when they arrived while the other side still decrypted the offer: 4 of 9 test joins
  between Chromium and Firefox failed, 0 of 8 with the option. Each side decides this for what it sends, and reads both ways, so old
  and new copies still meet (as unreliably as before when the old one makes the offer): no new protocol number. The price: the offer waits for the first STUN answer plus 0.15 s (0.3 to 0.5 s
  in all, also with one or more STUN servers dead). With no STUN answer at all it waits up to 15 s; joining then took 28 s.
- While the connection lives, messages are neither lost, repeated nor reordered, as long as each stays under Trystero's
  16 KB one-frame limit; bigger ones go through a separate offer/accept path that may arrive after later small ones.
  Largest snapshot measured: 3.1 KB. When a connection breaks, what was on the way is gone.
- Frames over 64 KB are refused before download (`MAX_MESSAGE_BYTES`). Every message passes `decode`; a malformed one is
  dropped with one console warning per kind. A snapshot whose stone or fruit makes no sense is kept without that object. A host whose
  snapshots are all refused counts as silent (see Silence), so it cannot freeze the guest unnoticed.
- Room: `roomName(code)` = PBKDF2(code, 300 000 rounds). The code is also Trystero's password. `maxUsers: 2` counts people
  (a browser profile keeps one identity), so a second tab of either player's browser still gets in.
- Room errors (`room.onError`) go to the console; a full room, no relay and no route are also told to the player in the menu. Joining says
  "Cannot reach that room" (by a link: "Nobody answers in that room") after 30 s and goes on trying; Esc leaves.
- Invite link: `#join=CODE` (src/app/invite.ts). It carries the code, so whoever sees the link can come in; no message changes.

## Roles

The host runs the world and is always right about passengers, fares, pay, the stone, fruit, the pterodactyl, the clock and the
end of a level. The guest is always right about its own copter's flight (`FLIGHT_FIELDS`). Host id 0, guest id 1.

## Messages

| Message | From | When | Fields and limits | Receiver |
|---|---|---|---|---|
| `hello` | guest | once per connection made; with `back: true` once a second while the host is silent | `v`; `pilot` text ≤ 40; `gear` known upgrades at existing levels, one active item at most; `kit` optional, supplies; `spare` optional, active items owned but not in use (they count for the workshop's bonuses); each id once; `back` optional; `baskets` optional, `true` | Host: new peer becomes the guest (an older guest is dropped first). With `back`, only if the seat is free. The same peer again: ignored |
| `welcome` | host | answer to `hello` | `v`; `id` 1; `level` whole ≥ 0 | Guest: loads that level afresh, `ownId = id`, remembers this host. Unknown level, or once in a game a level for a racer or a course for anyone else: ignored |
| `flight` | guest | every 2 ticks (30/s), and at once with an event; not during the title card, when the host ignores it; while its pictures are still coming after the card, its standing copter | `level`; `c`: x, y ±1e6, vx, vy ±5000, ang ±360, stamina 0–1000, ground, dead 0–60, hurt 0–60, crashes, unwind 0–1, soak 0–10, plates 0–9, pouch 0–9, wait 0–60, passed 0–1000, finish 0–1e6 (races); `ev` ≤ 8 of `GUEST_EVENTS` (crash, landings, gearUsed, snack) | Host: copies onto copter 1, keeps the longer `hurt`; events count next tick, always as copter 1's |
| `drop` | guest | stone key pressed | `level`; `dir` −1, 0, 1 | Host: the key for one tick |
| `loaded` | guest | once per level it loads (after `welcome`, the first `snap` of a new level or of a retry), when it has the level's pictures | `level` | Host: the title card may run |
| `ready` | guest | once, on Next level or Try again | `level`; `gear`, `kit`, `spare` as in `hello` | Host: counts only while the level is over |
| `snap` | host | every 3 ticks (20/s), title card included | `level`, `intro`, `events` ≤ 64, and `SHARED_FIELDS`: t, copters ≤ 4, passengers ≤ 32, stone, fruit, ptero, score, delivered, done, failing 0–60, nextFare, skipped, mayLose, stats, gear, and optional `kit` and `spare` per pilot; `baskets` optional (plan ≤ 4, basket or null, `found` ≤ 100 a pilot, `pranks` end times; only to a guest that said `baskets`); numbers ±1e6, a copter's `load` 0–10, ids whole ≥ 0, `intro` 0–5 | Guest: ignores a level it would not take in a `welcome`; loads the level if it differs or its own was over and this one is not (a retry), then copies all but its own copter's flight (and in a race the clock, see A race). A `pteroHit` on it counts only while it is not protected (`hurt` 0), so hits that queued up while its tab slept land once |

Messages with another `level` than the host's are ignored. About 40 KB/s from host to guest and back in all.

## Order

1. Connected: both sides hear "peer joined". Guest sends `hello`; host answers `welcome`, then `snap`s.
2. Play: `flight`/`drop` one way, `snap` the other. The title card runs on the host's clock, once both have the level's pictures (see Pictures).
3. End: the host sets `done`; the same `snap` brings `done`, the score and the final `stats`, so both show the same results.
   Each browser adds its own pilot's nuggets to its own purse, once per level and page.
   A failed level is `done` with `failing` > 0 (seconds since too many were lost), event `levelFailed`; it pays nothing.
4. Workshop, or the failed screen's Try again: guest sends `ready`; host starts the next level (after a failure the same one) when both are ready, or at once if there is no guest. The guest
   follows on the first `snap` with the new `level`, or with `done` false again.
5. After the last level there is no workshop: each side goes back to the title by itself.
6. Leaving from the results, the failed screen, after a race, or while waiting for the other pilot (asked for twice) goes to the title. The other side
   sees a peer leave like any other: a waiting host flies on alone, a guest is told that the host has left.

## A race

The same messages. Both sides hold one list, the levels and then the race courses, so `level` also says which course it is.

- Each pilot's own browser counts its copter's gates (`passed`) and its time in seconds after "go" (`finish`, 0 until the last gate).
  The host takes them from the guest's `flight`, within reason (`believed` in `src/core/race.ts`): never fewer gates than before, nothing
  before "go", nothing once the race is over, and a finish at most 10 s off the host's own clock (and never under half of it), so a slow
  connection costs no time.
- The guest's clock follows the host's until "go", then it is its own: a host whose tab sleeps does not stop it, and snapshots that
  come faster or slower do not move it. Only when it is 0.5 s or more behind (the guest's own tab slept) does it catch up.
- A guest that raced on alone while the host's tab slept through the countdown goes back to its start: when the newest snapshot is
  from before "go" and the guest's clock is over 1 s ahead of it (`GuestSession.waitForGo`). Snapshots that are only late do not count: they arrive
  together, and the newest of them decides.
- The guest takes the host's count of its gates when the host has more, and once the race is `done` whatever the host has, so both
  screens show the same result, crashes too. A best time is saved only if the pilot's own page counted every gate, and from its own clock
  (`Session.ownTime`), so a host cannot write one into the guest's browser.
- `done` comes when everyone has finished, or 30 s after the first. Equal times are a draw, on both screens. `gear` counts for nothing: no workshop upgrades in a race.
- `ready` asks for a rematch: the same course again once both are ready. A game never goes from a race to the levels or back.
- A guest away for over 30 s before it has finished loses its copter. Back again, it starts from the first gate, unless a last report of its
  old flight reaches the host first: then both go on from there.
- A result stands: the copter of a guest who has finished, or of anyone once the race is over, stays when they leave. The same player
  coming back gets its gates, time and crashes; another player takes the copter's place with none.

## Pictures

Each side draws and simulates nothing of a level before its own pictures of it are here; it shows the loading screen (`src/app/loading.ts`).

- The host holds the title card, and with it the world, until its own pictures are here and the guest has said `loaded`. Snapshots go on
  meanwhile with the full `intro`, so the guest's card stands still too. After 2 s the side that has its pictures shows "Waiting for your friend...".
- It waits 30 s at most for a guest, counted once per level even if the guest reloads. Then it flies on; the guest keeps its loading screen
  and its seat (it reports its standing copter) and joins in when its pictures are here.
- A guest who leaves ends the wait at once. One who joins after the card holds nothing up.
- A level's first card is the journey map (`NET.mapCard`, 3.5 s; a retry and a race: `NET.titleCard`, 1.8 s). No message says so: an `intro` above
  `NET.titleCard` does, and the guest then shows the map until the card is over. A guest who joins during the map starts it again for both. The
  number did not change for it: `intro` was always allowed up to 5, so a build without the map shows its title card for the longer time.

## Silence

Each side counts seconds since the last message that counts: for the host any message of its guest, for the guest a snapshot that passed
`decode`. Only its own play time counts, so a tab that slept does not wake up and blame the other.

- 1 s: the guest says `hello` with `back`, and again each second. Harmless while it still has its seat.
- 3 s: "No word from the other pilot..." at the top of the screen. It goes after 1 s of steady messages, so hiccups do not make it blink.
- 30 s: the host gives up the guest's copter (not one with a race result); its rider walks home and the level can end. The guest gets back in with its next `hello`.
- A second tab that joins takes the seat. The first tab shows the notice, and gets the seat back only when the second leaves.

## Coming back

The host remembers the last guest's player id (Trystero's `userId`, the same after a reload). The same player keeps the nuggets earned
on this level, unless it has already been sent the end of the level and so been paid. Another player starts from nothing.

## Host

```mermaid
stateDiagram-v2
  [*] --> Alone
  Alone --> Together: hello / welcome, copter 1 added
  Together --> Together: hello from another peer / old guest out, new one in
  Together --> Alone: peer left or silent for 30 s / copter 1 removed, its rider walks home
  state "Each of Alone and Together" as L {
    [*] --> Card
    Card --> Card: pictures missing here or at the guest (30 s at most)
    Card --> Play: 1.8 s or a key
    Play --> Over: no fares and no passengers left, or too many lost
    Over --> Waiting: host ready
    Waiting --> Card: guest ready, or no guest / next level, or the failed one again
  }
```

## Guest

```mermaid
stateDiagram-v2
  [*] --> Connecting
  Connecting --> Connecting: peer joined / hello
  Connecting --> Playing: welcome / load level
  Playing --> Over: snap with done
  Over --> Ready: Next level / ready
  Ready --> Playing: snap with a new level or done false
  Playing --> Stranded: host left
  Over --> Stranded: host left
  Ready --> Stranded: host left
  Over --> [*]: Esc
  Ready --> [*]: Esc
  Stranded --> Playing: line back, hello, welcome
  Stranded --> [*]: Enter (or Esc behind the results)
  Playing --> Playing: silence / hello back, welcome
  Connecting --> [*]: Esc
```

Esc during a level opens a menu. In co-op the game goes on behind it, and only Leave is offered besides Continue.

## Who sees what

- The other player's browser learns your public IP address, a lasting random player id for this game (kept in IndexedDB), your pilot and upgrades.
- Google's and Cloudflare's STUN servers learn your IP address and that you are making a direct connection.
- The six public introduction servers (`RELAYS` in src/net/trystero.ts) learn your IP address, the time, and a slow hash of the room name, and pass on the handshake. It is encrypted with the room code: they cannot read the addresses in it. They run under different names and we have no say over them.
- No server sees the game's messages. There is no relay fallback (TURN), so some networks cannot connect at all.
