# Co-op on two computers

Co-op needs the browser's crypto, which browsers allow only on https pages and on localhost; on plain http the menu
says so. Both computers need internet (the players find each other through public signaling servers).

**Both computers need the same copy of the game**: unzip the same `ugh2-game.zip` on both (or both open the one https
server). A copy from another day may speak another version; then the screen says "The other player has another
version. Both: reload the page". Reloading helps on one shared https page; with two unzipped copies, unzip the same file on both.

**B, simplest: each computer runs its own copy.** Unzip `ugh2-game.zip`, then run `start.sh` (Linux, macOS) or
`start-windows.bat` (Windows). It opens http://localhost:8000/. It needs Python 3 and nothing else. Close the window to stop.

**A: this computer serves the other over https.** Start: `node tools/serve-https.mjs <build folder> <cert.pem> <key.pem> 8443`.
Stop: Ctrl+C. The second computer opens `https://<this computer's address>:8443/` and accepts the self-signed
certificate warning once. A firewall on this computer must first allow that port from your home network, for example 192.168.1.0/24. With ufw:
`sudo ufw allow from 192.168.1.0/24 to any port 8443 proto tcp`; afterwards
`sudo ufw delete allow from 192.168.1.0/24 to any port 8443 proto tcp`.

**It will not connect** ("the networks do not let you connect", or "Connecting to room..." for over half a minute)?
Press Escape and try again. Then check, on both computers:

- **Both in one home:** the browsers hide their address behind a `.local` name and must be able to look it up (mDNS, UDP
  port 5353). A firewall that decides per program, such as OpenSnitch, Little Snitch or Windows Defender Firewall, may block that for the
  browser, even only now and then: allow it there. Guest Wi-Fi and "client isolation" keep computers apart: use the normal Wi-Fi or a cable.
- **In two homes:** a phone hotspot, an office network or a VPN on either side may not allow a direct connection; try without it.
- **To find out whether the names are the cause:** turn the hiding off in one browser and try again. Firefox: `about:config`,
  `media.peerconnection.ice.obfuscate_host_addresses` to false. Chromium: start it with
  `--disable-features=WebRtcHideLocalIpsWithMdns`. Turn it back on afterwards.

**Worth knowing before you play.** A level is cleared when at least 85% of its passengers are delivered (one may be lost in levels 1 to 3); otherwise it
fails, the screen says how many were needed, and you can try again or leave. Escape during a level opens a menu: alone
it pauses (Continue, Restart level, Leave); in co-op the game goes on behind it (Continue, Leave). **New: races.** Race,
pick a course, then Against a friend: two copters through the gates of a long course, laps against each other.

## Checklist (one hosts, one joins)

1. Host: Online co-op, Invite a friend, Start, pick a pilot, Share link. Guest: open the link, pick another pilot. Both see two copters. Then once with the code: Online co-op, Join with a room code.
2. Fly both: each sees the other move smoothly, in the same place.
3. Carry a few passengers each; the fares and nuggets add up on both screens.
4. Water: host picks Enter a level code: EMBER (level 3). Knock a passenger into the water, then land on it to rescue them; let another drown.
5. Weather: level code THUNDER (level 7). Rain, wind and lightning look the same on both and push both copters.
6. Throw the stone and hit the other copter. Make a hard landing; it counts once.
7. Finish a level: the results show both pilots; buy something in the workshop on each side; the next level starts when both press Next level.
8. Guest reloads the page mid-level and joins again with the same link or code: back in the same level, with the upgrades bought.
9. Fail a level on purpose (deliver too few): both see how many were needed; it starts again once both pick Try again.
10. Escape on each side: the menu opens there only, and the game goes on behind it.
11. Race: host picks Race, a course, Against a friend and reads the code out; the guest joins with it. Fly the laps;
    both see the same gates, laps and finish times.
12. Host closes the tab: the guest is told the host left, and Enter goes back to the title.
13. Note anything odd: stutter, a copter jumping, sounds, text that does not fit. Say which computer and which browser it was on.
