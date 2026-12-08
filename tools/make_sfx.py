"""Generate our own sound effects (no licensing issues): whoosh, pop, hit. Run: python tools/make_sfx.py"""
import os
import wave

import numpy as np

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "sfx")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


def save(name, x):
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.8
    stereo = np.stack([x, x], axis=1)
    with wave.open(os.path.join(OUT, name), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((stereo * 32767).astype(np.int16).tobytes())


def sweep_lowpass(noise, f0, f1):
    """One-pole low-pass whose cutoff sweeps f0 -> f1 (gives the 'air rushing past' feel)."""
    out = np.zeros_like(noise)
    cut = np.geomspace(f0, f1, len(noise))
    a = np.exp(-2 * np.pi * cut / SR)
    y = 0.0
    for i, s in enumerate(noise):
        y = (1 - a[i]) * s + a[i] * y
        out[i] = y
    return out


# whoosh: filtered noise, cutoff rises then falls, bell-shaped envelope
n = int(0.55 * SR)
t = np.linspace(0, 1, n)
noise = rng.standard_normal(n)
up = sweep_lowpass(noise[: n // 2], 300, 6000)
down = sweep_lowpass(noise[n // 2 :], 6000, 400)
whoosh = np.concatenate([up, down]) - 0.6 * sweep_lowpass(noise, 80, 120)  # thin out the rumble
env = np.sin(np.pi * t) ** 2
save("whoosh.wav", whoosh * env)

# pop: short pitched blip for text/bullet appearances
n = int(0.12 * SR)
t = np.arange(n) / SR
freq = np.geomspace(900, 300, n)
pop = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 40)
save("pop.wav", pop)

# hit: low boom + click for the "big moment"
n = int(0.9 * SR)
t = np.arange(n) / SR
boom = np.sin(2 * np.pi * np.cumsum(np.geomspace(120, 40, n)) / SR) * np.exp(-t * 5)
click = rng.standard_normal(n) * np.exp(-t * 120) * 0.5
save("hit.wav", boom + click)

print("wrote", ", ".join(sorted(os.listdir(OUT))))
