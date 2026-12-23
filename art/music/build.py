"""Makes the game's music from the ten Suno takes beside this file (1a.mp3 to 5b.mp3): `python3 art/music/build.py`.

For each track: find the beat and the bar, look for the two bar lines most alike, and make the music jump from the later
one (`end`) back to the earlier one (`start`) over a short crossfade. What comes before `start` is the intro, played once.
Writes public/music/*.mp3 (no tags: Suno's hold the account name and the prompts) and src/app/musicData.ts, and prints
how good each loop is, measured on the finished files. Needs ffmpeg and numpy.
"""
import json, os, re, subprocess, sys
from multiprocessing import Pool
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..'); OUT = os.path.join(ROOT, 'public', 'music')
SR, LOW, HOP = 44100, 22050, 221   # the files' rate, the rate the analysis works at, and its step (10 ms)
FPS = LOW / HOP
LUFS, KBPS = -20, 96
# beats per minute near which each take's tempo is looked for (measured once over the whole range; all ten are in 4/4, 3b too)
BPM = {'1a': 112.5, '1b': 93, '2a': 127.1, '2b': 77.5, '3a': 88, '3b': 135, '4a': 119.5, '4b': 72.5, '5a': 97, '5b': 62.5}
# The file runs on for PAD s after `end` with what follows `start`, and the crossfade is over PAD s before it: an MP3 decoder may
# put up to 0.1 s of silence in front, which moves both points alike and so does no harm.
PAD = .12

def ff(*args, data=None): return subprocess.run(['ffmpeg', '-v', 'error', *args], input=data, stdout=subprocess.PIPE, check=True).stdout
def decode(path, sr=SR, ch=2): return np.frombuffer(ff('-i', path, '-map', '0:a', '-ac', str(ch), '-ar', str(sr), '-f', 'f32le', '-'), np.float32).reshape(-1, ch).astype(np.float64)
def loudness(x):
    p = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', 'ebur128=peak=true', '-f', 'null', '-'], input=x.astype(np.float32).tobytes(), stderr=subprocess.PIPE).stderr.decode().split('Summary:')[1]
    return float(re.search(r'I:\s+(-?[\d.]+)', p)[1]), float(re.search(r'Peak:\s+(-?[\d.]+)', p)[1])

def picture(x):
    """Per 10 ms: how the sound's colour and pitch differ from the track's usual, as a unit vector; the onsets; the level in dB."""
    def bands(n, lo, hi, nb):
        f = np.fft.rfftfreq(n, 1/LOW); e = np.geomspace(lo, hi, nb + 1); w = np.stack([(f >= a) & (f < max(b, a + LOW/n)) for a, b in zip(e, e[1:])], 1).astype(np.float32); win = np.hanning(n); y = np.pad(x, n//2); k = len(x)//HOP
        return np.concatenate([np.abs(np.fft.rfft(np.lib.stride_tricks.sliding_window_view(y, n)[i*HOP:(i+500)*HOP:HOP][:min(500, k-i)]*win)).astype(np.float32) @ w for i in range(0, k, 500)])
    colour, pitch = np.log1p(bands(1024, 50, 10000, 40)), np.log1p(bands(4096, 55, 3520, 72))
    on = np.maximum(0, np.diff(colour, axis=0, prepend=colour[:1])).sum(1); on = on - np.convolve(on, np.ones(101)/101, 'same')
    def unit(b): b = b - b.mean(1, keepdims=True); b = b - np.median(b, 0); return b / (np.linalg.norm(b, axis=1, keepdims=True) + 1e-9)
    power = np.convolve(np.add.reduceat(x**2, np.arange(0, len(colour)*HOP, HOP))/HOP, np.ones(20)/20, 'same')
    return np.concatenate([unit(colour), unit(pitch)], 1) / np.sqrt(2), on, 10*np.log10(power + 1e-9)

def tempo(on, near):
    ac = np.fft.irfft(np.abs(np.fft.rfft(on, 2*len(on)))**2)[:len(on)] / np.arange(len(on), 0, -1); q = np.arange(near - 1.2, near + 1.2, .005)
    beats = np.arange(4, int(len(on)/FPS*.6*near/60), 4); return q[np.argmax([np.interp(beats*60/b*FPS, np.arange(len(ac)), ac).mean() for b in q])]

def bar_lines(on, x, bpm):
    """The first beat (frames) and which of four beats is the bar's: the one with the strongest low hits."""
    beat = 60/bpm*FPS; at = lambda s, o: np.interp(np.arange(o, len(s) - 1, beat), np.arange(len(s)), s)
    off = max(np.arange(0, beat, 1), key=lambda o: at(np.convolve(on, np.ones(5)/5, 'same'), o).mean())
    spec = np.convolve(x, np.ones(150)/150, 'same'); e = np.log1p(200*np.sqrt(np.add.reduceat(spec**2, np.arange(0, len(on)*HOP, HOP))/HOP)); low = np.maximum(0, np.diff(e, prepend=e[0]))
    hits = at(np.convolve(low, np.ones(9)/9, 'same'), off); return off + beat*max(range(4), key=lambda k: hits[k::4].mean())

def join(x, on, F, db, bpm):
    """The pair of bar lines most alike, two bars either way, at least half the track apart: (likeness, start, end) in frames."""
    bar = 240/bpm*FPS; first = bar_lines(on, x, bpm); n = len(F); best = (-9, 0, 0); w = int(2*bar)
    loud = np.flatnonzero(db > np.median(db) - 8); last = loud[-1]          # before any fade at the end
    for k in range(int(.5*n/bar), int(n/bar)):
        for lag in range(int(k*bar) - 12, int(k*bar) + 13, 2):              # the tempo of a take wanders a little
            same = np.concatenate([[0], np.cumsum((F[lag:]*F[:n-lag]).sum(1))])
            for s in np.arange(first % bar, n - lag, bar):
                s = int(round(s)); a, b = s - w, min(s + w, last - lag)
                if a < 0: a = 0
                if s < bar/2 or b - s < bar: continue
                step = abs(db[s:s + w].mean() - db[s + lag - w:s + lag].mean())
                score = (same[b] - same[a])/(b - a) + .12*lag/n - .08*max(0, step - 1)
                if score > best[0]: best = (score, s, s + lag)
    return best

def shift(a, b, most):
    """By how many samples `b` lies behind `a`, from how their onsets line up."""
    h = 22; env = lambda v: np.maximum(0, np.diff(np.log1p(100*np.sqrt(np.convolve(np.add.reduceat(v**2, np.arange(0, len(v) - h, h)), np.ones(8)/8, 'same')))))
    p, q = env(a), env(b); m = most//h; c = [np.dot(p[m:-m], q[m+d:len(q)-m+d]) for d in range(-m, m+1)]; return (int(np.argmax(c)) - m)*h

def beat_gap(on, s, e, beat, most):
    """How late (frames, up to `most`) the onsets around `e` come next to those around `s`, eight beats either way, and how surely (1: the same rhythm)."""
    i, j = max(0, int(s - 8*beat)), int(min(s + 8*beat, len(on) - (e - s) - most - 1)); same = lambda d: float(np.corrcoef(on[i:j], on[i+e-s+d:j+e-s+d])[0, 1])
    d = max(range(-most, most + 1), key=same); return d, round(same(d), 2)

def seam(y, start, end, bpm):
    """The finished loop across the join, next to every other bar line of the track (`y`: mono at LOW). step: change of level, dB;
    rougher, jump: % of the other bar lines with a bigger change of level, of sound; click: the steepest sample there, 1 being the track's own steepest."""
    s, e = int(start*LOW), int(end*LOW); bar = int(240/bpm*LOW); beat = bar//4; z = np.concatenate([y[s:e], y[s:s + 4*bar]]); c = e - s
    F, on, db = picture(z); f = lambda v: int(v/HOP); mean = lambda p, q: F[f(p):f(q)].mean(0); jump = lambda p: 1 - np.dot(mean(p - beat, p), mean(p, p + beat))/(np.linalg.norm(mean(p - beat, p))*np.linalg.norm(mean(p, p + beat)) + 1e-9)
    rms = lambda p, q: 10*np.log10((z[p:q]**2).mean() + 1e-9); step = lambda p: rms(p, p + bar) - rms(p - bar, p)
    others = range(bar, c - bar, bar); J = np.array([jump(p) for p in others]); D = np.array([abs(step(p)) for p in others])
    click = np.abs(np.diff(z[c-40:c+40])).max() / np.percentile(np.abs(np.diff(z)), 99.9)
    return dict(step=round(step(c), 1), rougher=round(100*float((D > abs(step(c))).mean())), jump=round(100*float((J > jump(c)).mean())), click=round(float(click), 2))

def build(t):
    x = decode(f'{HERE}/{t}.mp3'); loud = np.flatnonzero(np.abs(x).max(1) > .01); x = x[max(0, loud[0] - 400):loud[-1]]
    m = np.frombuffer(ff('-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-ac', '1', '-ar', str(LOW), '-f', 'f32le', '-', data=x.astype(np.float32).tobytes()), np.float32).astype(np.float64)
    F, on, db = picture(m); bpm = tempo(on, BPM[t]); like, s, e = join(m, on, F, db, bpm); beat = 60/bpm; on = np.convolve(on, np.ones(3)/3, 'same')
    e += beat_gap(on, s, e, beat*FPS, int(.15*beat*FPS))[0]; s, e = s*HOP*SR//LOW, e*HOP*SR//LOW; r = int(2*beat*SR)
    a, b = max(0, s - r), min(len(x), e + r); near = min(s - a, b - e, r); mono = x.mean(1); e += shift(mono[s-near:s+near], mono[e-near:e+near], int(.012*SR))
    pad = int(PAD*SR); n = min(int(beat*SR/2), s - pad); k = np.linspace(0, 1, n)[:, None]
    p, q = x[e-pad-n:e-pad], x[s-pad-n:s-pad]; c = max(0, float((p*q).sum()/np.sqrt((p**2).sum()*(q**2).sum() + 1e-9)))
    y = np.concatenate([x[:e-pad-n], (p*(1-k) + q*k)/np.sqrt((1-k)**2 + k**2 + 2*k*(1-k)*c), x[s-pad:s+int(.3*SR)]])  # level even through the crossfade, however alike the two are
    gap, sure = beat_gap(on, s*LOW//SR//HOP, e*LOW//SR//HOP, beat*FPS, int(.6*beat*FPS))
    lufs, peak = loudness(y[s:e]); y *= 10**((LUFS - lufs)/20); assert peak + LUFS - lufs < -1, (t, 'would clip')
    path = f'{OUT}/{t}.mp3'
    ff('-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-abr', '1', '-b:a', f'{KBPS}k', '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', path, data=y.astype(np.float32).tobytes())
    raw = open(path, 'rb').read(); assert not re.search(rb'suno|ID3|TAG.{3}|http|prompt', raw[:4000] + raw[-4000:], re.I), (t, 'has tags')
    out = decode(path); end = decode(path, LOW, 1)[:, 0]
    return t, dict(start=round(s/SR, 4), end=round(e/SR, 4)), dict(bpm=round(float(bpm), 2), bars=round((e-s)/SR/beat/4, 2), like=round(float(like), 2), beat_ms=round(gap/FPS*1000), sure=sure, was=round(len(x)/SR, 1), kb=len(raw)//1000, lufs=loudness(out[s:e])[0], **seam(end, s/SR, e/SR, bpm))

def main():
    os.makedirs(OUT, exist_ok=True); done = Pool(4).map(build, sorted(BPM), chunksize=1)
    if '--dry' not in sys.argv:
        open(f'{ROOT}/src/app/musicData.ts', 'w').write('\n'.join(['/** Written by art/music/build.py, along with public/music: do not edit. */', '',
          '/** Seconds: each track plays from its beginning to `end`, then goes on from `start` for ever. */', 'export const TRACKS = {', *(f"  '{t}': {{ start: {d['start']}, end: {d['end']} }}," for t, d, _ in done), '} as const;', 'export type Track = keyof typeof TRACKS;', '']))
    for t, d, m in done: print(t, d, json.dumps(m))

if __name__ == '__main__': main()
