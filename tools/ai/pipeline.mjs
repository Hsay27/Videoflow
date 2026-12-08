/** AI Animated pipeline: script → scenes (LLM) → character refs → keyframes → clips → Remotion assembly. */
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {CACHE, ROOT, chat, fileToDataUri, generateCached, sha} from './fal.mjs';
import {DEFAULT_SETTINGS, IMAGE_MODELS, STYLE, VIDEO_MODELS, clipDuration} from './models.mjs';

export const PROJECTS = path.join(ROOT, 'ai-projects');
fs.mkdirSync(PROJECTS, {recursive: true});
const FPS = 30;
const PAD = 0.35; // seconds of air after each narration line
const TRANSITION = 10; // frames, must match src/ai/AiVideo.tsx

const slugify = (s) => (s || 'story').toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'story';
const dir = (slug) => path.join(PROJECTS, slug);
const projFile = (slug) => path.join(dir(slug), 'project.json');

export const listProjects = () =>
  fs
    .readdirSync(PROJECTS)
    .filter((d) => fs.existsSync(projFile(d)))
    .map((d) => {
      const p = load(d);
      return {slug: d, title: p.title, scenes: p.scenes.length, updated: fs.statSync(projFile(d)).mtimeMs, video: p.video ?? null};
    })
    .sort((a, b) => b.updated - a.updated);

export const load = (slug) => JSON.parse(fs.readFileSync(projFile(slugify(slug)), 'utf8'));
export const save = (p) => {
  fs.mkdirSync(dir(p.slug), {recursive: true});
  fs.writeFileSync(projFile(p.slug), JSON.stringify(p, null, 2));
  return p;
};

// ---------------------------------------------------------------- planning (LLM)

const PLAN_SYSTEM = `You are a storyboard artist for viral YouTube Shorts made as 3D Pixar-style animation.
Turn the user's script into scenes. Reply with ONE JSON object and nothing else:
{
  "characters": [{"name": "...", "description": "..."}],
  "scenes": [{
    "narration": "...", "visual": "...", "shot": "...", "emotion": "...", "motion": "...", "characters": ["Name"]
  }]
}
Rules:
- narration: the script's own words, split into scenes in order. Do not rewrite, summarise or add lines. 1–2 sentences, at most 25 words per scene (it is read aloud; clips are short).
- visual: one vivid paragraph for an image generator: the setting with concrete realistic details, what each character is doing, their pose, props, time of day and lighting. Describe characters only by name (their look comes from reference images). Never ask for text, signs, captions or letters.
- shot: camera framing, e.g. "close-up", "medium shot", "wide establishing shot", "low-angle shot", "over-the-shoulder shot", "extreme close-up on hands".
- emotion: the main character's facial expression and body language, e.g. "teary-eyed but smiling".
- motion: what moves during the 3–10 second clip plus one camera move, e.g. "she stirs the pot as steam curls up, slow push-in".
- characters: names (from the character list) visible in this scene; [] if none.
- characters list: if the user supplied characters, return them unchanged. Otherwise invent the recurring ones. A description must be purely visual and specific enough to redraw the same character every time: species/body/material, age, face, hair, outfit with colours, distinctive features.
- Vary shots between scenes for a cinematic rhythm; open with a strong hook image.`;

const parseJson = (text) => {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e < 0) throw new Error('The LLM did not return JSON. Try again.');
  return JSON.parse(text.slice(s, e + 1));
};

export const createProject = async ({name, script, characters = [], settings = {}}) => {
  const st = {...DEFAULT_SETTINGS, ...settings};
  const userChars = characters.filter((c) => c.name?.trim());
  const userMsg =
    (userChars.length
      ? `Characters (use exactly these):\n${userChars.map((c) => `- ${c.name}: ${c.description}`).join('\n')}\n\n`
      : 'No characters supplied: invent them.\n\n') + `Script:\n${script}`;
  const plan = parseJson(await chat(st.llm, [{role: 'system', content: PLAN_SYSTEM}, {role: 'user', content: userMsg}]));

  let slug = slugify(name);
  if (fs.existsSync(dir(slug))) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  const chars = (userChars.length ? userChars : plan.characters || []).map((c, i) => ({
    id: `c${i + 1}`,
    name: c.name.trim(),
    description: (c.description || plan.characters?.find((x) => x.name === c.name)?.description || '').trim(),
    imageSeed: 1,
    image: null,
  }));
  const p = {
    slug,
    title: name || 'Story',
    script,
    createdAt: new Date().toISOString(),
    settings: st,
    spent: 0,
    characters: chars,
    scenes: (plan.scenes || []).map((s, i) => ({
      id: `s${i + 1}`,
      narration: s.narration,
      visual: s.visual,
      shot: s.shot,
      emotion: s.emotion,
      motion: s.motion,
      characters: (s.characters || []).filter((n) => chars.some((c) => c.name === n)),
      imageSeed: 1,
      image: null,
      approved: false,
      audio: null,
      clip: null,
    })),
  };
  if (!p.scenes.length) throw new Error('The LLM returned no scenes.');
  save(p);
  await ensureVoice(p);
  return p;
};

// ---------------------------------------------------------------- voice (free, Edge TTS)

const audioKey = (s, st) => sha(`${s.narration}|${st.voice}|${st.rate}`);

export const ensureVoice = async (p) => {
  const audioDir = path.join(dir(p.slug), 'audio');
  fs.mkdirSync(audioDir, {recursive: true});
  const todo = p.scenes.filter((s) => s.narration?.trim() && s.audio?.key !== audioKey(s, p.settings));
  if (todo.length) {
    const jobs = todo.map((s) => ({text: s.narration, out: path.join(audioDir, `${audioKey(s, p.settings)}.mp3`)}));
    const jobFile = path.join(audioDir, 'jobs.json');
    const resFile = path.join(audioDir, 'result.json');
    fs.writeFileSync(jobFile, JSON.stringify({voice: p.settings.voice, rate: p.settings.rate, pitch: '+0Hz', jobs}));
    const py = process.platform === 'win32' ? 'python' : 'python3';
    const r = spawnSync(py, [path.join(ROOT, 'tools', 'tts.py'), jobFile, resFile], {encoding: 'utf8'});
    if (r.status !== 0) throw new Error(`Voice generation failed: ${r.stderr.slice(-400)}`);
    const results = JSON.parse(fs.readFileSync(resFile, 'utf8'));
    todo.forEach((s, i) => {
      const key = audioKey(s, p.settings);
      s.audio = {key, file: `${key}.mp3`, duration: results[i].duration, words: results[i].words};
    });
  }
  for (const s of p.scenes) if (!s.narration?.trim()) s.audio = null;
  return save(p);
};

const sceneSeconds = (s) => (s.audio ? s.audio.duration + PAD : 3);

// ---------------------------------------------------------------- images

const cachePath = (file) => path.join(CACHE, file);

const characterPrompt = (c) =>
  `Character design reference: one single character, full body, front three-quarter view, relaxed natural pose, ` +
  `standing on a plain soft light-grey studio background, even soft lighting. ${c.name}: ${c.description}. ${STYLE}. ` +
  `No text, no letters, no watermark.`;

const scenePrompt = (s, chars) => {
  const refs = chars
    .map((c, i) => `Reference image ${i + 1} shows ${c.name} (${c.description}).`)
    .join(' ');
  return (
    `${STYLE}. Vertical 9:16 cinematic frame, ${s.shot}. ${s.visual} ` +
    (chars.length ? `Expression and body language: ${s.emotion}. ${refs} ` +
      `Every character must look exactly like their reference image: identical face, body, materials, outfit and colours. ` +
      `Do not copy the plain reference background or the reference pose; place them naturally in this scene. ` : '') +
    `No text, no letters, no captions, no watermark.`
  );
};

const track = (p, res) => {
  if (!res.cached) p.spent = +(p.spent + res.cost).toFixed(4);
};

export const generateCharacter = async (slug, id, {regenerate = false} = {}) => {
  const p = load(slug);
  const c = p.characters.find((x) => x.id === id);
  if (!c) throw new Error('No such character');
  if (regenerate) c.imageSeed = Math.floor(Math.random() * 1e9);
  const m = IMAGE_MODELS[p.settings.imageModel];
  const res = await generateCached({
    endpoint: m.textToImage,
    input: m.input({prompt: characterPrompt(c), refs: [], aspect: '3:4', seed: c.imageSeed}),
    kind: 'image',
    cost: m.price,
  });
  const fresh = load(slug); // re-read: other generations may have saved meanwhile
  const fc = fresh.characters.find((x) => x.id === id);
  fc.imageSeed = c.imageSeed;
  fc.image = {file: res.file};
  track(fresh, res);
  // Scenes with this character now need a new keyframe.
  for (const s of fresh.scenes) if (s.characters.includes(fc.name) && s.image) s.approved = false;
  return save(fresh);
};

export const generateSceneImage = async (slug, id, {regenerate = false} = {}) => {
  const p = load(slug);
  const s = p.scenes.find((x) => x.id === id);
  if (!s) throw new Error('No such scene');
  const chars = s.characters.map((n) => p.characters.find((c) => c.name === n)).filter(Boolean);
  const missing = chars.filter((c) => !c.image);
  if (missing.length) throw new Error(`Generate the character image for ${missing.map((c) => c.name).join(', ')} first.`);
  if (regenerate) s.imageSeed = Math.floor(Math.random() * 1e9);
  const m = IMAGE_MODELS[p.settings.imageModel];
  const refs = chars.map((c) => fileToDataUri(cachePath(c.image.file)));
  const res = await generateCached({
    endpoint: refs.length ? m.edit : m.textToImage,
    input: m.input({prompt: scenePrompt(s, chars), refs, aspect: '9:16', seed: s.imageSeed}),
    kind: 'image',
    cost: m.price,
  });
  const fresh = load(slug);
  const fs_ = fresh.scenes.find((x) => x.id === id);
  fs_.imageSeed = s.imageSeed;
  fs_.image = {file: res.file};
  fs_.approved = false;
  track(fresh, res);
  return save(fresh);
};

// ---------------------------------------------------------------- cost estimate

const videoPrompt = (s) =>
  `${s.motion}. ${s.characters.length ? `${s.characters.join(' and ')}: ${s.emotion}, expressive natural acting. ` : ''}` +
  `Pixar-style 3D animation, smooth fluid motion, consistent characters, cinematic.`;

const clipKey = (p, s) =>
  sha(`${p.settings.videoModel}|${s.image?.file}|${videoPrompt(s)}|${clipDuration(p.settings.videoModel, sceneSeconds(s))}`);

export const estimate = (p) => {
  const img = IMAGE_MODELS[p.settings.imageModel].price;
  const vm = VIDEO_MODELS[p.settings.videoModel];
  const charsLeft = p.characters.filter((c) => !c.image).length;
  const scenesLeft = p.scenes.filter((s) => !s.image).length;
  let clipSeconds = 0;
  let clipsLeft = 0;
  for (const s of p.scenes) {
    if (s.clip?.key === clipKey(p, s)) continue;
    clipSeconds += clipDuration(p.settings.videoModel, sceneSeconds(s));
    clipsLeft++;
  }
  const images = (charsLeft + scenesLeft) * img;
  const video = clipSeconds * vm.pricePerSecond;
  const totalSec = p.scenes.reduce((a, s) => a + sceneSeconds(s), 0);
  return {
    imagesLeft: charsLeft + scenesLeft,
    imagesCost: +images.toFixed(2),
    clipsLeft,
    clipSeconds,
    videoCost: +video.toFixed(2),
    remaining: +(images + video).toFixed(2),
    spent: +p.spent.toFixed(2),
    videoLength: +totalSec.toFixed(1),
  };
};

// ---------------------------------------------------------------- render

const pool = async (items, limit, fn) => {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({length: Math.min(limit, items.length)}, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx], idx);
      }
    }),
  );
  return out;
};

const linkOrCopy = (src, dst) => {
  fs.mkdirSync(path.dirname(dst), {recursive: true});
  try {
    fs.linkSync(src, dst);
  } catch {
    fs.copyFileSync(src, dst);
  }
};

/** Generate missing clips, then assemble with Remotion. `report(line, progress, stage)` streams status. */
export const renderProject = async (slug, report) => {
  let p = load(slug);
  const notReady = p.scenes.filter((s) => !s.image || !s.approved);
  if (notReady.length) throw new Error(`Approve every scene image first (${notReady.length} not approved).`);
  p = await ensureVoice(p);
  const vm = VIDEO_MODELS[p.settings.videoModel];

  // 1. clips
  report(`Animating ${p.scenes.length} scenes with ${p.settings.videoModel}...`, 2, 'Animating scenes');
  let done = 0;
  await pool(p.scenes, 3, async (s) => {
    const key = clipKey(p, s);
    const duration = clipDuration(p.settings.videoModel, sceneSeconds(s));
    if (s.clip?.key === key && fs.existsSync(cachePath(s.clip.file))) {
      report(`${s.id}: clip cached (free)`, 2 + (++done / p.scenes.length) * 68, 'Animating scenes');
      return;
    }
    const res = await generateCached({
      endpoint: vm.endpoint,
      input: vm.input({prompt: videoPrompt(s), image: fileToDataUri(cachePath(s.image.file)), duration, seed: s.imageSeed % 2147483647}),
      kind: 'video',
      cost: +(duration * vm.pricePerSecond).toFixed(4),
      onStatus: (st) => report(`${s.id}: ${st.toLowerCase().replace('_', ' ')}`, 2 + (done / p.scenes.length) * 68, 'Animating scenes'),
    });
    const fresh = load(slug);
    const fsc = fresh.scenes.find((x) => x.id === s.id);
    fsc.clip = {key, file: res.file, duration};
    track(fresh, res);
    save(fresh);
    report(`${s.id}: ${duration}s clip ${res.cached ? 'cached (free)' : `done ($${res.cost.toFixed(2)})`}`, 2 + (++done / p.scenes.length) * 68, 'Animating scenes');
  });
  p = load(slug);

  // 2. assemble a public dir for this render only (hard links, no copies)
  const pub = path.join(dir(slug), 'render-public');
  fs.rmSync(pub, {recursive: true, force: true});
  const scenes = p.scenes.map((s, i) => {
    linkOrCopy(cachePath(s.clip.file), path.join(pub, 'clips', `${i}.mp4`));
    if (s.audio) linkOrCopy(path.join(dir(slug), 'audio', s.audio.file), path.join(pub, 'audio', `${i}.mp3`));
    return {
      video: `clips/${i}.mp4`,
      clipSeconds: s.clip.duration,
      audio: s.audio ? `audio/${i}.mp3` : null,
      words: s.audio?.words ?? [],
      durationInFrames: Math.ceil(sceneSeconds(s) * FPS) + (i < p.scenes.length - 1 ? TRANSITION : 0),
    };
  });
  let music = null;
  if (p.settings.music && fs.existsSync(path.join(ROOT, 'public', 'music', p.settings.music))) {
    linkOrCopy(path.join(ROOT, 'public', 'music', p.settings.music), path.join(pub, 'music', p.settings.music));
    music = `music/${p.settings.music}`;
  }
  const props = {fps: FPS, width: 1080, height: 1920, captions: p.settings.captions, music, musicVolume: p.settings.musicVolume, scenes};
  const propsFile = path.join(dir(slug), 'render-props.json');
  fs.writeFileSync(propsFile, JSON.stringify(props, null, 2));

  // 3. Remotion
  report('Assembling video...', 72, 'Assembling video');
  const outName = `ai-${slug}.mp4`;
  const outFile = path.join(ROOT, 'out', outName);
  const cli = path.join(ROOT, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
  await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [cli, 'render', 'src/index.ts', 'AiVideo', outFile, `--props=${propsFile}`, `--public-dir=${pub}`],
      {cwd: ROOT},
    );
    let lastStep = -1;
    const onData = (buf) => {
      for (const raw of buf.toString().replace(/\x1b\[[0-9;]*m/g, '').split(/\r|\n/)) {
        const line = raw.trim();
        if (!line) continue;
        const m = line.match(/(Rendered|Encoded) (\d+)\/(\d+)/);
        if (m) {
          const step = Math.floor((100 * m[2]) / m[3]);
          if (step === lastStep && m[2] !== m[3]) continue;
          lastStep = step;
          const prog = m[1] === 'Rendered' ? 72 + (24 * m[2]) / m[3] : 96 + (4 * m[2]) / m[3];
          report(line, prog, m[1] === 'Rendered' ? 'Assembling video' : 'Encoding');
        } else report(line);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Remotion exited with code ${code}`))));
  });
  const fin = load(slug);
  fin.video = outName;
  save(fin);
  report(`Done: out/${outName} · spent on this project so far: $${fin.spent.toFixed(2)}`, 100, 'Done');
  return outName;
};

/** Apply edits from the UI (text fields, approvals, settings) and refresh voice if narration changed. */
export const updateProject = async (slug, patch) => {
  const p = load(slug);
  if (patch.settings) p.settings = {...p.settings, ...patch.settings};
  if (patch.title) p.title = patch.title;
  if (patch.characters) {
    for (const c of patch.characters) {
      const cur = p.characters.find((x) => x.id === c.id);
      if (cur) {
        if (c.description !== undefined && c.description !== cur.description) {
          cur.description = c.description;
          cur.image = null; // look changed → needs a new reference
        }
      } else if (c.name?.trim()) {
        p.characters.push({id: `c${Date.now().toString(36)}`, name: c.name.trim(), description: c.description || '', imageSeed: 1, image: null});
      }
    }
  }
  if (patch.scenes) {
    for (const s of patch.scenes) {
      const cur = p.scenes.find((x) => x.id === s.id);
      if (!cur) continue;
      for (const k of ['narration', 'visual', 'shot', 'emotion', 'motion', 'characters', 'approved']) if (s[k] !== undefined) cur[k] = s[k];
    }
  }
  save(p);
  return ensureVoice(p);
};
