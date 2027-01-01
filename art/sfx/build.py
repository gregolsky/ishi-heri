#!/usr/bin/env python3
"""Rebuilds candidates/, index.html and LICENSES.md from originals/ (needs numpy and ffmpeg).
Run: python3 art/sfx/build.py   |   first time: build.py <download folder>, which fills originals/.
Every option: name.ogg (trimmed, loudness matched) + name.16bit.ogg (also pitched if noted, 16 kHz, 4-bit ADPCM)."""
import base64, html, json, math, os, re, shutil, subprocess, sys, tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR, LO = 44100, 16000

CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/'
OGA = 'https://opengameart.org/content/'
# key: (folder in the download, title, author, source page)
# ---------- the game's own files: `python3 build.py ship` ----------
# Which version the game ships: '16bit' or 'clean'. Change it, then run `python3 build.py ship`.
STYLE = '16bit'
# The files hold this much (s) of a loop's other end on both sides, and play from LEAD on: an MP3 decoder may add up to 0.1 s of silence in front.
PAD, LEAD = .3, .15

PACKS = {
  'crea': ('gh-80-CC0-creature-SFX', '80 CC0 creature SFX', 'rubberduck', OGA + '80-cc0-creature-sfx'),
  'crea2': ('gh-80-CC0-creature-sfx-2', '80 CC0 creture SFX #2', 'rubberduck', OGA + '80-cc0-creture-sfx-2'),
  'rpg': ('gh-80-CC0-RPG-SFX', '80 CC0 RPG SFX', 'rubberduck', OGA + '80-cc0-rpg-sfx'),
  'water': ('gh-40-cc0-water-splash-slime-sfx', '40 CC0 water / splash / slime SFX', 'rubberduck', OGA + '40-cc0-water-splash-slime-sfx'),
  'loops': ('gh-30-cc0-sfx-loops', '30 CC0 SFX loops', 'rubberduck', OGA + '30-cc0-sfx-loops'),
  'retro': ('gh-50-CC0-retro-synth-SFX', '50 CC0 retro / synth SFX', 'rubberduck', OGA + '50-cc0-retro-synth-sfx'),
  'bfh': ('gh-75-cc0-breaking-falling-hit-sfx', '75 CC0 breaking / falling / hit SFX', 'rubberduck', OGA + '75-cc0-breaking-falling-hit-sfx'),
  'sfx2': ('gh-100-cc0-sfx-2', '100 CC0 SFX #2', 'rubberduck', OGA + '100-cc0-sfx-2'),
  'k-jing': ('gh-kenney_musicjingles/Audio', 'Music Jingles', 'Kenney', 'https://kenney.nl/assets/music-jingles'),
  'k-ui': ('gh-kenney_interfacesounds/Audio', 'Interface Sounds', 'Kenney', 'https://kenney.nl/assets/interface-sounds'),
  'k-imp': ('gh-kenney_impactsounds/Audio', 'Impact Sounds', 'Kenney', 'https://kenney.nl/assets/impact-sounds'),
  'k-rpg': ('gh-kenney_rpgaudio/Audio', 'RPG Audio', 'Kenney', 'https://kenney.nl/assets/rpg-audio'),
  'k-cas': ('gh-kenney_casinoaudio/Audio', 'Casino Audio', 'Kenney', 'https://kenney.nl/assets/casino-audio'),
  'mm': ('gh-MMRetroArcadeSoundsPack1_0_5', 'Free Retro Arcade Sounds Pack 1.0.5', 'The Motion Monkey', 'http://www.themotionmonkey.co.uk/free-resources/retro-arcade-sounds/'),
  'whis': ('gh-bb - Slide Whistle (Aug 2021)', 'Slide Whistle (Aug 2021)', 'Ben Burnes (Abstraction)', 'https://gumroad.com/ben_burnes'),
  'woosh': ('gh-Micro Pack - Organic Wooshes', 'Micro Pack: Organic Wooshes', 'Ben Burnes (Abstraction)', 'https://gumroad.com/ben_burnes'),
  'smol': ('gh-bb - Smol Mechanisms (May 2021)', 'Smol Mechanisms (May 2021)', 'Ben Burnes (Abstraction)', 'https://gumroad.com/ben_burnes'),
}
# authors who changed their name on Freesound since the dataset
NEW_NAMES = {'363092': dict(uploader='TheWoodlandNomad'), '122058': dict(license='http://creativecommons.org/licenses/by/4.0/'), '417750': dict(license='http://creativecommons.org/licenses/by/4.0/'), '404327': dict(license='http://creativecommons.org/licenses/by/4.0/'),
  '234039': dict(uploader='AmeAngelofSin', license='http://creativecommons.org/licenses/by/4.0/'), '362335': dict(license='http://creativecommons.org/publicdomain/zero/1.0/'),
  '166135': dict(uploader='Adam_N (account deleted)'), '171758': dict(uploader='Adam_N (account deleted)')}
MIRROR = 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/tree/f2b6264f9ab89fabc266914c3654685d68c5a39b'

def f(pack, file, note, start=0, dur=None, pitch=1.0): return dict(pack=pack, file=file, note=note, start=start, dur=dur, pitch=pitch)
def fs(i, note, start=0, dur=None, pitch=1.0): return f('fs', f'{i}.wav', note, start, dur, pitch)
def syn(fn, note): return dict(synth=fn, note=note, pitch=1.0)

def takes(group, need, title, when, n, *opts):
    """A sound in `n` versions (need, need-2, ...), so that it never repeats like a clock. `opts`: option by version."""
    return [(group, need + (f'-{k + 1}' if k else ''), title + (f', take {k + 1}' if k else ''), when, 2, 0, [dict(o(k), take=k) for o in opts]) for k in range(n)]

# (group, need, title, when it plays / GameEvent, priority 1-3, loop, options; the first option is the recommended one)
N = [
 ('Copter', 'pedal', 'Pedalling (one crank turn)', 'while pedalling; repeat it faster or slower with the speed', 1, 0, [
   f('k-rpg', 'creak3.ogg', 'Short wooden creak, 0.3 s. Fits a wooden crank best.'),
   f('smol', 'Ratchet Muted 1.wav', 'Soft ratchet click.'), syn('crank', 'Two wooden knocks and a creak.')]),
 ('Copter', 'rotor-loop', 'Rotor loop', 'in the air; playback speed follows the rotor', 1, 1, [
   syn('rotor', 'Leather blades: four soft whups. Even beats and no motor hum, so it survives speed changes.'),
   f('mm', 'Vehicles/ogg/HelicopterLoop6.ogg', 'Low arcade helicopter, 98 % bass: may vanish on laptop speakers.'),
   f('woosh', 'Twirl 4.wav', 'A real stick twirled in the air.', .15, 1.3)]),
 ('Copter', 'take-off', 'Take-off', 'leaving the ground (no event yet)', 2, 0, [
   f('whis', 'Quick Rise 2.wav', 'Rising slide whistle, comic.'), f('retro', 'power_up_05.ogg', 'Rising synth blip.'),
   f('mm', 'Misc/ogg/Swipe5.ogg', 'Airy swipe.')]),
 ('Copter', 'land-soft', 'Soft landing', 'landed', 1, 0, [
   f('k-imp', 'impactWood_medium_000.ogg', 'Short wooden knock.'), f('rpg', 'wood_03.ogg', 'Drier, brighter wood.'),
   f('k-imp', 'footstep_wood_000.ogg', 'Very soft, dull.')]),
 ('Copter', 'land-perfect', 'Perfect landing', 'perfectLanding', 2, 0, [
   f('k-jing', 'Steel jingles/jingles_STEEL08.ogg', 'Two rising steel-drum notes.'), f('k-ui', 'confirmation_001.ogg', 'Clean rising chime.'),
   syn('perfect', 'Rising marimba arpeggio.')]),
 ('Copter', 'land-hard', 'Hard landing', 'hardLanding', 1, 0, [
   f('bfh', 'bfh1_hit_02.ogg', 'Low, heavy thump.'), f('k-imp', 'impactPunch_heavy_000.ogg', 'Punchier.'),
   f('bfh', 'bfh1_wood_falling_01.ogg', 'Clattering wood.')]),
 ('Copter', 'bump-rock', 'Bump into rock', 'touching rock below crash speed (no event yet)', 1, 0, [
   f('k-imp', 'impactMining_000.ogg', 'Dull rock hit with small debris.'), f('rpg', 'item_stone_01.ogg', 'Lighter stone tap.'),
   f('bfh', 'bfh1_rock_falling_02.ogg', 'Knock and rebound.')]),
 ('Copter', 'crash', 'Crash', 'crash', 1, 0, [
   f('bfh', 'bfh1_rock_breaking_01.ogg', 'Rock breaking.', 0, None, .7), f('retro', 'retro_explosion_03.ogg', 'Most console-like: noise burst.'),
   f('bfh', 'bfh1_wood_breaking_03.ogg', 'Wood snapping.', 0, None, .7)]),
 ('Water', 'splash', 'Splash', 'copter, passenger or fruit into water', 1, 0, [
   f('water', 'splash_02.ogg', 'Full splash, 0.6 s.'), f('water', 'splash_08.ogg', 'Brighter, busier.'), fs(148317, 'Medium splash, longest.')]),
 ('Water', 'stone-sunk', 'Stone sinks', 'stoneSunk', 2, 0, [
   f('water', 'splash_09.ogg', 'Short deep plop.'), f('water', 'splash_10.ogg', 'Shorter plop.'), f('water', 'bubble_02.ogg', 'Bubbly.')]),
 ('Water', 'swim', 'Swimming stroke', 'one per stroke', 2, 0, [
   fs(316571, 'Paddle stroke, medium.'), fs(316576, 'Paddle stroke, longer.'), f('water', 'splash_13.ogg', 'Small splash.')]),
 ('Water', 'drown', 'Drowning', 'passengerDrowned', 1, 0, [
   f('water', 'bubble_01.ogg', 'Bubbles going under.', 0, None, .85), f('crea', 'burble_01.ogg', 'Gurgling voice.'), syn('drown', 'Bubbles falling in pitch.')]),
 ('Voices', 'call-help-f', 'Call for help, women', 'passenger in the water', 1, 0, [
   fs(360851, 'Your pick. High "help me!"; its author tags it as a woman. CC-BY.'), fs(242873, 'A woman pleading: "please, please, please".')]),
 ('Voices', 'call-help-m', 'Call for help, men', 'passenger in the water', 1, 0, [
   fs(122058, 'One "help" out of six by an adult man. CC-BY.', 4.36, .82), fs(351598, 'CC0: yelling in a tunnel; first 1.6 s of a long clip.', 0, 1.6)]),
 ('Voices', 'call-taxi-f', 'Calls the taxi, women', 'passenger starts waiting', 1, 0, [
   f('crea', 'howl.ogg', 'Your pick. Small high howl, about 500 Hz. The author does not say who made it; it is too high for our men.'), fs(235019, 'A woman says "hey" (Japanese intonation).')]),
 ('Voices', 'call-taxi-m', 'Calls the taxi, men', 'passenger starts waiting', 1, 0, [
   fs(328842, 'A man yells "hey!" outdoors; one of several.', .9, .34), fs(156510, 'A sung-out "Hey", cut to 1.1 s. Sounds male when measured; the author does not say.', 0, 1.1), fs(246304, 'A man shouts "ey!". CC-BY.')]),
 ('Voices', 'happy-f', 'Happy, women', 'good service, thanks', 1, 0, [
   fs(235169, 'Your pick. Funny high "yay", woman.'), fs(235053, 'A woman says "yay" in Japanese.')]),
 ('Voices', 'happy-m', 'Happy, men', 'good service, thanks', 1, 0, [
   fs(166135, 'Short "ha ha!", man.', 0, None), fs(166141, 'A quiet, genuine laugh, man.'), fs(166139, 'An old man laughing, but meant to be evil.')]),
 ('Voices', 'impatient-f', 'Impatient, women', 'patience running out', 1, 0, [
   fs(252222, 'Your pick. Heavy sigh, woman.'), fs(242625, 'Another heavy sigh by the same woman, longer.')]),
 ('Voices', 'impatient-m', 'Impatient, men', 'patience running out', 1, 0, [
   fs(171758, 'Groan, man, cut to 1.4 s.', .4, 1.4), fs(417750, 'Sad sigh, man. CC-BY.', 0, 1.3)]),
 ('Voices', 'angry-f', 'Angry, women', 'hard landing with her on board, or stunned', 1, 0, [
   fs(271242, 'Cartoon angry woman scream.'), fs(252221, 'Angry huffing, woman.')]),
 ('Voices', 'angry-m', 'Angry, men', 'hard landing with him on board, or stunned', 1, 0, [
   f('crea', 'troll_03.ogg', 'Your pick. Short gruff "hrr", low.'), fs(404327, 'A man groans. CC-BY.', 3.75, .5)]),
 ('Voices', 'heavy-f', 'Heavy passenger, women', 'boards; none of the women is heavy now, so it is not heard', 3, 0, [
   fs(242622, 'Short grunt, woman.'), fs(252231, 'Rough grunt, woman.')]),
 ('Voices', 'heavy-m', 'Heavy passenger, men', 'boards', 2, 0, [
   f('crea2', 'grunt_07.ogg', 'Your pick. Strain that swells, low.'), f('crea', 'grunt_01.ogg', 'Low strained grunt.'), f('mm', 'Vocal/ogg/Hit11.ogg', 'Deep "umph".')]),
 ('Voices', 'knocked-f', 'Knocked off, women', 'passengerKnocked', 1, 0, [
   f('crea', 'hurt_03.ogg', 'Your pick. Short high "ow", about 500 Hz. The author does not say who made it; it is too high for our men.'), fs(234039, 'A woman says "ouch". CC-BY.', .05, .36)]),
 ('Voices', 'knocked-m', 'Knocked off, men', 'passengerKnocked', 1, 0, [
   fs(362335, 'A man says "ow".'), fs(404327, 'A man says "oof". CC-BY.', .67, .3)]),
 ('Fares', 'boarded', 'Boarding', 'boarded, passengerRescued', 1, 0, [
   f('k-jing', 'Pizzicato jingles/jingles_PIZZI08.ogg', 'Two rising plucked notes.'), f('k-rpg', 'cloth3.ogg', 'Cloth and shuffling.'), syn('boarded', 'Two marimba notes.')]),
 ('Fares', 'delivered', 'Delivered', 'delivered', 1, 0, [
   f('k-jing', 'Steel jingles/jingles_STEEL10.ogg', 'Four rising steel-drum notes.'), f('k-jing', 'Pizzicato jingles/jingles_PIZZI10.ogg', 'The same tune, plucked.'),
   f('k-jing', 'Steel jingles/jingles_STEEL15.ogg', 'More playful tune.')]),
 ('Fares', 'pay-nugget', 'Nugget payment', 'delivered with a fare; one per nugget', 1, 0, [
   f('rpg', 'item_coins_02.ogg', 'Coins tumbling, 0.5 s.'), f('k-rpg', 'handleCoins2.ogg', 'Coins in a hand.'), syn('nugget', 'Two bell notes, arcade style.')]),
 ('Things', 'stone-grab', 'Stone picked up', 'stoneGrabbed', 2, 0, [
   f('rpg', 'stones_04.ogg', 'Short stone scrape.'), f('bfh', 'bfh1_rock_falling_04.ogg', 'Pebbles.'), f('sfx2', 'sfx100v2_stones_01.ogg', 'Brighter pebbles.')]),
 ('Things', 'stone-throw', 'Stone thrown', 'stoneDropped with a lean', 2, 0, [
   f('woosh', 'Classic Swish 1.wav', 'Clean swish.'), f('mm', 'Misc/ogg/Swipe15.ogg', 'Retro swipe.'), f('woosh', 'Gentle Swish.wav', 'Softer, longer.')]),
 ('Things', 'stone-hit', 'Stone hits', 'stone on ground, tree or pterodactyl', 1, 0, [
   f('bfh', 'bfh1_hit_06.ogg', 'Solid thud.'), f('k-imp', 'impactMining_002.ogg', 'Rocky, with debris.'), f('bfh', 'bfh1_rock_falling_08.ogg', 'Hit and small bounces.')]),
 ('Things', 'tree-shake', 'Tree shaken', 'stone or copter hits the tree', 2, 0, [
   syn('rustle', 'Leaves rustling. No good free recording was reachable.'), f('k-imp', 'footstep_grass_002.ogg', 'Short grassy crunch.'), f('k-rpg', 'cloth4.ogg', 'Cloth used as leaves.')]),
 ('Things', 'fruit-fall', 'Fruit falls', 'fruitFell', 2, 0, [
   f('k-ui', 'drop_002.ogg', 'Small round "bloop".'), f('k-imp', 'impactSoft_medium_000.ogg', 'Soft thump.'), f('crea', 'misc_03.ogg', 'Pop made with the mouth.')]),
 ('Things', 'eat', 'Eating', 'fruitEaten', 1, 0, [
   fs(250106, 'A real bite of an apple.', .34, .66), f('crea', 'eat_01.ogg', 'Quick munch.'), fs(181922, 'Very crisp crunch.', .32, .42)]),
 ('Animals', 'ptero-cry', 'Pterodactyl cry', 'attack warning', 1, 0, [
   fs(188041, 'Vulture done by a human voice, then edited.', 0, .42, .85), f('crea2', 'monster_19.ogg', 'Raspy screech.'), fs(340940, 'Throat screech, cut to 1.2 s.', .3, 1.2)]),
 ('Animals', 'ptero-flap', 'Pterodactyl wings', 'one flap', 2, 0, [
   fs(330963, 'Big wing made with gloves.', .6, .45, .8), fs(389170, 'Cotton cloth.'), fs(244976, 'Flag flapping, low.')]),
 ('Animals', 'ptero-hit', 'Pterodactyl knocked out / hits you', 'pteroKnockedOut, pteroHit', 1, 0, [
   f('crea', 'hurt_02.ogg', 'High squeal.'), f('crea2', 'die_04.ogg', 'Longer squeal.'), f('crea', 'monster_05.ogg', 'Lower squawk.')]),
 ('Animals', 'dino-snore', 'Dinosaur snores', 'sleeping dinosaur near the camera', 2, 0, [
   fs(108522, 'One cartoon snore; much lower in the 16-bit version.', 4.2, 1.25, .6), fs(108519, 'In and out, faster.', .55, 1.5, .6), f('crea2', 'snore_02.ogg', 'Short, rattling.', 0, None, .7)]),
 ('Animals', 'spider-crawl', 'Spider crawls', 'while a spider slides on its thread; faster when it flees', 1, 1, [
   syn('skitter', 'Eight small dry legs ticking on stone, quick and light.'),
   fs(406661, 'Real fingernails drumming on a table, three hands at once: woody, a galloping run.') | dict(hands=3),
   fs(253638, 'Scuttling over a wooden floor with an echo: hollow and the creepiest.', 1, 6)]),
 ('Animals', 'bat-screech', 'Bats startled', 'a roost of bats wakes', 2, 0, [
   syn('bats', 'Thin chirps sliding down, five bats at once, over fast wings.'),
   fs(217767, 'Real pet rats begging for food, made smaller: raspy, over our wings.') | dict(flock=[(6.38, .17), (4.46, .24), (3.63, .2), (8.16, .22), (10.19, .22), (7.24, .15), (1.9, .15)], up=1.55),
   fs(143125, 'Another real rat, squeaking clearly, made smaller: rounder and more like birds, over our wings.') | dict(flock=[(7.84, .21), (7.36, .19), (6.9, .17), (9.34, .21), (9.79, .2), (8.53, .16), (6.38, .13)], up=1.7)]),
 ('Animals', 'dino-wind', 'Dinosaur breath / side wind', 'inside a wind area', 1, 1, [
   fs(135034, 'Steady wind, made as a 6 s loop.'), fs(115759, 'Very short; change its speed to get gusts. CC-BY.'), syn('wind', 'Wind that swells and fades.')]),
 ('Weather', 'water-rise', 'Rising water rumble', 'warning, 3 s before a rise and while it lasts', 1, 1, [
   syn('rumble', 'Ground rumble with stones; enough mid tones for laptop speakers.'), fs(234736, 'Tail of real thunder, looped.', 1, 6), f('loops', 'ambient_01.ogg', 'Deep, even hum.')]),
 ('Weather', 'rain', 'Rain', 'rain levels', 1, 1, [
   f('water', 'loop_rain.ogg', 'Even rain, 7 s.'), fs(392980, 'Drops on an old wooden roof.'), fs(232731, 'Duller: rain on a cabin roof.', 0, 10)]),
 ('Weather', 'thunder', 'Thunder', 'lightning', 1, 0, [
   f('sfx2', 'sfx100v2_thunder_01.ogg', 'Rolls in, then rumbles, 4.5 s.'), fs(128343, 'Very close clap, cut to 4 s.', 0, 4), f('retro', 'retro_explosion_05.ogg', 'Short synthetic boom.', 0, None, .6)]),
 ('Weather', 'sandstorm', 'Sandstorm', 'desert storm', 1, 1, [
   syn('sand', 'Hissing sand in gusts.'), f('loops', 'noise_01.ogg', 'Even noise, 7 s.'), f('loops', 'noise_02.ogg', 'Brighter noise, 4 s.')]),
 ('Weather', 'blizzard', 'Blizzard', 'winter storm', 1, 1, [
   fs(145230, 'Cold howling wind. The best match, but CC-BY.', 6, 12), fs(333900, 'Windy winter night, made as a loop. CC-BY.'), syn('blizzard', 'Whistling wind; no credit needed.')]),
 ('Weather', 'embers', 'Embers and lava', 'volcano', 2, 1, [
   fs(363092, 'Crackling log fire.', 4, 10), fs(188038, 'Popping fireplace, 3 s.'), fs(352904, 'Bubbling mud with steam: good for lava.', 1, 10)]),
 ('Level', 'level-clear', 'Level finished', 'levelClear', 1, 0, [
   syn('clear', 'Marimba and log-drum fanfare, 1.7 s. Closest to the planned music.'), f('k-jing', 'Steel jingles/jingles_STEEL02.ogg', 'Rising steel-drum run.'),
   fs(397353, 'Brass "ta-da!".')]),
 ('Level', 'level-fail', 'Level failed', 'passengerLost, too few fares', 1, 0, [
   f('k-jing', 'Steel jingles/jingles_STEEL01.ogg', 'Falling steel-drum run.'), f('k-jing', 'Pizzicato jingles/jingles_PIZZI07.ogg', 'Four falling plucked notes.'), f('whis', 'Wobble Fall.wav', 'Sad slide whistle, comic.')]),
 ('Level', 'count-tick', 'Results count-up tick', 'many times a second', 2, 0, [
   f('k-ui', 'pluck_002.ogg', 'Short pluck.'), f('rpg', 'item_gem_02.ogg', 'Small gem tap.'), syn('tick', 'Woodblock.')]),
 ('Menus', 'shop-buy', 'Workshop: buy', 'purchase', 1, 0, [
   f('mm', 'Misc/ogg/Kerching3.ogg', 'Retro "ker-ching".'), f('rpg', 'item_coins_03.ogg', 'Coins put down.'), syn('buy', 'Coin and hammer.')]),
 ('Menus', 'shop-sell', 'Workshop: sell', 'sale', 2, 0, [
   f('k-rpg', 'handleCoins.ogg', 'Coins poured into a hand.'), f('rpg', 'item_coins_01.ogg', 'Short coins.'), f('k-cas', 'chipsHandle4.ogg', 'Rattling chips.')]),
 ('Menus', 'shop-denied', 'Workshop: cannot buy', 'too few nuggets', 1, 0, [
   f('k-ui', 'error_006.ogg', 'Low double knock.'), f('k-ui', 'question_004.ogg', 'Falling fourth.'), syn('denied', 'Two dull log-drum hits.')]),
 ('Menus', 'menu-move', 'Menu: move', 'cursor', 1, 0, [
   syn('move', 'One marimba tap.'), f('k-imp', 'impactWood_light_000.ogg', 'Light wooden tap.'), f('k-ui', 'select_006.ogg', 'Soft double tap.')]),
 ('Menus', 'menu-confirm', 'Menu: confirm', 'choice made', 1, 0, [
   syn('confirm', 'Two rising marimba notes; a pair with "move".'), f('k-ui', 'confirmation_004.ogg', 'Electronic chime.'), f('retro', 'power_up_01.ogg', 'Rising synth run.')]),
]

# now and then, by biome (src/app/background.ts)
NOW = 'now and then, quietly'
N += [
  *takes('Caves', 'cave-drip', 'Water drop in a cave', 'now and then at a pool', 3, lambda k: syn('drip', 'A clear round "plink" with a cave echo.'),
    lambda k: fs(351623, 'Real drops, wetter and softer; the cave echo is ours.', *[(1.66, .15), (3.36, .2), (2.09, .2)][k]) | dict(cave=.5),
    lambda k: fs(422872, 'A real drip in a cave, low and dark, with its own echo.', *[(2.4, 1.3), (3.87, 1.5), (2.4, 1.3)][k], [1, 1, 1.25][k])),
  *takes('Plains', 'plains-bird', 'A bird sings', NOW, 3, lambda k: fs([189540, 189533, 189540][k], 'A real blackbird, a short phrase.', *[(0, 1.02), (0, .85), (.55, .9)][k]),
    lambda k: fs(271150, 'A titmouse: one high note, four times.', *[(0, 1.3), (.27, 1.0), (0, .75)][k])),
  *takes('Plains', 'plains-cricket', 'A cricket', NOW, 3, lambda k: fs([164482, 164485, 164482][k], 'A single real cricket.') | ([{}, {}, dict(twice=.55)][k]),
    lambda k: fs(400663, 'Two quick chirps.', *[(.2, .8), (.25, .3), (.68, .3)][k])),
  *takes('Plains', 'plains-grass', 'A light gust through the grass', NOW, 2, lambda k: syn('grass', 'Dry stalks brushing each other for a second; all high and soft, no wind in it.')),
  *takes('Jungle', 'jungle-bird', 'A strange bird', NOW, 3, lambda k: fs(398080, 'A real koel from Vietnam, calling twice from far off.', *[(0, .75), (1.88, .8), (3.6, .8)][k]) | dict(cave=.5) | ([{}, {}, dict(twice=.95)][k]),
    lambda k: fs(61510, 'A kookaburra laughing, far off.', *[(13.38, .95), (14.3, .7), (5.0, 1.6)][k]) | dict(cave=.4)),
  *takes('Jungle', 'jungle-frog', 'A frog', 'now and then at the water', 3, lambda k: fs(251495, 'A real lake frog, one or two croaks.', *[(1.5, .45), (6.21, .45), (9.19, .45)][k]) | ([dict(twice=.42), {}, dict(twice=.5)][k]),
    lambda k: fs(354132, 'A rounder, more comic croak.', .62, .3) | ([dict(twice=.4), {}, dict(twice=.55)][k])),
  *takes('Jungle', 'jungle-cicada', 'Insects', NOW, 2, lambda k: syn('cicada', 'A cicada rasping up and dying away. Not a bee: those do something in the game.'),
    lambda k: fs(268955, 'Real cicadas at night.', *[(3, 1.6), (9, 1.8)][k]) | dict(swell=1)),
  *takes('Desert', 'desert-sand', 'A thin gust with sand', NOW, 2, lambda k: syn('grit', 'Sand hissing over stone for a second, no wind in it.')),
  *takes('Desert', 'desert-hawk', 'A hawk far off', NOW, 2, lambda k: syn('hawk', 'A thin falling whistle, far away.'),
    lambda k: fs(39338, 'A young bald eagle. Nearer to the pterodactyl.', *[(3.13, .72), (4.18, .75)][k]) | dict(cave=.5)),
  *takes('Desert', 'desert-rattle', 'A dry rattle', NOW, 2, lambda k: syn('snake', 'A rattlesnake somewhere: a quick dry buzz that swells and stops.'),
    lambda k: fs(388693, 'A home-made seed shaker.', *[(0, .55), (.58, .6)][k])),
  *takes('Winter', 'winter-gust', 'A cold whistling gust', NOW, 2, lambda k: fs([422865, 422866][k], 'Real wind whistling through a gap: one thin note.', *[(.5, 2.0), (1.0, 2.0)][k]) | dict(swell=1),
    lambda k: fs(400992, 'A lower whistle, made with the mouth.', *[(1.2, 1.7), (3.5, 1.6)][k]) | dict(swell=1)),
  *takes('Winter', 'winter-ice', 'Ice creaking', NOW, 3, lambda k: fs([177214, 263905, 177214][k], 'Real ice cracking, far across a lake.', *[(1.28, .85), (.55, .9), (.95, .6)][k]) | dict(cave=.6, slow=[.75, .8, .6][k]),
    lambda k: fs(262635, 'Two sharp cracks inside melting ice.', *[(.08, .6), (.48, .5), (.08, 1)][k]) | dict(cave=.6, slow=.8)),
  *takes('Winter', 'winter-snow', 'Snow slides off', NOW, 2, lambda k: syn('snow', 'A soft slide and a soft thump.'), lambda k: fs(94322, 'A step in deep snow.', *[(2.17, 1.0), (7.1, .7)][k]) | dict(high=70)),
  *takes('Volcano', 'volcano-bloop', 'A thick bubble of lava bursts', 'now and then at a pool', 3, lambda k: syn('bloop', 'A fat bloop that rises and pops, high enough for a phone.'),
    lambda k: fs(352904, 'Real boiling mud, made quicker so that a phone can play it.', *[(1.62, .2), (4.92, .17), (13.6, .26)][k]) | dict(slow=1.7, high=320)),
  *takes('Volcano', 'volcano-steam', 'A short puff of steam', 'now and then, not in real wind', 2, lambda k: fs(90143, 'A burst of steam from a pot. Short and high; the wind that pushes is long and low.', 0, [.85, .7][k]) | dict(high=900, slow=[1, .78][k]),
    lambda k: fs(45579, 'A hot pan dipped in water.', *[(6.75, .7), (.16, .6)][k]) | dict(high=900)),
  *takes('Volcano', 'volcano-stones', 'Cooling rock cracks and small stones trickle', NOW, 3, lambda k: syn('stones', 'One dry crack, then small stones hopping down.'),
    lambda k: f('sfx2', 'sfx100v2_stones_01.ogg', 'Real pebbles, with the echo of a crater.') | dict(cave=.6, slow=[.9, .72, 1.1][k], high=300)),
]

# ---- small synth, all seeded so a rebuild gives the same sound
def t(d): return np.arange(int(d * SR)) / SR
def noise(n, lo, hi, seed):
    """Band noise that repeats seamlessly (built from whole cycles)."""
    s = np.fft.rfft(np.random.default_rng(seed).standard_normal(n)); q = np.fft.rfftfreq(n, 1 / SR)
    s *= 1 / (1 + (lo / np.maximum(q, 1)) ** 4) / (1 + (q / hi) ** 4); x = np.fft.irfft(s, n); return x / np.abs(x).max()
def note(m): return 440 * 2 ** ((m - 69) / 12)
def marimba(m, d=.5, g=1.0):
    a, h = t(d), note(m)
    return g * (np.sin(2*np.pi*h*a)*np.exp(-a*9) + .35*np.sin(2*np.pi*3.93*h*a)*np.exp(-a*28) + .12*np.sin(2*np.pi*9.2*h*a)*np.exp(-a*60))
def bell(m, d=.5): a, h = t(d), note(m); return (np.sin(2*np.pi*h*a) + .4*np.sin(2*np.pi*2.76*h*a)*np.exp(-a*12)) * np.exp(-a*8)
def drum(h=95, d=.3, g=1.0): a = t(d); return g * np.sin(2*np.pi*(h*a + 6*(1-np.exp(-a*30))/3)) * np.exp(-a*14)
def knock(h, d=.09): a = t(d); return np.sin(2*np.pi*h*a) * np.exp(-a*55) + .3*noise(len(a), 800, 5000, int(h))*np.exp(-a*120)
def mix(d, *parts):
    out = np.zeros(int(d * SR))
    for at, x in parts: i = int(at * SR); x = x[:len(out) - i]; out[i:i + len(x)] += x
    return out
def slow(d, *w): a = t(d); return sum(g * np.sin(2*np.pi*k*a/d + p) for k, g, p in w)  # whole cycles per loop
def rotor():
    d, whup = 1.0, lambda s: noise(int(.2*SR), 150, 1100, s) * np.sin(np.pi*np.minimum(t(.2)/.2, 1)**.6)**2
    return mix(d, *((k*.25 + .02, whup(k % 2 + 1) * (1 if k % 2 else .8)) for k in range(4))) + .04*noise(int(d*SR), 300, 2000, 9)
def crank():
    a = t(.16); creak = np.sign(np.sin(2*np.pi*(260*a + 900*a*a))) * noise(len(a), 500, 2500, 3) * np.sin(np.pi*a/.16)
    return mix(.34, (0, knock(420)), (.05, .35*creak), (.2, .8*knock(330)))
def drown():
    b = lambda h: (lambda a: np.sin(2*np.pi*(h*a + 1.6*h*a*a)) * np.sin(np.pi*a/.1)**.7)(t(.1))
    return mix(1.0, *((at, b(h)*g) for at, h, g in [(0,620,1),(.12,540,.9),(.21,600,.7),(.36,430,.9),(.5,380,.7),(.7,300,.6),(.86,250,.4)]))
def rustle():
    r = np.random.default_rng(5); return mix(.8, *((x*.6, noise(int(.05*SR), 1800, 8000, int(1e4*x)) * np.exp(-t(.05)*70) * r.uniform(.3, 1) * math.sin(math.pi*(.1+.85*x))) for x in r.random(60)))
def skitter():
    """Eight legs, each with its own tick, stepping in a ripple that never quite repeats."""
    d, r = 3.2, np.random.default_rng(12); out = np.zeros(int(d*SR)); a = t(.02)
    for step in range(10):
        for leg in range(8):
            if r.random() < .12: continue  # a leg misses the rock now and then
            h = 2100 + 230*(leg*3 % 8); tick = noise(len(a), 2200, 7000, 100 + leg)*np.exp(-a*700) + .5*np.sin(2*np.pi*h*a)*np.exp(-a*420)
            i = int(((step + leg/8*.8)*.32 + r.uniform(-.012, .012))*SR); np.add.at(out, np.arange(i, i + len(a)) % len(out), tick*r.uniform(.35, 1))
    return out
def cave(x, wet=.35, d=1.1):
    """An echo off far walls: a few clear returns, then a dark tail."""
    n = int(d*SR); tail = noise(n, 250, 3200, 77)*np.exp(-t(d)*6.5); tail *= .09*wet; tail[0] = 1
    for at, g in ((.083, .5), (.147, .32), (.231, .22), (.34, .12)): tail[int(at*SR)] += g*wet
    return np.fft.irfft(np.fft.rfft(x, 2**18)*np.fft.rfft(tail, 2**18))[:len(x) + n]
def drip(k):
    """A drop closes a bubble under the water: a short note that rises as the bubble comes up. Each take its own size, one with a second, smaller bubble."""
    b = lambda h, d: (lambda a: np.sin(2*np.pi*h*(a + 3.2*a*a))*np.exp(-a*32)*np.minimum(1, a/.0015))(t(d)); h = (980, 1240, 820)[k]
    return cave(mix(.25, (0, b(h, .16)), (0, .12*noise(int(.01*SR), 1500, 6000, k + 50)), *(((.095, .4*b(h*1.5, .1)),) if k == 2 else ())), .45)
def puff(k, lo, hi, d, seed, grains):
    """One breath of something dry: hissing that swells and goes, with single grains or stalks in it. All high: the wind that pushes is low."""
    r = np.random.default_rng(seed + k); a = t(d); body = noise(len(a), lo, hi, seed + k)*np.sin(np.pi*(a/d)**(.7 + .5*k))**2*(1 + .6*noise(len(a), 1, 9, seed + 9 + k))
    return mix(d, (0, body), *((x, g*np.sin(np.pi*x/d)*noise(int(.02*SR), lo, hi, int(1e4*x))*np.exp(-t(.02)*260)) for x, g in zip(r.uniform(.05, d - .05, grains), r.uniform(.2, .8, grains))))
def grass(k): return puff(k, 2200, 6000, [1.2, 1.5][k], 90, 26)
def grit(k): return puff(k, 3800, 8000, [1.0, 1.4][k], 94, 60)
def cicada(k):
    d = [1.5, 1.9][k]; a = t(d); saw = np.abs(np.sin(np.pi*(92 + 14*np.sin(np.pi*a/d))*a))**6
    return noise(len(a), 3900, 6200, 97 + k)*saw*np.sin(np.pi*(a/d)**1.5)**1.3*(1 + .35*np.sin(2*np.pi*(6 + k)*a))
def hawk(k):
    d = [1.05, .8][k]; a = t(d); h = [3050, 2850][k]*(1 - .3*(a/d)**1.6 + .06*np.minimum(1, a/.08)); ph = 2*np.pi*np.cumsum(h)/SR; env = np.minimum(1, a/.05)*(1 - a/d)**.8
    return cave((np.sin(ph) + .18*np.sin(2*ph))*env*(1 + .35*noise(len(a), 40, 160, 98 + k)), .9)
def snake(k):
    d = [.75, 1.05][k]; r = np.random.default_rng(99 + k); tick = lambda s: noise(int(.014*SR), 2600, 7500, s)*np.exp(-t(.014)*330); at = np.cumsum(1/(52 - 12*np.linspace(0, 1, 70) + r.uniform(-3, 3, 70))); at = at[at < d - .03]
    return mix(d, *((x, tick(k*100 + i % 7)*min(1, x/.15)*(1 - (x/d)**4)*r.uniform(.6, 1)) for i, x in enumerate(at)))
def snow(k):
    d, hit = [1.3, 1.0][k], [.75, .5][k]; n = int(hit*SR); a = t(hit); slide = noise(n, 500, 3000, 70 + k)*(a/hit)**2*(1 + .5*noise(n, 5, 30, 72 + k))
    b = t(.35); thump = noise(len(b), 70, 500, 74 + k)*np.exp(-b*16) + .25*noise(len(b), 800, 3500, 76 + k)*np.exp(-b*9)
    return mix(d, (0, .5*slide), (hit - .02, 1.1*thump))
def bloop(k):
    """A bubble in thick lava: the skin stretches, the note jumps up as it opens, then a wet pop. Its overtones are what a phone plays."""
    lo, hi, d = [(330, 820, .24), (270, 640, .3), (400, 980, .2)][k]; a = t(d); ph = 2*np.pi*np.cumsum(lo + (hi - lo)*(a/d)**2.2)/SR
    body = np.tanh(2.2*np.sin(ph) + .5*np.sin(2*ph))*np.minimum(1, a/.02)*(1 - (a/d)**6); b = t(.07); pop = noise(len(b), 700, 3200, 110 + k)*np.exp(-b*60)
    return mix(d + .3, (0, body), (d - .02, .9*pop), *(((d + .06, .45*body[::2]),) if k != 1 else ()))
def stones(k):
    """A dry crack, then small stones that hop down, each with its own ring, closer together and softer toward the end."""
    r = np.random.default_rng(120 + k); b = t(.05); crack = noise(len(b), 900, 5500, 121 + k)*np.exp(-b*90)
    def stone(h, g): a = t(.045); return g*((np.sin(2*np.pi*h*a) + .6*np.sin(2*np.pi*h*1.62*a))*np.exp(-a*150) + .5*noise(len(a), 1200, 6000, int(h))*np.exp(-a*300))
    n = [11, 15, 8][k]; at = .16 + np.cumsum(r.uniform(.03, .13, n)*np.linspace(1.3, .6, n))
    return cave(mix(at[-1] + .1, (0, crack), (.028, .6*crack), *((x, stone(r.uniform(1100, 3300), (.75 - .5*i/n)*r.uniform(.6, 1))) for i, x in enumerate(at))), .35)
def wings(d, seed):
    """Small leathery wings, several pairs beating about 14 times a second and scattering."""
    r = np.random.default_rng(seed); flap = lambda s: noise(int(.05*SR), 350, 1700, s)*np.sin(np.pi*t(.05)/.05)**2
    return mix(d, *((at, flap(seed + b)*r.uniform(.5, 1)*(1 - at/d)**.7) for b in range(3) for at in np.arange(r.uniform(0, .07), d - .06, 1/r.uniform(12, 16))))
def bats():
    r = np.random.default_rng(4); out = []
    for i in range(13):
        d, top = r.uniform(.03, .065), r.uniform(5200, 6600); a = t(d); ph = 2*np.pi*np.cumsum(top - (top*.36)*(a/d)**.8 + 220*np.sin(2*np.pi*60*a))/SR
        out.append((.02 + .6*(i/13)**1.25 + r.uniform(0, .03), np.sin(ph)*np.sin(np.pi*a/d)**.8*r.uniform(.45, 1)*(1 - .5*i/13)))
    return mix(.85, *out) + .55*wings(.85, 60)
def wind(): return noise(6*SR, 180, 700, 21) * (1 + slow(6, (1,.5,0), (3,.2,1)))
def rumble():
    r = np.random.default_rng(8); base = noise(5*SR, 45, 220, 8) * (1 + slow(5, (2,.2,0), (7,.15,1)))
    return mix(5, (0, base), *((x, knock(h)*g) for x, h, g in zip(r.uniform(0, 4.8, 34), r.uniform(160, 420, 34), r.uniform(.08, .3, 34))))
def sand(): return noise(7*SR, 1500, 7000, 31)*(.7 + slow(7, (1,.3,0), (4,.15,2))) + .8*noise(7*SR, 200, 600, 32)*(1 + slow(7, (1,.4,.4)))
def blizzard():
    d = 8; vib = slow(d, (1,90,0), (3,45,1), (5,20,2)); ph = np.cumsum(620 + vib - vib.mean()); ph *= round(ph[-1]/SR)*SR/ph[-1]
    air = noise(d*SR, 20, 60, 41); return noise(d*SR, 250, 1500, 42)*(1 + slow(d, (2,.4,0))) + .35*np.sin(2*np.pi*ph/SR)*(1 + .6*air)*(1 + slow(d, (1,.7,2)))
def clear():
    tune = [(0,62),(.16,64),(.32,66),(.48,69),(.8,66),(.96,69),(1.12,74)]
    return mix(2.6, *((a, marimba(m+12, 1.2)) for a, m in tune), *((a, .5*marimba(m, 1.2)) for a, m in tune), (1.12, .6*marimba(78, 1.4)), (1.12, .6*marimba(81, 1.4)),
               *((a, drum(h, .4, .9)) for a, h in [(0,90),(.32,90),(.48,130),(.8,90),(.96,130),(1.12,75),(1.28,110),(1.36,110),(1.44,75)]))
SYNTH = dict(rotor=rotor, crank=crank, drown=drown, rustle=rustle, skitter=skitter, wind=wind, rumble=rumble, sand=sand, drip=drip, bats=bats, grass=grass, grit=grit, cicada=cicada, hawk=hawk, snake=snake, snow=snow, bloop=bloop, stones=stones, blizzard=blizzard, clear=clear,
  perfect=lambda: mix(.9, *((i*.07, marimba(m, .6)) for i, m in enumerate([74, 78, 81, 86]))), boarded=lambda: mix(.5, (0, marimba(69, .4)), (.1, marimba(74, .4))),
  nugget=lambda: mix(.5, (0, .8*bell(86, .1)), (.07, bell(91, .42))), tick=lambda: knock(1100, .06), buy=lambda: mix(.6, (0, knock(300)), (.11, bell(88, .1)), (.18, bell(93, .4))),
  denied=lambda: mix(.4, (0, drum(130, .18)), (.13, drum(98, .27))), move=lambda: marimba(81, .16), confirm=lambda: mix(.45, (0, marimba(81, .3)), (.08, marimba(86, .37))))

# ---- processing
def ff(args, data=None): return subprocess.run(['ffmpeg', '-v', 'error', '-nostdin' if data is None else '-y', *args], input=data, stdout=subprocess.PIPE, check=True).stdout
def pcm(raw): return np.frombuffer(raw, np.float32).astype(np.float64)
def decode(path): return pcm(ff(['-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']))
def resample(x, a, b): return pcm(ff(['-f', 'f32le', '-ar', str(a), '-ac', '1', '-i', '-', '-ar', str(b), '-f', 'f32le', '-'], x.astype(np.float32).tobytes()))
def trim(x):
    on = np.flatnonzero(np.abs(x) > np.abs(x).max() * 10 ** (-42 / 20)); return x[max(0, on[0] - 60):on[-1] + 1]
def fade(x, a=.002, b=.03):
    x = x.copy(); i, j = int(a*SR), min(int(b*SR), len(x)//3); x[:i] *= np.linspace(0, 1, i); x[-j:] *= np.linspace(1, 0, j); return x
def make_loop(x):
    """Crossfades the tail into the head (equal power), so the loop point has no step in level."""
    n = min(int(.35*SR), len(x)//4); k = np.linspace(0, np.pi/2, n); out = x[:-n].copy(); out[:n] = x[:n]*np.sin(k) + x[-n:]*np.cos(k); return out
def level(x, sr, loop):
    """A-weighted loudness, dB: whole file for loops, loudest 0.15 s for one-shots."""
    q = np.fft.rfftfreq(len(x), 1/sr); w = (12194**2 * q**4) / ((q**2+20.6**2) * np.sqrt((q**2+107.7**2)*(q**2+737.9**2)) * (q**2+12194**2)) * 1.2589
    p = np.fft.irfft(np.fft.rfft(x)*w, len(x))**2; n = int(.15*sr)
    m = p.mean() if loop else (lambda c: (c[n:] - c[:-n]).max() / n)(np.cumsum(np.pad(p, n))); return 10*np.log10(m + 1e-12)
def normalise(x, sr, loop):
    for _ in range(4):
        x = x * 10 ** (((-27 if loop else -21) - level(x, sr, loop)) / 20)
        if np.abs(x).max() > .9: x = .9*np.tanh(np.clip(x, -1.8, 1.8)/.9)  # soft limit
    return x
def crunch(x, pitch, loop):
    y = np.interp(np.arange(0, len(x) - 1, pitch), np.arange(len(x)), x) if pitch != 1 else x
    y = resample(y, SR, LO); n = len(y); y = y / np.abs(y).max() * .9
    with tempfile.NamedTemporaryFile(suffix='.wav') as w:
        # a loop goes through the coder twice in a row and the second pass is kept, so its end meets its start
        ff(['-f', 'f32le', '-ar', str(LO), '-ac', '1', '-i', '-', '-c:a', 'adpcm_ima_wav', w.name], (np.tile(y, 2) if loop else y).astype(np.float32).tobytes())
        z = pcm(ff(['-i', w.name, '-f', 'f32le', '-']))
    return z[n:2*n] if loop else z[:n]
def save(x, sr, path): ff(['-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', '-c:a', 'libvorbis', '-q:a', '4', '-map_metadata', '-1', path], x.astype(np.float32).tobytes())

def source(i, o, meta, orig, dl=None):
    """Option `o`, the need's i-th: its samples, its name in picks.txt, and where it is from."""
    if 'synth' in o:
        x = SYNTH[o['synth']](*([o['take']] if 'take' in o else [])); slug, src = f'{i}-synth-{o["synth"]}', dict(name='Synthesised for this game', author='own script (build.py)', url='', lic='ours', orig='')
    else:
        fsd = o['pack'] == 'fs'; rel = f'{"freesound" if fsd else PACKS[o["pack"]][0].removeprefix("gh-").replace("/Audio", "")}/{o["file"]}'; path = f'{orig}/{rel}'
        if dl and not os.path.exists(path): os.makedirs(os.path.dirname(path), exist_ok=True); shutil.copyfile(f'{dl}/{"fsd50k-clips" if fsd else PACKS[o["pack"]][0]}/{o["file"]}', path)
        x = decode(path)
        if 'flock' in o: # cut single squeaks out, make them smaller and quicker, and let them fall over each other
            cut = lambda a, d: (lambda y: fade(np.interp(np.arange(0, len(y) - 1, o['up']), np.arange(len(y)), y), .004, .02))(x[int(a*SR):int((a + d)*SR)])
            hi = lambda y: np.fft.irfft(np.fft.rfft(y)*(np.fft.rfftfreq(len(y), 1/SR) > 1500), len(y)); one = [hi(cut(*c)) for c in o['flock']]
            x = mix(.85, *((.02 + .105*i, y/np.abs(y).max()*(1 - .09*i)) for i, y in enumerate(one))) + .55*wings(.85, 60)
        else: x = x[int(o['start']*SR): int((o['start'] + o['dur'])*SR) if o['dur'] else None]
        if 'high' in o: x = np.fft.irfft(np.fft.rfft(x)*(1/(1 + (o['high']/np.maximum(np.fft.rfftfreq(len(x), 1/SR), .1))**6)), len(x)) # no shaking too low to hear
        if 'slow' in o: x = np.interp(np.arange(0, len(x) - 1, o['slow']), np.arange(len(x)), x) # slower and lower, as a tape
        if 'swell' in o: n = int(len(x)*.45*o['swell']); x = x*np.minimum(1, np.minimum(np.arange(len(x))/n, (len(x) - np.arange(len(x)))/(len(x)*.45)))**1.5
        if 'twice' in o: x = mix(o['twice'] + len(x)/SR, (0, fade(x)), (o['twice'], .8*fade(x)))
        if 'cave' in o: x = cave(fade(x, .001, .03), o['cave'])
        stem = os.path.splitext(os.path.basename(o['file']))[0]; slug = f'{i}-' + ''.join(c if c.isalnum() else '-' for c in (('fs' if fsd else '') + stem).lower())
        if fsd:
            m = meta[stem] | NEW_NAMES.get(stem, {}); src = dict(name=m['title'], author=m['uploader'], url=f'https://freesound.org/s/{stem}/', lic='CC0' if 'zero' in m['license'] else f'CC-BY {m["license"].split("/")[-2]}', orig=rel)
            assert 'zero' in m['license'] or m['license'].endswith(('/by/3.0/', '/by/4.0/')), m
        else: _, a, b, c = PACKS[o['pack']]; src = dict(name=f'{a}: {stem}', author=b, url=c, lic='CC0', orig=rel)
    return x, slug, src

def render(x, o, loop):
    """Both versions: clean at SR, 16-bit at LO."""
    if loop:
        x = x if 'synth' in o else make_loop(trim(x))
        x = sum(np.roll(x, int(len(x)*.37*k)) for k in range(o.get('hands', 1)))
    else: x = fade(trim(x))
    return normalise(x, SR, loop), normalise(crunch(x, o['pitch'], loop), LO, loop)

def main():
    dl = sys.argv[1] if len(sys.argv) > 1 else None
    orig = os.path.join(HERE, 'originals'); cand = os.path.join(HERE, 'candidates'); os.makedirs(orig, exist_ok=True)
    meta_path = os.path.join(orig, 'freesound.json'); meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    if dl:
        allm = {}
        for s in ('dev', 'eval'): allm.update(json.load(open(f'{dl}/fsdmeta/FSD50K.metadata/{s}_clips_info_FSD50K.json')))
        ids = sorted({o['file'][:-4] for r in N for o in r[6] if o.get('pack') == 'fs'}, key=int)
        meta = {i: {k: allm[i][k] for k in ('title', 'uploader', 'license')} for i in ids}; json.dump(meta, open(meta_path, 'w'), indent=1, ensure_ascii=False)
    shutil.rmtree(cand, ignore_errors=True); rows = []
    for group, need, title, when, prio, loop, opts in N:
        out = []; os.makedirs(f'{cand}/{need}')
        for i, o in enumerate(opts, 1):
            x, slug, src = source(i, o, meta, orig, dl)
            assert len(x) > 500, (need, o)
            x, y = render(x, o, loop)
            a, b = f'{need}/{slug}.ogg', f'{need}/{slug}.16bit.ogg'; save(x, SR, f'{cand}/{a}'); save(y, LO, f'{cand}/{b}')
            out.append(dict(src, note=o['note'] + ('' if o['pitch'] == 1 else f' Pitch x{o["pitch"]} in the 16-bit version.'), clean=a, crunch=b, sec=round(len(x)/SR, 2), db=(level(x, SR, loop), level(y, LO, loop)), slug=slug))
        rows.append(dict(group=group, need=need, title=title, when=when, prio=prio, loop=loop, opts=out))
    page(rows, voices()); licences(rows)
    off = [(o['clean'], [round(d, 1) for d in o['db']]) for r in rows for o in r['opts'] if max(abs(d + (27 if r['loop'] else 21)) for d in o['db']) > 1.5]
    print(len(rows), 'needs,', sum(len(r['opts']) for r in rows), 'options; loudness off by more than 1.5 dB:', off)

def ship():
    """Writes the picked sounds in both versions to game/, the STYLE one to public/sounds, and src/app/soundData.ts."""
    orig = os.path.join(HERE, 'originals'); meta = json.load(open(f'{orig}/freesound.json')); root = os.path.join(HERE, '..', '..')
    picks = dict(line.split(': ') for line in open(f'{HERE}/picks.txt').read().split('\n') if line)
    first = set(picks); picks = {n: picks.get(n) or picks[re.sub(r'-\d$', '', n)] for n in (r[1] for r in N)} # one pick for every take
    loops, credits, table = {}, [], []; shutil.rmtree(f'{HERE}/game', ignore_errors=True)
    for _, need, _, _, _, loop, opts in N:
        i = int(picks[need].split('-')[0]); o = opts[i - 1]; x, slug, src = source(i, o, meta, orig); assert slug == picks[need] or need not in first, (slug, picks[need])
        for style, sr, y in zip(('clean', '16bit'), (SR, LO), render(x, o, loop)):
            if loop:
                if style == STYLE: loops[need] = round(len(y) / sr, 5)
                n = int(PAD * sr); y = np.take(y, np.arange(-n, len(y) + n), mode='wrap')
            os.makedirs(f'{HERE}/game/{style}', exist_ok=True)
            ff(['-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '5', '-map_metadata', '-1', f'{HERE}/game/{style}/{need}.mp3'], y.astype(np.float32).tobytes())
        if 'BY' in src['lic']: credits.append(dict(sound=need, title=src['name'], author=src['author'], url=src['url'], licence=src['lic'].replace('-', ' '), licenceUrl=f'https://creativecommons.org/licenses/by/{src["lic"][-3:]}/', changes='trimmed, compressed, loudness changed' + (', made into a loop' if loop else '')))
        table.append((need, src))
    out = f'{root}/public/sounds'; shutil.rmtree(out, ignore_errors=True); shutil.copytree(f'{HERE}/game/{STYLE}', out)
    js = lambda v: json.dumps(v, ensure_ascii=False)
    open(f'{root}/src/app/soundData.ts', 'w').write('\n'.join([
      '/** Written by art/sfx/build.py ship, along with public/sounds: do not edit. */', '',
      'export const SOUNDS = [', *(f"  '{n}'," for n in picks), '] as const;', 'export type Sound = (typeof SOUNDS)[number];', '',
      '/** Seconds of one round of each loop, which starts at LEAD: the files hold more on both sides, as an MP3 decoder may add silence in front. */',
      f'export const LEAD = {LEAD};', f'export const LOOPS = {js(loops)} as const;', '',
      '/** The credits CC BY asks for: the game must show them. */',
      'export const CREDITS: readonly { sound: Sound; title: string; author: string; url: string; licence: string; licenceUrl: string; changes: string }[] = [', *(f'  {js(c)},' for c in credits), '];', '']))
    note = lambda n, s: 'made by build.py' if s['lic'] == 'ours' else CHECKED['fs'].replace('2026-12-23', '2027-01-01' if int(s['url'].split('/')[-2]) in OPENED_2027 else '2026-12-23') if 'freesound' in s['url'] else CHECKED[s['author']]
    text = open(f'{HERE}/LICENSES.md').read().split(MARK)[0]
    open(f'{HERE}/LICENSES.md', 'w').write(text + MARK + '\n'.join(['', '', 'Written by `build.py ship`. Files: `public/sounds/<sound>.mp3`. The CC-BY rows need the credit in `src/app/soundData.ts` shown in the game.', '',
      '| Sound | Original | Author | Licence | Source | How it was checked |', '|---|---|---|---|---|---|',
      *(f'| {n} | {s["name"]} | {s["author"]} | {s["lic"]} | {s["url"] or "-"} | {note(n, s)} |' for n, s in sorted(table, key=lambda r: 'BY' not in r[1]['lic'])), '']))
    print(len(picks), STYLE, {st: sum(os.path.getsize(f'{HERE}/game/{st}/{f}') for f in os.listdir(f'{HERE}/game/{st}')) for st in ('clean', '16bit')}, 'bytes')

OPENED_2027 = {352904, 90143, 45579, 422872, 189540, 189533, 164482, 164485, 398080, 251495, 422865, 422866, 177214, 263905, 271150, 400663, 61510, 354132, 268955, 39338, 388693, 400992, 262635, 94322}
MARK = '## In the game'
CHECKED = {
  'fs': 'its Freesound page opened 2026-12-23: title, author and licence agree',
  'The Motion Monkey': 'source page opened 2026-12-23: CC0, own recordings; the pack\'s README says the same',
  'rubberduck': 'CC0 read on the OpenGameArt page 2026-12-22; not opened again, the site bars automated visits',
  'Kenney': 'CC0 in the pack\'s License.txt (from a GitHub mirror, read 2026-12-23); kenney.nl refuses automated visits, so its page was NOT opened',
  'Ben Burnes (Abstraction)': 'CC0 in the pack\'s _README.txt (from a GitHub mirror, read 2026-12-23); the author\'s shop page could NOT be read',
}

def voices():
    """The characters of src/app/voices.ts, with their names from art/NAMES.md and a picture cut from the game's sprites."""
    root = os.path.join(HERE, '..', '..'); m = json.load(open(f'{root}/public/sprites/manifest.json')); names, who = {}, ''
    for line in open(f'{root}/art/NAMES.md'):
        if line.startswith('### '): who = line[4:].split()[0]; about = line.split('—', 1)[-1].strip()
        elif line.startswith('| ★'): names[who] = (re.search(r'\*\*(.+?)\*\*', line)[1], about)
    out = []
    for i, sex, rate, why in re.findall(r"'([\w-]+)': \{ sex: '([fm])', rate: ([\d.]+) \}, // (.*)", open(f'{root}/src/app/voices.ts').read()):
        f = next(iter(m['sprites'][i]['anims'].values()))['frames'][0]; png = ff(['-i', f'{root}/public/sprites/{m["sheets"][next(iter(m["sprites"][i]["anims"].values()))["sheet"]]}', '-vf', f'crop={f["w"]}:{f["h"]}:{f["x"]}:{f["y"]}', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'])
        name = names.get(i) or names[i.removesuffix('-v2')]; out.append(dict(id=i, sex=sex, rate=float(rate), why=why, name=name[0], about=name[1], png='data:image/png;base64,' + base64.b64encode(png).decode()))
    assert len(out) == 16, len(out); return out

SAYS = [('call-taxi', 'Calls the taxi'), ('call-help', 'Help!'), ('happy', 'Happy'), ('impatient', 'Impatient'), ('angry', 'Angry'), ('heavy', 'Heavy'), ('knocked', 'Knocked off')]
def page(rows, cast):
    e = html.escape; last = ''; first = {r['need']: r['opts'][0]['crunch'] for r in rows}
    body = ['<h2 id="voices">Voices, character by character</h2><p>Provisional. Each character speaks with the option chosen below for their sex (at first the recommended one) at their own speed, which moves the pitch too. '
            'Women stay between 0.92 and 1.15 and men between 0.80 and 1.08: men have throats about 1.17 times as long, so beyond that a woman may start to sound like a man, a man like a woman, or both like a cartoon. Move a slider to change a character; the numbers go into the box at the bottom.</p>']
    for c in cast:
        lo, hi = (.92, 1.15) if c['sex'] == 'f' else (.8, 1.08); pilot = c['id'].startswith('hero')
        body.append(f'<section class="who" data-loop="0" data-sex="{c["sex"]}"><img src="{c["png"]}" alt=""><div><h3>{e(c["name"])} <small>{"woman" if c["sex"] == "f" else "man"}{", pilot: has no voice in the game yet" if pilot else ""}</small></h3><p>{e(c["about"])}. {e(c["why"])}</p>'
                    f'<label>Speed and pitch <input type="range" min="{lo}" max="{hi}" step="0.01" value="{c["rate"]}" data-speed data-who="{c["id"]}"> <output>{c["rate"]:.2f}</output>x</label><p>'
                    + ' '.join(f'<button data-say="{k}-{c["sex"]}" data-src="candidates/{e(first[k + "-" + c["sex"]])}" aria-label="{t}: {e(c["name"])}" aria-pressed="false">{t}</button>' for k, t in SAYS if k != 'heavy' or c['id'] in HEAVY) + '</p></div></section>')
    for r in rows:
        if r['group'] != last: last = r['group']; body.append(f'<h2>{e(last)}</h2>')
        speed = '<label>Speed <input type="range" min="0.5" max="2" step="0.05" value="1" data-speed> <output>1.00</output>x</label>' if r['loop'] or r['need'] == 'pedal' else ''
        body.append(f'<section data-loop="{r["loop"]}"><h3>{e(r["title"])} <small>priority {r["prio"]}{", loop" if r["loop"] else ""}</small></h3><p>{e(r["when"])} <code>{r["need"]}</code> {speed}</p><ul>')
        for i, o in enumerate(r['opts']):
            who = f'<a href="{e(o["url"])}">{e(o["name"])}</a>' if o['url'] else e(o['name'])
            btn = lambda file, text: f'<button data-src="candidates/{e(file)}" aria-label="{text}: {e(r["title"])}, option {i+1}" aria-pressed="false">{text}</button>'
            body.append(f'<li{" class=rec" if i == 0 else ""}><label><input type="radio" name="{r["need"]}" value="{e(o["slug"])}"> {i+1}</label> {btn(o["crunch"], "16-bit")} {btn(o["clean"], "Clean")}'
                        f'<div>{"<b>Recommended.</b> " if i == 0 else ""}{e(o["note"])}<br><small>{who}, by {e(o["author"])}. <span class="{"by" if "BY" in o["lic"] else ""}">{o["lic"]}</span>, {o["sec"]} s</small></div></li>')
        body.append('</ul></section>')
    open(f'{HERE}/index.html', 'w').write(PAGE.replace('@@', '\n'.join(body)))

HEAVY = ('midman-a-v2', 'midman-b-v2', 'pigman-a', 'dinoman-b')  # look.ts CAST

PAGE = '''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><title>Ishi-heri: sound candidates</title>
<style>
:root{color-scheme:dark}
body{font:16px/1.45 system-ui,sans-serif;background:#1d1a24;color:#eee6d8;max-width:62rem;margin:auto;padding:1rem 1rem 7rem}
h2{border-bottom:2px solid #e39a4a;margin-top:2.5rem}h3{margin:1.4rem 0 0}p{margin:.2rem 0}small,p{color:#b9afc0}a{color:#f0b36c}
ul{list-style:none;padding:0;margin:.4rem 0}li{display:grid;grid-template-columns:3rem 5.2rem 5.2rem 1fr;gap:.5rem;align-items:center;padding:.4rem .5rem}
section.who{display:flex;gap:1rem;align-items:end;border-bottom:1px solid #3c3548;padding:.6rem 0}.who img{image-rendering:pixelated;width:auto;height:6rem;min-width:5rem;object-fit:contain}
.rec{background:#2b2634;border-left:4px solid #e39a4a}.by{color:#ff9d8a;font-weight:bold}
button{font:inherit;padding:.45rem;background:#3c3548;color:inherit;border:1px solid #6c6080;border-radius:4px;cursor:pointer}
button[aria-pressed=true]{background:#e39a4a;color:#1d1a24}:focus-visible{outline:3px solid #fff}
footer{position:fixed;inset:auto 0 0;background:#2b2634;padding:.6rem 1rem;display:flex;gap:1rem;align-items:center}
footer textarea{flex:1;height:3rem;background:#1d1a24;color:inherit;font:12px monospace}
@media(max-width:600px){li{grid-template-columns:3rem 1fr 1fr}li div{grid-column:1/-1}}
</style>
<h1>Sound candidates</h1>
<p>Each option has two versions. <b>16-bit</b> is stored at 16 kHz with 4-bit sample compression, close to how mid-90s consoles kept sounds. <b>Clean</b> is the source, trimmed. Loudness is matched, so compare the character. Loops play until you press again; the browser may leave a tiny gap at the loop point that the game would not have.</p>
<p>The recommendations come from descriptions and measurements: nobody has listened to the new ones yet. Pick one option per row; the box at the bottom collects your choices. <span class="by">CC-BY</span> needs a credit in the game, CC0 does not.</p>
@@
<footer><label for="picks">Your picks</label><textarea id="picks" readonly></textarea></footer>
<script>
const audio = new Audio(); let on = null;
const stop = () => { audio.pause(); on?.setAttribute('aria-pressed', 'false'); on = null; };
audio.onended = stop;
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const same = b === on; stop(); if (same) return;
  const s = b.closest('section'), speed = s.querySelector('[data-speed]');
  const chosen = b.dataset.say && document.querySelector(`input[name="${b.dataset.say}"]:checked`)?.closest('li').querySelector('button');
  audio.src = (chosen || b).dataset.src; audio.loop = s.dataset.loop === '1' || (!!speed && !b.dataset.say);
  audio.preservesPitch = false; audio.playbackRate = +(speed?.value ?? 1);
  on = b; b.setAttribute('aria-pressed', 'true');
  audio.play().catch((err) => { if (err.name !== 'AbortError') { stop(); alert('Cannot play ' + b.dataset.src); } });
});
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-speed]')) { e.target.nextElementSibling.value = (+e.target.value).toFixed(2); if (on && e.target.closest('section') === on.closest('section')) audio.playbackRate = +e.target.value; }
});
const picks = () => { document.getElementById('picks').value = [...document.querySelectorAll('input[type=radio]:checked')].map((r) => r.name + ': ' + r.value).concat([...document.querySelectorAll('[data-who]')].filter((r) => +r.value !== +r.defaultValue).map((r) => `voice ${r.dataset.who}: ${r.value}`)).join('\\n'); };
document.addEventListener('change', picks); picks();
</script></html>
'''

def licences(rows):
    opts = [(r, o) for r in rows for o in r['opts']]
    out = ['# Sound candidates: sources and licences', '', 'Written by `build.py`. All listed licences allow commercial use and changes. What the game uses is listed last (`build.py ship`).', '',
      '## Credits you must show if you pick these (CC-BY)', '', 'Put this text in the credits screen or README of the game, only for the sounds you use:', '']
    out += [f'- `{o["clean"][:-4]}`: "{o["name"]}" by {o["author"]}, {o["url"]}, licensed under {o["lic"].replace("-", " ")} (https://creativecommons.org/licenses/by/{o["lic"][-3:]}/). Trimmed, loudness changed, converted.' for r, o in opts if 'BY' in o['lic']]
    out += ['', '## CC0 packs (no credit required)', '', f'CC0 1.0: {CC0}', '', '| Pack | Author | Source | Licence seen |', '|---|---|---|---|']
    used = {o['pack'] for r in N for o in r[6] if 'pack' in o} - {'fs'}
    for k in PACKS:
        if k in used:
            d, a, b, c = PACKS[k]; seen = 'on the source page' if b == 'rubberduck' else 'in the licence or readme file inside the pack; source page not opened'
            out.append(f'| {a} | {b} | {c} | CC0, {seen} |')
    out += ['', f'The pack files were downloaded from a public GitHub collection of CC0 sounds, not from the source pages: {MIRROR}', '',
      '## Single sounds from Freesound', '', 'Downloaded from the FSD50K dataset (https://zenodo.org/records/4060432). Licence, title and author come from the metadata of that dataset, published in 2020. Only the pages of the sounds in the game were opened (last table): open the link before shipping another one.', '', '| Sound | Author | Licence | Source |', '|---|---|---|---|']
    out += list(dict.fromkeys(f'| {o["name"].replace("|", "/")} | {o["author"]} | {o["lic"]} | {o["url"]} |' for r, o in opts if 'freesound.org' in o['url']))
    out += ['', '## Made for this game', '', 'Synthesised by `build.py`, no third-party material: ' + ', '.join(f'`{o["clean"][:-4]}`' for r, o in opts if o['lic'] == 'ours') + '.', '',
      '## Every option', '', '| Option | Original file | Author | Licence |', '|---|---|---|---|']
    out += [f'| {o["clean"][:-4]} | {o["orig"] or "none (synthesised)"} | {o["author"]} | {o["lic"]} |' for r, o in opts]
    open(f'{HERE}/LICENSES.md', 'w').write('\n'.join(out) + '\n')

if __name__ == '__main__': ship() if sys.argv[1:] == ['ship'] else main()
