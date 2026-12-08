---
name: video-script
description: Turn a topic or rough script into a high-retention video script for this project (YouTube Shorts or long-form, Hindi/Hinglish or English), then into our scene format. Use when the user gives a topic, an idea, or a raw script to make into a video.
---

# Writing scripts that keep people watching

Our own checklist, built from retention best practice (inspired by Saurabh Saini's public tutorial; written in our words).

## 1. Research before writing
- Facts only from sources you actually opened. Unmeasured numbers are marked "est." or left out; never invent stats, quotes or studies.
- Look at the top videos on the topic: how their first 30 seconds hook, what commenters still ask for. That gap is our angle.
- Sensitive topics (crime, health, money, law): say "accused" until convicted, explain without advising, no graphic detail, never mock victims.
- Original only: never clone another channel's characters, style, names or script (YouTube demonetises copied or mass-produced content).

## 2. Structure: pick one that fits
| Type | Shape |
|---|---|
| Mystery | odd question → clues → obvious answer (wrong) → real answer → what it means for you |
| Story documentary | cold open at the key moment → rewind → rising stakes → turn → outcome → lesson |
| Myth-buster | common belief → proof it's wrong → real mechanism + everyday analogy → what to do |
| Countdown | ranked list, best last; each item a mini-story |
| Problem → fix | relatable pain → cost of ignoring → insight → steps → result |
| What-if | absurd scenario → escalating consequences → real lesson |

## 3. Retention rules
- **0–5 s:** the stakes and a question. **By 15 s:** just enough context. **By 30 s:** the promise. Confirm the title's promise immediately, then open a bigger question.
- Beats connect with "but" or "therefore", never "and then". Every beat opens or closes a loop.
- Put a strong point second (most viewers leave after the hook) and the biggest payoff at about 75–85%.
- Re-hook every 45–90 s ("But here's where it gets strange…").
- New visual every 5–10 s. A light or funny moment every 60–90 s (relatable comparisons, visual gags, callbacks), never at a victim's expense.
- End fast: payoff, one takeaway, one reason to watch the next video. No long outro and no subscribe list.
- Never open with "Hi guys, welcome back", "In this video I will…" or a dictionary definition.

## 4. Hooks: write 3, use the strongest
Cold open · a precise shocking number · a question about the viewer's life ("Aapne kabhi notice kiya hai ki…") · contrarian · imagine/what-if · what you lose by not knowing · result first, then how · belief → "but" → truth · an odd specific detail that pays off later. Also describe the first frame that stops the scroll.

## 5. Voice
- Spoken, one friend to another; "you" / "aap". Mix short and long sentences. An everyday analogy for every hard idea. No filler.
- **Hinglish:** about 90% Hindi grammar, with the English words people actually say (job, salary, problem, actually, basically, data, plan). Never bookish Hindi ("samasya", "mahatvapurn"). Roman script unless Devanagari is asked for. Say "lakh/crore".
- **Pace for timing:** Hindi/Hinglish ≈ 140–150 words/min, English ≈ 150–160. Words per beat = seconds × rate ÷ 60.
- **Length:** Shorts 30–90 s; long-form animated 6–10 min, with no filler.

## 6. Output: convert to our scene format
Write each beat as one or more scenes in `scripts/<name>.md` (format in README.md):
- On-screen text short (headline ≤ 8 words, bullets ≤ 6 words); full sentences go in the narration.
- Map beats to types: hook → `title` or `words`, numbers → `stat`, lists → `bullets`, quotes → `quote`, punchlines → `words`.
- Keep a `[VISUAL: …]` note in your own planning when the style is code-drawn animation (Lemo-Opuscar), so every 5–10 s has a concrete drawable visual.
- Show the user the structure (beats + timing + angle) for approval before writing the full script; revise only what they ask.

## 7. Production workflow (direct, don't just generate)
Learned from Vaibhav Sisinty's "Video Editing using AI" tutorial; free parts only.
- **Stop and wait at every decision.** The user is the director: show, ask, then build.
- **Measure style, don't guess the vibe.** For a reference video, measure the cut timings (average shot length), fonts, exact colour hex codes and caption style, and write them to `style-notes.md`. Check every frame against it.
- **3 looks first:** render 3 still frames of the first line (same style, different pace or layout) and let the user pick. Changing a still is free; changing a finished video means re-rendering.
- **Storyboard before building:** one frame per idea with its timing, on-screen words, transition and sound cue. The user comments per frame; fix only what's noted; build only after "storyboard approved".
- **Opening rules:** something moves in the first 2 s; no logo intro; one big hit (visual + sound together) between 15 and 25 s.
- **Music:** offer 3 free tracks; line up the drop with the big moment; keep music well under the voice; add whooshes and hits on cuts. Only use music licensed for the use (especially ads).
- **Self-check before showing (QC):** look at a frame at every cut; check loudness; keep text out of the phone crop zones (top ~12%, bottom ~20% in 9:16); hunt for black or empty frames; re-transcribe the finished video and compare it with the script to catch missing words.
- **Deliver:** the full-quality master + a small preview copy + a short report (built / fixed / couldn't verify).
- **Revisions:** the user names the shot and the problem ("shot 4, text comes in too late"); change only that.
- Be upfront about AI use; YouTube asks creators to label realistic AI content.

## 8. Learning a reference style + talking-head ("A-roll") edits
Learned from "The Ultimate Claude AI Editing Tutorial 2026" (Tech Plus); free parts only.
- **Folders:** keep `reference/` (videos whose style the user likes), `a-roll/` (the user's own talking-head recording) and `voiceover/` (audio they bring).
- **Reference analysis:** read the reference videos frame by frame at 30 fps, not from a quick glance. Use ffmpeg to extract frames and detect scene cuts. Write down per video: topic, length, number of hard cuts and average shot length, look (palette, fonts), hook pattern, caption style, how often scenes change, animation timing. Save it in `style-notes.md`, then offer a ~10-second style test before the full edit.
- References are for learning the style only; never reuse their footage, voice or exact graphics (copyright and YouTube's originality rules).
- **A-roll edit:** transcribe the talking head with Whisper (word-level timings; ask the language, e.g. Hinglish), then build around the speaker: word-synced captions, animated explainer cutaways on each idea, overlays (counters, maps, icons), cutting back to the face between ideas.
- **Typical result:** Hindi explainer reels (e.g. "how Google Maps knows about the traffic jam") where every voice line gets its own animation. These go viral because they teach.
- **Don't** switch Claude Code to bypass-permissions mode just to avoid prompts (tutorials suggest it); approve per command or allow-list safe ones.

## 9. Editing playbooks for short-form (creator research, Nov 2026)
Distilled from a study of ~100 creator reels and 16 product-demo tutorials (our summary, our words). Built into Talking Head mode: jump cuts, voice cleanup, caption looks, hook headline, one CTA, script check, retention check.
- **What top reels share:** a hook headline on the first frame (~70%); captions mid-frame, not at the bottom (54 vs 5), so the bottom stays clear for the app's buttons; the key word bigger in one accent colour (yellow most common, then lime and cyan); 1–3 words at a time; ~1 in 3 end with "Comment KEYWORD"; numbered steps; arrows and circles pointing at things; something changes on screen every ~3 s.
- **Hook types:** benefit, warning/negation ("Stop doing this ✕"), challenge, curiosity, or a strange image. Say it and show it within 1–3 s. A proof number makes it believable.
- **Script shapes:** Hook → Problem → Solution → CTA · Hook → Context → Tension → Pivot → Payoff (open loop) · HSERIA (Hook, Superhook, Explain, Rehook, Illustrate, Apply) · Before-After-Bridge · PAS · numbered list.
- **Cut:** greetings ("hi guys, welcome back", "aaj ki video mein"), filler (um, basically, matlab), vague advice ("be consistent"). Keep exactly **one** CTA.
- **Talking-head reel recipe:** 9:16 full-bleed, face in the upper-middle third; tight jump cuts (keep ~0.15–0.25 s between sentences); alternate a slow push-in with a quick ~1.12–1.15× punch-in per sentence; keyword captions mid-frame; pop SFX on text; 20–45 s; one idea.
- **Explainer:** first line says what the viewer gains; numbered points with a short label each; karaoke captions; a beat after each key point; end with a recap or "save this".
- **Podcast clip:** one self-contained 20–60 s moment, start on the most interesting sentence, headline naming the claim, bold uppercase captions, no dead air.
- **Vlog / natural:** keep the natural pace, cut only dead time; over-editing can feel fake.
- **Product/screen demo:** lead with the problem or outcome, never a feature list; the "aha" screen by step 3–4; narration sells the benefit and never describes what's on screen; few, gentle zooms (1.15–1.3×), wide → tight → wide; soft click sounds; end on the product name + one CTA, never a black frame.
- **Audio mix:** instrumental music without vocals, 20–30 dB under the voice and ducked while speaking; master at about −14 LUFS with peaks ≤ −1 dBFS; voice cleanup = 80 Hz low-cut + noise reduction + leveling.
- **Filming notes for the user:** shoot wide/medium/close sequences, change angle at each section, frame slightly off-centre, get more footage than needed.
- **Check before posting:** `node tools/review.mjs scripts/<name>.md` (script check); Talking Head renders also report a retention check (stretches over 3.5 s with no visual change).

## 10. Shot-list planner (before the user films a talking-head video)
When the user will film themselves, turn the idea or script into a filming plan and show it for approval:
1. **5 hook options** (benefit, warning, challenge, curiosity, proof number). Mark the strongest.
2. **Structure** that fits the format (section 2 / section 9), with a target length (reels 20–45 s).
3. **One row per line:** time · what they say · shot type (wide / medium / close / detail / screen) · on-screen text or Talking Head pop-up (checklist, count-up, phone screenshot, big text behind me, full-screen cutaway) · filming note (angle change at each new section, frame slightly off-centre, look at the lens).
4. **One CTA** and which end card to use (Comment KEYWORD / Save / Follow / Part 2).
5. **Script check:** run the section 9 rules (no greeting opener, hook ≤ 3 s, no filler, one CTA, specific not vague).
6. **Pre-filming checklist:** vertical, eye-level, light facing them (window), quiet room, phone mic close, 3 s of silence at the start, a pause between ideas (makes jump cuts clean), extra takes of the hook.
Mark the "best moment" line so they can click "+ Use as opening" on it after uploading.
