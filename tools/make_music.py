"""Background music made in code: royalty-free, deterministic, voice-friendly. numpy only.

    python tools/make_music.py --mood lofi --seconds 63.2 --out public/music/x.wav [--seed 3] [--peak-at 18.5]

Moods: lofi, upbeat, corporate, cinematic, ambient.
- Exact length, 1.5 s fade-in, ~2.5 s fade-out that ends on the home (tonic) chord.
- The tempo is nudged slightly so the final chord lands on a downbeat.
- --peak-at: the arrangement builds (riser) and opens up fully at that moment (snapped to the nearest bar).
- Soft synthesized instruments (wavetable pads, FM electric piano, plucks, sine bass, soft drums),
  FFT reverb, a gentle dip around 1-4 kHz so a voice sits on top, about -18 dBFS RMS, peaks <= -1 dBFS.
"""
import argparse
import math
import os
import sys
import time
import wave

import numpy as np

SR = 44100
MAJOR = [0, 2, 4, 5, 7, 9, 11]
MINOR = [0, 2, 3, 5, 7, 8, 10]

# progs: chord roots as scale degrees (0 = home chord), one chord per `chord_bars` bars.
# ext: extra scale steps stacked on the triad (6 = 7th, 8 = 9th).
MOODS = {
    'lofi': dict(bpm=(76, 84), scale=MAJOR, keys=[57, 58, 60, 62, 53], chord_bars=1, ext=[6, 8],
                 progs=[[1, 4, 0, 5], [3, 2, 1, 4], [0, 5, 1, 4]], verb=(1.8, 0.30), lp=6500, swing=0.16),
    'upbeat': dict(bpm=(110, 118), scale=MAJOR, keys=[60, 62, 55, 57], chord_bars=1, ext=[],
                   progs=[[0, 4, 5, 3], [5, 3, 0, 4], [0, 3, 5, 4]], verb=(1.3, 0.20), lp=12000, swing=0.0),
    'corporate': dict(bpm=(94, 102), scale=MAJOR, keys=[60, 62, 57, 55], chord_bars=1, ext=[8],
                      progs=[[0, 5, 3, 4], [5, 3, 0, 4], [0, 4, 5, 3]], verb=(1.6, 0.24), lp=11000, swing=0.0),
    'cinematic': dict(bpm=(64, 72), scale=MINOR, keys=[57, 62, 55, 53], chord_bars=2, ext=[],
                      progs=[[0, 5, 2, 6], [0, 3, 5, 4], [0, 5, 3, 6]], verb=(3.0, 0.42), lp=9500, swing=0.0),
    'ambient': dict(bpm=(60, 70), scale=MAJOR, keys=[60, 62, 57, 55, 53], chord_bars=2, ext=[6, 8],
                    progs=[[0, 3, 5, 3], [0, 5, 3, 4], [3, 0, 5, 4]], verb=(3.2, 0.48), lp=9000, swing=0.0),
}


def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def fast_len(n):
    """Smallest 2^a 3^b 5^c >= n (fast FFT size)."""
    best = 1 << (int(n - 1).bit_length())
    p5 = 1
    while p5 < best:
        p35 = p5
        while p35 < best:
            p = p35
            while p < n:
                p *= 2
            best = min(best, p)
            p35 *= 3
        p5 *= 5
    return best


def fft_filter(x, gain_fn):
    """Zero-phase filter: multiply the spectrum by gain_fn(freqs_hz)."""
    n = len(x)
    N = fast_len(n)
    X = np.fft.rfft(x, N)
    f = np.fft.rfftfreq(N, 1 / SR)
    return np.fft.irfft(X * gain_fn(f), N)[:n]


def hp(f, fc, order=2):
    r = (np.maximum(f, 1e-6) / fc) ** (2 * order)
    return np.sqrt(r / (1 + r))


def lp(f, fc, order=2):
    return 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def bell(f, fc, db, width_oct=1.2):
    oct_ = np.log2(np.maximum(f, 1) / fc)
    return 10 ** (db * np.exp(-0.5 * (oct_ / (width_oct / 2)) ** 2) / 20)


# ---------- instruments (each returns a mono float array) ----------

TN = 4096


def make_table(nharm, roll):
    ph = np.arange(TN) / TN
    t = np.zeros(TN)
    for k in range(1, nharm + 1):
        t += np.sin(2 * np.pi * k * ph) * (1 / k) * math.exp(-(k - 1) * roll)
    return t / np.max(np.abs(t))


TABLES = {'dark': make_table(8, 0.40), 'warm': make_table(12, 0.24), 'bright': make_table(16, 0.15)}


def env_ar(n, attack, release_start, release, sr=SR):
    """Linear attack, hold, then smooth release starting at release_start (seconds)."""
    t = np.arange(n) / sr
    e = np.minimum(1.0, t / max(attack, 1e-3))
    rel = np.clip((t - release_start) / max(release, 1e-3), 0, 1)
    return e * (0.5 + 0.5 * np.cos(np.pi * rel))


def pad(freq, dur, vel, rng, table='warm', attack=0.8, release=1.4, detune=0.006):
    n = int((dur + release) * SR)
    t = np.arange(n) / SR
    tbl = TABLES[table]
    out_l = np.zeros(n)
    out_r = np.zeros(n)
    for i, d in enumerate((-detune, detune)):
        lfo_f = 0.13 + 0.07 * i
        ph = freq * (1 + d) * t + 0.002 * freq * np.sin(2 * np.pi * lfo_f * t + rng.uniform(0, 6.28)) / (2 * np.pi * lfo_f)
        ph += rng.uniform(0, 1)
        s = tbl[((ph * TN).astype(np.int64)) & (TN - 1)]
        if i == 0:
            out_l += s
        else:
            out_r += s
    e = env_ar(n, attack, dur, release) * vel
    # partial stereo spread (keeps it mono-safe)
    return np.stack([(out_l + 0.45 * out_r) * e, (out_r + 0.45 * out_l) * e]) / 1.45


def epiano(freq, dur, vel, rng, release=0.35, tremolo=0.0):
    n = int((dur + release) * SR)
    t = np.arange(n) / SR
    index = 1.1 * vel * np.exp(-t * 3.0)
    mod = index * np.sin(2 * np.pi * freq * t)
    s = np.sin(2 * np.pi * freq * t + mod)
    s += 0.12 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t * 7)
    amp = np.exp(-t / 1.4) * np.minimum(1, t / 0.004)
    if tremolo:
        amp *= 1 - tremolo * (0.5 + 0.5 * np.sin(2 * np.pi * 4.6 * t))
    rel = np.clip((t - dur) / release, 0, 1)
    return s * amp * (0.5 + 0.5 * np.cos(np.pi * rel)) * vel


def pluck(freq, dur, vel, rng):
    n = int(min(dur + 0.6, 1.2) * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * freq * t) + 0.45 * np.sin(4 * np.pi * freq * t) * np.exp(-t * 9) + 0.18 * np.sin(6 * np.pi * freq * t) * np.exp(-t * 14)
    return s * np.exp(-t / 0.28) * np.minimum(1, t / 0.003) * vel


def bass(freq, dur, vel, rng):
    rel = 0.12
    n = int((dur + rel) * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * freq * t) + 0.28 * np.sin(4 * np.pi * freq * t) + 0.07 * np.sin(6 * np.pi * freq * t)
    amp = np.minimum(1, t / 0.012) * (0.75 + 0.25 * np.exp(-t * 4))
    r = np.clip((t - dur) / rel, 0, 1)
    return s * amp * (0.5 + 0.5 * np.cos(np.pi * r)) * vel


def make_drums(rng, dark):
    k_n = int(0.4 * SR)
    t = np.arange(k_n) / SR
    f = 56 + 70 * np.exp(-t * 32)
    kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 8.5)
    kick[: int(0.002 * SR)] *= np.linspace(0, 1, int(0.002 * SR))
    kick += 0.05 * fft_filter(rng.standard_normal(k_n), lambda fr: lp(fr, 3000) * hp(fr, 800)) * np.exp(-t * 120)

    s_n = int(0.3 * SR)
    t = np.arange(s_n) / SR
    noise = fft_filter(rng.standard_normal(s_n), lambda fr: hp(fr, 900) * lp(fr, 3500 if dark else 6000))
    snare = 0.8 * noise / np.max(np.abs(noise)) * np.exp(-t * (26 if dark else 18)) + 0.45 * np.sin(2 * np.pi * 185 * t) * np.exp(-t * 28)

    h_n = int(0.09 * SR)
    t = np.arange(h_n) / SR
    hn = fft_filter(rng.standard_normal(h_n), lambda fr: hp(fr, 6500, 3) * lp(fr, 8500 if dark else 10500, 2))
    hat = hn / np.max(np.abs(hn)) * np.exp(-t * 55)

    tom_n = int(0.9 * SR)
    t = np.arange(tom_n) / SR
    f = 55 + 30 * np.exp(-t * 10)
    tom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 4.5)
    tn = fft_filter(rng.standard_normal(tom_n), lambda fr: lp(fr, 400)) * np.exp(-t * 18)
    tom += 0.3 * tn / np.max(np.abs(tn))
    norm = lambda x: x / np.max(np.abs(x))
    return {'kick': norm(kick), 'snare': norm(snare), 'hat': norm(hat), 'tom': norm(tom)}


# ---------- composition ----------

def chord_semis(scale, degree, ext):
    steps = [degree, degree + 2, degree + 4] + [degree + e for e in ext]
    out = []
    for s in steps:
        o, i = divmod(s, 7)
        out.append(scale[i] + 12 * o)
    return out


def voice(key, semis, center, lo, hi):
    """Each chord tone at the octave nearest `center` (close, smooth voicing)."""
    notes = []
    for s in semis:
        pc = (key + s) % 12
        cands = [pc + 12 * o for o in range(2, 9) if lo <= pc + 12 * o <= hi]
        notes.append(min(cands, key=lambda m: abs(m - center)))
    return sorted(set(notes))


def compose(mood, seconds, seed, peak_at):
    cfg = MOODS[mood]
    rng = np.random.default_rng(seed)
    key = cfg['keys'][seed % len(cfg['keys'])]
    prog = cfg['progs'][(seed // len(cfg['keys'])) % len(cfg['progs'])]
    bpm_nom = cfg['bpm'][0] + (cfg['bpm'][1] - cfg['bpm'][0]) * rng.uniform()
    tail = min(3.2, seconds * 0.4)
    content_end = max(0.5, seconds - tail)
    nb = max(1, round(content_end / (4 * 60 / bpm_nom)))
    bar = content_end / nb
    beat = bar / 4

    pb = None
    if peak_at is not None and 0 < peak_at < content_end and nb >= 2:
        pb = int(min(nb - 1, max(1, round(peak_at / bar))))

    def level(b):
        if pb is not None:
            return 1 if b < pb - 4 else 2 if b < pb else 3
        if b < min(2, nb - 1):
            return 1
        if b < max(2, int(nb * 0.4)):
            return 2
        return 2 if b == nb - 1 and nb > 6 else 3

    ev = []  # (t, dur, kind, freq_or_name, vel, pan)

    def add(t, dur, kind, what, vel, pan=0.0):
        if t < content_end - 1e-6:
            ev.append((t, dur, kind, what, vel, pan))

    sw = cfg['swing'] * beat
    center = 62 + int(rng.integers(-2, 3))
    for b in range(nb):
        L = level(b)
        t0 = b * bar
        ci = (b // cfg['chord_bars']) % len(prog)
        deg = prog[ci]
        semis = chord_semis(cfg['scale'], deg, cfg['ext'])
        notes = voice(key, semis, center, 52, 79)
        root = voice(key, [semis[0]], 41, 33, 47)[0]
        new_chord = b % cfg['chord_bars'] == 0
        chord_len = bar * cfg['chord_bars']
        r = lambda a=0.85, z=1.0: a + (z - a) * rng.uniform()

        if mood == 'lofi':
            if new_chord:
                for n in notes:
                    add(t0, chord_len, 'pad', mtof(n), 0.10, 0)
            for n in notes:
                add(t0 + rng.uniform(0, 0.012), beat * 1.6, 'ep', mtof(n), 0.34 * r(), rng.uniform(-0.3, 0.3))
                if L >= 3:
                    add(t0 + 2.5 * beat + sw, beat * 0.9, 'ep', mtof(n), 0.22 * r(), rng.uniform(-0.3, 0.3))
            if L >= 2:
                add(t0, beat * 2.6, 'bass', mtof(root), 0.42)
                add(t0 + 3 * beat + sw, beat * 0.8, 'bass', mtof(root + 7 if root + 7 <= 47 else root - 5), 0.30)
                for k in (0, 1.5 + cfg['swing'] * 0.5):
                    add(t0 + k * beat, 0, 'drum', 'kick', 0.62 * r())
                for k in (1, 3):
                    add(t0 + k * beat, 0, 'drum', 'snare', 0.30 * r())
                for e in range(8):
                    add(t0 + e * beat / 2 + (sw if e % 2 else 0), 0, 'drum', 'hat', (0.13 if e % 2 else 0.19) * r(0.7), 0.25)
            if L >= 3 and b % 2 == 1:
                add(t0 + 2 * beat, beat * 1.5, 'ep', mtof(notes[-1] + 12), 0.14, 0.35)

        elif mood in ('upbeat', 'corporate'):
            up = mood == 'upbeat'
            if new_chord:
                for n in notes:
                    add(t0, chord_len, 'pad', mtof(n), 0.09 if up else 0.11, 0)
            arp = notes + [notes[0] + 12]
            step = beat / 2 if (up or L >= 3) else beat
            seq = arp + arp[-2:0:-1]
            for i in range(int(round(bar / step))):
                n = seq[i % len(seq)]
                add(t0 + i * step, step * 0.9, 'pluck', mtof(n + 12 if up else n), (0.26 if up else 0.24) * r(), 0.3 * math.sin(i * 1.7))
            if L >= 2:
                if up:
                    for k in range(4):
                        add(t0 + k * beat, beat * 0.85, 'bass', mtof(root), 0.38)
                        add(t0 + k * beat, 0, 'drum', 'kick', 0.55 * r())
                        add(t0 + (k + 0.5) * beat, 0, 'drum', 'hat', 0.17 * r(0.8), 0.25)
                else:
                    add(t0, beat * 1.9, 'bass', mtof(root), 0.38)
                    add(t0 + 2 * beat, beat * 1.9, 'bass', mtof(root), 0.32)
                    for k in (0, 2):
                        add(t0 + k * beat, 0, 'drum', 'kick', 0.45 * r())
                    for e in range(8):
                        add(t0 + e * beat / 2, 0, 'drum', 'hat', (0.10 if e % 2 else 0.14) * r(0.8), 0.25)
            if L >= 3:
                for k in (1, 3):
                    add(t0 + k * beat, 0, 'drum', 'snare', (0.30 if up else 0.22) * r())
                if up:
                    for k in (0.5, 2.5):
                        for n in notes:
                            add(t0 + k * beat, beat * 0.4, 'ep', mtof(n), 0.16, rng.uniform(-0.3, 0.3))
                else:
                    for n in notes:
                        add(t0, beat * 3, 'ep', mtof(n), 0.18, rng.uniform(-0.25, 0.25))

        elif mood == 'cinematic':
            if new_chord:
                for n in notes:
                    add(t0, chord_len, 'strings', mtof(n - 12 if n > 64 else n), 0.13, 0)
                add(t0, chord_len, 'pad', mtof(root + 12), 0.10, 0)
                if L >= 3:
                    for n in notes:
                        add(t0, chord_len, 'strings_hi', mtof(n + 12), 0.07, 0)
            if L >= 2:
                if new_chord:
                    add(t0, chord_len * 0.98, 'bass', mtof(root), 0.34)
                for k in range(4):
                    add(t0 + k * beat, beat * 0.7, 'ep', mtof(root + 12 + (7 if k % 2 else 0)), 0.15 * r(), 0)
            if L >= 3:
                add(t0, 0, 'drum', 'tom', 0.65)
                add(t0 + 2.5 * beat, 0, 'drum', 'tom', 0.45)
                if new_chord:
                    add(t0 + beat, beat * 3, 'ep', mtof(notes[-1] + 12), 0.16, 0.2)

        elif mood == 'ambient':
            if new_chord:
                for n in notes:
                    add(t0, chord_len, 'pad', mtof(n), 0.14, 0)
                add(t0, chord_len, 'pad_low', mtof(root + 12), 0.10, 0)
                if L >= 3:
                    add(t0, chord_len, 'pad_hi', mtof(notes[-1] + 12), 0.06, 0)
                if L >= 2:
                    add(t0 + beat * rng.integers(0, 3), beat * 4, 'ep', mtof(notes[int(rng.integers(len(notes)))] + 12), 0.10, rng.uniform(-0.4, 0.4))

    # riser into the peak + impact
    extras = {}
    if pb is not None:
        extras['riser'] = (max(0.0, (pb - 2) * bar), pb * bar)
        ev.append((pb * bar, 0, 'drum', 'tom' if mood in ('cinematic', 'ambient') else 'kick', 0.8, 0))
        extras['impact'] = pb * bar

    # final home chord
    home = chord_semis(cfg['scale'], 0, cfg['ext'] if mood in ('lofi', 'ambient') else [8])
    fnotes = voice(key, home, center, 52, 79)
    froot = voice(key, [0], 41, 33, 47)[0]
    hold = seconds - content_end
    for n in fnotes:
        ev.append((content_end, hold, 'pad', mtof(n), 0.13, 0))
        ev.append((content_end + 0.01 * (fnotes.index(n)), hold, 'ep', mtof(n), 0.26, rng.uniform(-0.3, 0.3)))
    if mood != 'ambient':
        ev.append((content_end, hold, 'bass', mtof(froot), 0.30, 0))
    return dict(events=ev, bar=bar, beat=beat, nb=nb, pb=pb, key=key, prog=prog, bpm=60 / beat, extras=extras, content_end=content_end)


# ---------- render ----------

SENDS = {'pad': 0.55, 'pad_low': 0.4, 'pad_hi': 0.7, 'strings': 0.6, 'strings_hi': 0.7, 'ep': 0.35, 'pluck': 0.3, 'bass': 0.05, 'drum': 0.12}


def make_ir(length, rng):
    n = int(length * SR)
    t = np.arange(n) / SR
    pre = int(0.022 * SR)
    chans = []
    for _ in range(2):
        a = fft_filter(rng.standard_normal(n), lambda f: lp(f, 3800, 2) * hp(f, 180))
        bnoise = fft_filter(rng.standard_normal(n), lambda f: lp(f, 9000, 2) * hp(f, 300))
        ir = a * np.exp(-t * 6.9 / length) + 0.35 * bnoise * np.exp(-t * 6.9 / (length * 0.25))
        ir = np.concatenate([np.zeros(pre), ir])[:n]
        chans.append(ir / np.sqrt(np.sum(ir ** 2)))
    return chans


def render(mood, seconds, seed, peak_at):
    cfg = MOODS[mood]
    comp = compose(mood, seconds, seed, peak_at)
    rng = np.random.default_rng(seed + 1000)
    n = int(round(seconds * SR))
    pad_len = int(5 * SR)
    dry = np.zeros((2, n + pad_len))
    send = np.zeros(n + pad_len)
    drums = make_drums(rng, dark=mood == 'lofi')

    def place(sig, t, pan, kind):
        i = int(t * SR)
        if i >= n:
            return
        if sig.ndim == 1:
            gl = math.cos((pan + 1) * math.pi / 4) * math.sqrt(2)
            gr = math.sin((pan + 1) * math.pi / 4) * math.sqrt(2)
            sig2 = np.stack([sig * gl, sig * gr])
        else:
            sig2 = sig
        m = min(sig2.shape[1], dry.shape[1] - i)
        dry[:, i:i + m] += sig2[:, :m]
        send[i:i + m] += SENDS.get(kind, 0.2) * sig2[:, :m].mean(axis=0)

    for (t, dur, kind, what, vel, pan) in comp['events']:
        if kind == 'drum':
            sig = drums[what] * vel * (0.75 if what in ('kick', 'tom') else 1.0)
            place(sig, t, pan, 'drum')
        elif kind == 'pad':
            place(pad(what, dur, vel, rng, {'ambient': 'warm', 'upbeat': 'bright', 'corporate': 'bright'}.get(mood, 'warm'), attack=min(0.9, dur * 0.3)), t, 0, 'pad')
        elif kind == 'pad_low':
            place(pad(what, dur, vel, rng, 'dark', attack=1.2, release=2.0), t, 0, 'pad_low')
        elif kind == 'pad_hi':
            place(pad(what, dur, vel, rng, 'warm', attack=2.0, release=2.0, detune=0.009), t, 0, 'pad_hi')
        elif kind == 'strings':
            place(pad(what, dur, vel, rng, 'warm', attack=min(1.6, dur * 0.4), release=1.8, detune=0.008), t, 0, 'strings')
        elif kind == 'strings_hi':
            place(pad(what, dur, vel, rng, 'bright', attack=min(2.0, dur * 0.5), release=2.0, detune=0.01), t, 0, 'strings_hi')
        elif kind == 'ep':
            place(epiano(what, dur, vel, rng, tremolo=0.12 if mood == 'lofi' else 0.0), t, pan, 'ep')
        elif kind == 'pluck':
            place(pluck(what, dur, vel, rng), t, pan, 'pluck')
        elif kind == 'bass':
            place(bass(what, dur, vel * 0.7, rng), t, 0, 'bass')

    # riser (filtered noise swell) and a soft cymbal-like wash at the peak
    if 'riser' in comp['extras']:
        a, b = comp['extras']['riser']
        m = int((b - a) * SR)
        if m > SR // 4:
            tt = np.linspace(0, 1, m)
            nz = fft_filter(rng.standard_normal(m), lambda f: hp(f, 500) * lp(f, 5000))
            nz = nz / np.max(np.abs(nz)) * (tt ** 2.2) * 0.10
            place(np.stack([nz, np.roll(nz, 97)]), a, 0, 'pad_hi')
        w = int(2.2 * SR)
        tt = np.arange(w) / SR
        wash = fft_filter(rng.standard_normal(w), lambda f: hp(f, 2500) * lp(f, 7500)) * np.exp(-tt * 2.2)
        wash = wash / np.max(np.abs(wash)) * 0.08
        place(np.stack([wash, np.roll(wash, 151)]), comp['extras']['impact'], 0, 'pad_hi')

    if mood == 'lofi':  # a little vinyl dust
        k = int(seconds * 5)
        pos = rng.integers(0, n, k)
        dust = np.zeros(n + pad_len)
        dust[pos] = rng.uniform(-1, 1, k) * rng.uniform(0.2, 1, k) ** 3
        dust = fft_filter(dust, lambda f: hp(f, 1500) * lp(f, 6000)) * 0.35
        dry += dust

    # reverb (FFT convolution)
    T, wet_amt = cfg['verb']
    ir = make_ir(T, rng)
    N = fast_len(len(send) + len(ir[0]))
    S = np.fft.rfft(send, N)
    wet = np.stack([np.fft.irfft(S * np.fft.rfft(c, N), N)[: len(send)] for c in ir])
    mix = dry + wet * wet_amt * 2.2
    mix = mix[:, :n]

    # master EQ: clean lows, make room for a voice (1-4 kHz), soften the top
    lpf = cfg['lp']
    # tilt up the top (synths are naturally dark), but keep a gentle dip where a voice lives
    eq = lambda f: hp(f, 50, 2) * bell(f, 140, -3.0, 1.4) * bell(f, 2200, -2.0, 1.6) * bell(f, 6000, 4.0, 1.8) * lp(f, lpf, 2)
    mix = np.stack([fft_filter(c, eq) for c in mix])

    # fades: 1.5 s in, ~2.5 s out (cosine), ending in silence
    fade_in = int(min(1.5, seconds * 0.25) * SR)
    fade_out = int(min(2.5, seconds * 0.35) * SR)
    g = np.ones(n)
    g[:fade_in] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, fade_in))
    g[n - fade_out:] = 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fade_out))
    mix *= g

    # loudness: about -18 dBFS RMS over the body, then a smooth peak limiter at -1 dBFS
    body = mix[:, fade_in: max(fade_in + 1, n - fade_out)]
    rms = np.sqrt(np.mean(body ** 2)) + 1e-9
    mix *= 10 ** (-18 / 20) / rms
    ceil = 10 ** (-1.2 / 20)
    peak = np.max(np.abs(mix), axis=0)
    blk = 256
    nb = (n + blk - 1) // blk
    pk = np.pad(peak, (0, nb * blk - n)).reshape(nb, blk).max(axis=1)
    gain_b = np.minimum(1.0, ceil / np.maximum(pk, 1e-9))
    gain_b = np.minimum(gain_b, np.minimum(np.roll(gain_b, 1), np.roll(gain_b, -1)))  # look-around
    k = 9
    cs = np.cumsum(np.pad(gain_b, (k, k), mode='edge'))
    smooth = (cs[2 * k:] - cs[:-2 * k]) / (2 * k)
    smooth = np.minimum(smooth[:nb], gain_b)
    gain = np.repeat(smooth, blk)[:n]
    mix *= gain
    mix = np.clip(mix, -ceil, ceil)
    return mix, comp


def write_wav(path, mix):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    data = (np.clip(mix.T, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--mood', choices=sorted(MOODS), default='upbeat')
    ap.add_argument('--seconds', type=float, required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--peak-at', type=float, default=None)
    a = ap.parse_args()
    if a.seconds < 2:
        sys.exit('Need at least 2 seconds.')
    t = time.time()
    mix, comp = render(a.mood, a.seconds, a.seed, a.peak_at)
    write_wav(a.out, mix)
    names = 'C C# D D# E F F# G G# A A# B'.split()
    print(f'{a.mood}: {a.seconds:.1f}s, key {names[comp["key"] % 12]}, {comp["bpm"]:.0f} bpm, {comp["nb"]} bars'
          f'{", peak at bar " + str(comp["pb"]) if comp["pb"] is not None else ""} -> {a.out} ({time.time() - t:.1f}s)')


if __name__ == '__main__':
    main()
