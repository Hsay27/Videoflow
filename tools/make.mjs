#!/usr/bin/env node
/**
 * Script -> video.
 *   npm run make -- scripts/example.md            parse, voice, render to out/<name>.mp4
 *   npm run make -- scripts/example.md --no-render  parse + voice only (then preview with `npm run studio`)
 *   npm run make -- scripts/example.md --format portrait   override front-matter options
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeMusic, MUSIC_MOODS} from './media.mjs';
import {reviewScript} from './review.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = ['title', 'text', 'bullets', 'stat', 'quote', 'code', 'words'];
const DEFAULTS = {
  title: 'Untitled',
  format: 'landscape',
  theme: 'midnight',
  voice: 'en-US-AndrewMultilingualNeural',
  rate: '+0%',
  pitch: '+0Hz',
  captions: 'true',
  music: '',
  musicVolume: '0.12',
  musicSeed: '1', // for music: auto — a different number gives a different tune
  musicPeak: '', // for music: auto — seconds where the music builds to its fullest (optional)
  sfx: 'true',
  fps: '30',
};
const PAD_SECONDS = 0.7; // silence after each scene's narration
const TRANSITION_FRAMES = 12; // keep in sync with src/Main.tsx (scenes overlap by this much)
const SILENT_SCENE_SECONDS = 3;

// ---------- args ----------
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: npm run make -- <script.md> [--no-render] [--format portrait] [--theme sunset] [--voice en-IN-NeerjaNeural]');
  process.exit(1);
}
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

// ---------- parse ----------
const raw = fs.readFileSync(path.resolve(file), 'utf8').replace(/\r\n/g, '\n');
const meta = {...DEFAULTS};
let body = raw;
const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
if (fm) {
  for (const line of fm[1].split('\n')) {
    const m = line.match(/^\s*(\w+)\s*:\s*(.*?)\s*$/);
    if (m) meta[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  body = raw.slice(fm[0].length);
}
for (const k of Object.keys(DEFAULTS)) if (flag(k)) meta[k] = flag(k);

const cleanSpeech = (s) => s.replace(/[*_`#]/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/\s+/g, ' ').trim();

// Split on "## " headings, ignoring any that sit inside ``` code fences.
const splitScenes = (text) => {
  const chunks = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^```/.test(line.trim())) fenced = !fenced;
    if (!fenced && line.startsWith('## ')) chunks.push(line.slice(3));
    else if (chunks.length) chunks[chunks.length - 1] += '\n' + line;
  }
  return chunks;
};

const scenes = splitScenes(body)
  .map((chunk) => {
    const [header, ...rest] = chunk.split('\n');
    const hm = header.match(/^(\w+)\s*:\s*(.*)$/);
    const isTyped = hm && TYPES.includes(hm[1].toLowerCase());
    const scene = {
      type: isTyped ? hm[1].toLowerCase() : 'text',
      headline: (isTyped ? hm[2] : header).trim(),
      sub: '',
      bullets: [],
      code: '',
      narration: '',
    };
    const narration = [];
    let inCode = false;
    const code = [];
    for (const line of rest) {
      if (/^```/.test(line.trim())) {
        inCode = !inCode;
        continue;
      }
      if (inCode) code.push(line);
      else if (/^\s*[-*] /.test(line)) scene.bullets.push(line.replace(/^\s*[-*] /, '').trim());
      else if (/^\s*> ?/.test(line)) scene.sub = (scene.sub + ' ' + line.replace(/^\s*> ?/, '')).trim();
      else if (line.trim()) narration.push(line.trim());
    }
    scene.code = code.join('\n');
    if (scene.code && scene.type === 'text') scene.type = 'code';
    if (scene.bullets.length && scene.type === 'text') scene.type = 'bullets';
    scene.narration = cleanSpeech(narration.join(' '));
    return scene;
  });

if (!scenes.length) {
  console.error('No scenes found. Start each scene with a line like "## title: My headline".');
  process.exit(1);
}

// ---------- voice ----------
const slug = path.basename(file).replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '-').toLowerCase();
const buildDir = path.join(ROOT, 'public', 'build', slug);
fs.rmSync(buildDir, {recursive: true, force: true});
fs.mkdirSync(buildDir, {recursive: true});

const jobs = [];
scenes.forEach((s, i) => {
  if (s.narration) jobs.push({index: i, text: s.narration, out: path.join(buildDir, `scene-${i}.mp3`)});
});

console.log(`\n🎬 "${meta.title}" — ${scenes.length} scenes, ${meta.format}, voice ${meta.voice}`);
{
  // Script check (advice only; never blocks the build).
  const r = reviewScript(scenes.filter((s) => s.narration).map((s) => ({start: null, end: null, text: s.narration})));
  console.log(`📝 Script check: ${r.score}/100. ${r.summary}`);
  for (const i of r.issues) console.log(`   - ${i.message}`);
}
let results = [];
if (jobs.length) {
  console.log(`🎙  Generating voiceover for ${jobs.length} scenes...`);
  const jobFile = path.join(buildDir, 'tts-jobs.json');
  const resFile = path.join(buildDir, 'tts-result.json');
  fs.writeFileSync(jobFile, JSON.stringify({voice: meta.voice, rate: meta.rate, pitch: meta.pitch, jobs}));
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const r = spawnSync(py, [path.join(ROOT, 'tools', 'tts.py'), jobFile, resFile], {stdio: 'inherit'});
  if (r.status !== 0) {
    console.error('TTS failed. Did you run `pip install -r requirements.txt`? Is the voice name valid (`npm run voices`)?');
    process.exit(1);
  }
  results = JSON.parse(fs.readFileSync(resFile, 'utf8'));
}

const fps = Number(meta.fps);
const props = {
  title: meta.title,
  format: meta.format,
  theme: meta.theme,
  captions: meta.captions !== 'false',
  music: meta.music || null,
  musicVolume: Number(meta.musicVolume),
  sfx: meta.sfx !== 'false',
  fps,
  scenes: scenes.map((s, i) => {
    const jobIdx = jobs.findIndex((j) => j.index === i);
    const res = jobIdx >= 0 ? results[jobIdx] : null;
    const seconds = res ? res.duration + PAD_SECONDS : SILENT_SCENE_SECONDS;
    return {
      ...s,
      audio: res ? `build/${slug}/scene-${i}.mp3` : null,
      words: res ? res.words : [],
      durationInFrames: Math.ceil(Math.max(seconds, 2) * fps),
    };
  }),
};

// music: auto | auto:<mood>  →  generate a royalty-free track in code, exactly as long as the video.
const autoMusic = props.music && props.music.match(/^auto(?::(\w+))?$/i);
if (autoMusic) {
  const mood = (autoMusic[1] || 'upbeat').toLowerCase();
  if (!MUSIC_MOODS.includes(mood)) {
    console.error(`Unknown music mood "${mood}". Use one of: ${MUSIC_MOODS.join(', ')}`);
    process.exit(1);
  }
  const frames = props.scenes.reduce((a, s) => a + s.durationInFrames, 0) - Math.max(0, props.scenes.length - 1) * TRANSITION_FRAMES;
  const seconds = Math.max(2, frames / fps);
  const seed = Number(meta.musicSeed) || 1;
  const peak = meta.musicPeak ? Number(meta.musicPeak) : null;
  const name = `gen-${mood}-${seed}-${seconds.toFixed(2)}${peak != null ? `-p${peak}` : ''}.wav`;
  console.log(`🎵 Generating ${mood} music (${seconds.toFixed(1)}s)...`);
  await makeMusic({
    mood,
    seconds,
    seed,
    peakAt: peak,
    out: path.join(ROOT, 'public', 'music', name),
    onLine: (l) => console.log(`   ${l}`),
  });
  props.music = name;
}

if (props.music && !fs.existsSync(path.join(ROOT, 'public', 'music', props.music))) {
  console.warn(`⚠️  music file public/music/${props.music} not found — rendering without music.`);
  props.music = null;
}

const propsFile = path.join(buildDir, 'props.json');
fs.writeFileSync(propsFile, JSON.stringify(props, null, 2));
// Studio previews whatever was built last.
fs.writeFileSync(path.join(ROOT, 'src', 'latest-props.json'), JSON.stringify(props, null, 2));

const totalSec = props.scenes.reduce((a, s) => a + s.durationInFrames, 0) / fps;
console.log(`✅ Built props (${totalSec.toFixed(1)}s) → ${path.relative(ROOT, propsFile)}`);

// ---------- render ----------
if (args.includes('--no-render')) {
  console.log('👀 Preview with: npm run studio');
  process.exit(0);
}
const outFile = path.join(ROOT, 'out', `${slug}.mp4`);
console.log('🎞  Rendering (first run downloads a headless Chrome)...');
const cli = path.join(ROOT, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
const r = spawnSync(process.execPath, [cli, 'render', 'src/index.ts', 'Main', outFile, `--props=${propsFile}`], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (r.status !== 0) process.exit(r.status ?? 1);
console.log(`\n🎉 Done: ${outFile}`);
