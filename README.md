# Script → Video

Write a script in Markdown and get an animated motion-graphics video with an AI voiceover and word-synced captions.

- **Remotion** (React) draws every frame: kinetic titles, bullets, count-up stats, quotes, typed-out code, kinetic word scenes, transitions.
- **Microsoft Edge TTS** reads the narration. It's free, needs no API key, and has 400+ voices, including Hindi and Indian English.
- Edge TTS also returns the timing of every word, so captions and kinetic text line up with the voice without needing Whisper.
- 16:9, 9:16 (Shorts/Reels) or 1:1 from the same script.

## Setup (once)

```bash
npm install
pip install -r requirements.txt
```

## Make a video: web UI

```bash
npm run ui        # → http://localhost:3123
```
Write or paste the script and pick the format, theme, voice and speed. Click **Generate video** (or press Ctrl+Enter), watch the progress bar, then play or download the result. Past videos are listed on the right.

## Make a video: command line

```bash
npm run make -- scripts/example.md                 # → out/example.mp4
npm run make -- scripts/example.md --format portrait --theme sunset
npm run make -- scripts/example.md --no-render     # voice only, then:
npm run studio                                     # live preview / tweak in the browser
```

## Script format

```markdown
---
title: My Video
format: landscape        # landscape | portrait | square
theme: midnight          # midnight | sunset | forest | paper | mono
voice: en-US-AndrewMultilingualNeural   # list voices: npm run voices
rate: +0%                # speaking speed, e.g. +10% / -10%
captions: true
music: lofi.mp3          # optional: a file in public/music/, or auto / auto:<mood> (see below)
musicVolume: 0.12        # music level between lines; it dips to ~35% of this while the voice speaks
musicSeed: 1             # auto music only: another number = another tune
musicPeak: 18            # auto music only (optional): seconds where the music builds to its fullest
---

## title: The Big Headline
> optional subtitle shown on screen
Narration paragraph. Everything that isn't a bullet, a "> " line or code gets spoken.

## bullets: Three Reasons
- First point
- Second point
- Third point
Narration for this scene.

## stat: 10,000+
> developers use it
Numbers count up and keep their prefix and suffix ($, %, +, K).

## quote: The quote text goes in the heading.
> Author Name
Narration.

## code: Optional headline
```
const x = 42;
```
Narration while the code types itself out.

## words: anything
Kinetic typography: shows this narration three words at a time, synced to the voice.

## Plain heading without a type
This becomes a "text" scene, a medium-size headline.
```

Each scene lasts as long as its narration plus 0.7 s. A scene with no narration is held for 3 s.

**Good voices:** `en-US-AndrewMultilingualNeural`, `en-US-AvaMultilingualNeural`, `en-GB-RyanNeural`, `en-IN-PrabhatNeural`, `en-IN-NeerjaNeural`, `hi-IN-MadhurNeural`, `hi-IN-SwaraNeural`.

## Project layout

```
scripts/          your scripts (.md)
tools/make.mjs    parse script → voice → props.json → render
tools/tts.py      Edge TTS with word timings
src/Main.tsx      timeline: background, scenes, transitions, audio
src/scenes/       one component per scene type
src/theme.ts      color themes + fonts
public/music/     drop background music here (auto music is saved here as gen-*.wav)
tools/make_music.py  royalty-free music made in code: moods lofi, upbeat, corporate, cinematic, ambient
                     (`music: auto:lofi` in a script, or python tools/make_music.py --mood lofi --seconds 60 --out x.wav)
out/              finished videos
```

## Built on

- [remotion-dev/remotion](https://github.com/remotion-dev/remotion): video in React. **Licence:** free for individuals and companies with 3 or fewer employees. Bigger companies need a company licence; see remotion.dev/license.
- [rany2/edge-tts](https://github.com/rany2/edge-tts): free Microsoft Edge voices.
- Ideas from [digitalsamba/claude-code-video-toolkit](https://github.com/digitalsamba/claude-code-video-toolkit) and Remotion's official Agent Skills (`npx skills add remotion-dev/skills`).

## AI Animated mode (3D Pixar-style Shorts)

Open **http://localhost:3123/ai.html** (`npm run ui`). Needs `FAL_KEY=...` in `.env` (fal.ai → Dashboard → Keys).

1. **Story:** paste the script and define characters once (name + visual description). Choose the models.
2. **Plan scenes:** Claude (through fal's OpenRouter endpoint) splits the script into scenes with narration, visual, shot, emotion and motion. The voiceover is generated straight away (free Edge TTS), so each scene's length and cost are exact.
3. **Characters:** generate a reference image for each (Nano Banana 2, $0.08).
4. **Scenes:** generate the 9:16 keyframes. Each one is made with the character reference images attached, so characters stay consistent. Edit any text, regenerate, and **approve** every scene.
5. **Generate video:** each keyframe is animated into a clip as long as its narration (Seedance 1.0 Pro Fast by default, or Kling 3 Pro / Kling 2.6 / Hailuo 02). Remotion assembles everything with the voiceover, Shorts-style captions, crossfades and optional music → `out/ai-<story>.mp4`.

Every paid result is cached in `ai-cache/` under a hash of the model + exact inputs. Re-renders and unchanged scenes cost $0.
Models, prices and the shared style prompt live in `tools/ai/models.mjs`; prompts live in `tools/ai/pipeline.mjs`.

## Talking Head mode (your own video, free)

Open **http://localhost:3123/talk.html**. Drop in a video of yourself talking (phone MP4/MOV).
1. Whisper (runs on your laptop) transcribes it word by word. Pick Hindi/Hinglish or English for best accuracy.
2. Each idea becomes a row. Fix any misheard word by clicking it, toggle zoom cuts, and add a **pop-up label** over your face or a **full-screen animation** (title, number, list, quote, kinetic words, code) while you keep talking.
3. Render → captions, punch-in zooms, whoosh/pop sounds → `out/talk-<name>.mp4`.

## Storyboard + quality check
- **Slides:** "Preview storyboard first" draws one still per scene in seconds. Check it before the long render, and click a frame to jump to that scene.
- **Every render** gets an automatic quality check: black frames, long silences, audio present, loudness (normalised to YouTube's −14 LUFS if off).
- Sound effects in `public/sfx/` are generated by `tools/make_sfx.py` (our own, no licence issues).

Requires: ffmpeg (`winget install Gyan.FFmpeg`) and `pip install -r requirements.txt` (adds faster-whisper).

## Clip Studio for Windows (long video → Shorts)

Turns one long video (a file, or a link to **your own** video) into finished vertical Shorts. Everything runs locally
and free: yt-dlp (download), faster-whisper (transcription, Hindi/Hinglish/English), OpenCV (face-following 9:16
crop), libass (word-by-word captions with the spoken word highlighted, Mukta ExtraBold), ffmpeg (punch-in zooms on
sentence changes, loudness −14 LUFS). With `--ai`, Claude (the `claude` CLI) picks the best moments and writes a hook
headline for each; without it a score picks them (hook words, questions, numbers, pace, loudness, clean endings).

```bash
python tools/clips/clipstudio.py run "<video file or URL>" --channel "Tech Adda" --count 4 --lang hi --ai
```

Output: `Desktop/<channel>/clips/<video>/shorts/clip01.mp4 …` plus `README.txt` (what each clip is). Each step can be
re-run alone on the job folder: `transcribe`, `find` (try other moments: `--min 15 --max 40 --count 6`), `render`
(`--no-headline`, `--no-zoom`). Edit `moments.json` by hand to change a clip's start, end or headline, then `render`.

Only clip videos you own or have the rights to: clipping other channels breaks copyright and YouTube's
reused-content rules.
