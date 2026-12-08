/** Talking-head ("A-roll") mode: your video → Whisper word timings → captions, punch-in zooms, cutaway animations. */
import fs from 'node:fs';
import path from 'node:path';
import {FFMPEG, ROOT, probe, qualityCheck, renderRemotion, run, transcribe} from './media.mjs';
import {reviewScript, staleStretches} from './review.mjs';

export const TALKS = path.join(ROOT, 'talk-projects');
fs.mkdirSync(TALKS, {recursive: true});
const FPS = 30;
export const OVERLAY_TYPES = ['popup', 'checklist', 'counter', 'phone', 'behind', 'title', 'stat', 'bullets', 'quote', 'words', 'code'];
const PY = process.platform === 'win32' ? 'python' : 'python3';

export const DEFAULT_SETTINGS = {
  theme: 'midnight',
  captions: true,
  captionStyle: 'keyword', // keyword | karaoke | oneword | bold
  captionPos: 'middle', // middle | bottom
  sfx: true,
  jumpCuts: 'natural', // off | natural | tight
  cleanAudio: true,
  hook: '', // headline over the first ~3 s
  hookSeg: null, // id of the segment copied to the very start ("hook slot")
  cta: '', // one call to action over the last ~3 s
  ctaType: 'comment', // comment | save | follow | series | custom
  background: 'none', // none | blur | theme (needs the person cutout)
  music: 'off', // off | lofi | upbeat | corporate | cinematic | ambient (made in code)
  musicVolume: 0.1,
  format: 'portrait',
  language: 'auto',
  model: 'small',
};

/** Jump-cut strength: cut pauses longer than maxPause, leaving `keep` seconds of each so speech keeps a natural beat. */
const JUMP = {natural: {maxPause: 0.5, keep: 0.28}, tight: {maxPause: 0.35, keep: 0.18}};

/** Kept pieces of the source (seconds) after removing pauses between words and idle time at both ends. */
export const keptClips = (words, duration, mode) => {
  const j = JUMP[mode];
  if (!j || !words.length) return [{s: 0, e: duration}];
  const clips = [];
  let s = Math.max(0, words[0].start - 0.15);
  for (let i = 0; i < words.length - 1; i++) {
    const gap = words[i + 1].start - words[i].end;
    if (gap > j.maxPause) {
      const half = j.keep / 2;
      clips.push({s, e: words[i].end + half});
      s = words[i + 1].start - half;
    }
  }
  clips.push({s, e: Math.min(duration, words[words.length - 1].end + 0.6)});
  return clips.filter((c) => c.e - c.s > 0.08);
};

const slugify = (s) => (s || 'talk').toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'talk';
const dir = (slug) => path.join(TALKS, slug);
const planFile = (slug) => path.join(dir(slug), 'plan.json');

export const listTalks = () =>
  fs
    .readdirSync(TALKS)
    .filter((d) => fs.existsSync(planFile(d)))
    .map((d) => {
      const p = loadTalk(d);
      return {slug: d, title: p.title, status: p.status, video: p.video ?? null, updated: fs.statSync(planFile(d)).mtimeMs};
    })
    .sort((a, b) => b.updated - a.updated);

export const loadTalk = (slug) => JSON.parse(fs.readFileSync(planFile(slugify(slug)), 'utf8'));
export const saveTalk = (p) => {
  fs.writeFileSync(planFile(p.slug), JSON.stringify(p, null, 2));
  return p;
};

/** Create a project from an uploaded file (already written to disk at tmpFile). */
export const createTalk = (name, tmpFile, originalName) => {
  let slug = slugify(name || path.parse(originalName || 'talk').name);
  if (fs.existsSync(dir(slug))) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  fs.mkdirSync(dir(slug), {recursive: true});
  const ext = (path.extname(originalName || '.mp4') || '.mp4').toLowerCase();
  const raw = path.join(dir(slug), `upload${ext}`);
  fs.renameSync(tmpFile, raw);
  const info = probe(raw);
  if (!info.hasVideo) throw new Error('That file has no video track.');
  return saveTalk({
    slug,
    title: name || path.parse(originalName || 'talk').name,
    status: 'uploaded',
    upload: path.basename(raw),
    source: null,
    info,
    settings: {...DEFAULT_SETTINGS, format: info.height >= info.width ? 'portrait' : 'landscape'},
    words: [],
    segments: [],
  });
};

/** Re-encode to H.264 MP4 when needed (HEVC/MOV from phones), so rendering is reliable. */
const prepareSource = async (p, report) => {
  const raw = path.join(dir(p.slug), p.upload);
  const out = path.join(dir(p.slug), 'source.mp4');
  if (fs.existsSync(out)) return out;
  if (p.info.vcodec === 'h264' && raw.endsWith('.mp4') && !p.info.rotated) {
    fs.copyFileSync(raw, out);
    return out;
  }
  if (!FFMPEG) throw new Error('ffmpeg is needed to convert this video. Install it: winget install Gyan.FFmpeg');
  report?.(`Converting ${p.info.vcodec} video to H.264...`, 2, 'Preparing video');
  await run(FFMPEG, ['-y', '-hide_banner', '-i', raw, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
  return out;
};

/** Split the word list into short "ideas": break on sentence ends, pauses over 0.45s, or about 7s. */
const splitIdeas = (words) => {
  const segs = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    segs.push({start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text).join(' ')});
    cur = [];
  };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const len = w.end - cur[0].start;
    const sentenceEnd = /[.!?।]$/.test(w.text);
    const pause = next ? next.start - w.end : 0;
    if (!next || (sentenceEnd && len > 1.5) || pause > 0.45 || len > 7) flush();
  });
  return segs.map((s, i) => ({id: `g${i + 1}`, ...s, zoom: i % 2 ? 1.12 : 1, overlay: null}));
};

export const transcribeTalk = async (slug, report) => {
  let p = loadTalk(slug);
  const src = await prepareSource(p, report);
  p = loadTalk(slug);
  p.source = 'source.mp4';
  p.info = probe(src);
  saveTalk(p);
  report(`Transcribing with Whisper (${p.settings.model}, language: ${p.settings.language})...`, 5, 'Transcribing');
  const t = await transcribe(src, path.join(dir(slug), 'transcript.json'), {
    language: p.settings.language,
    model: p.settings.model,
    onProgress: (pct) => report(null, 5 + pct * 0.9, 'Transcribing'),
    onLine: (l) => report(l),
  });
  p = loadTalk(slug);
  p.language = t.language;
  p.words = t.segments.flatMap((s) => s.words);
  p.segments = splitIdeas(p.words);
  p.review = reviewScript(p.segments);
  p.status = 'transcribed';
  saveTalk(p);
  report(`Found ${p.words.length} words in ${p.segments.length} segments.`, 100, 'Done');
  return slug;
};

export const updateTalk = (slug, patch) => {
  const p = loadTalk(slug);
  if (patch.title) p.title = patch.title;
  if (patch.settings) p.settings = {...DEFAULT_SETTINGS, ...p.settings, ...patch.settings};
  if (patch.segments) {
    for (const s of patch.segments) {
      const cur = p.segments.find((x) => x.id === s.id);
      if (!cur) continue;
      if (s.zoom !== undefined) cur.zoom = Number(s.zoom) || 1;
      if (s.overlay !== undefined) {
        cur.overlay = s.overlay && OVERLAY_TYPES.includes(s.overlay.type)
          ? {
              type: s.overlay.type,
              headline: s.overlay.headline || '',
              sub: s.overlay.sub || '',
              bullets: (s.overlay.bullets || []).filter(Boolean),
              code: s.overlay.code || '',
              image: /^images\/[\w.-]+$/.test(s.overlay.image || '') ? s.overlay.image : (cur.overlay?.image ?? ''),
            }
          : null;
      }
    }
  }
  if (patch.words) {
    p.words = patch.words; // caption text fixes (same timings)
    p.review = reviewScript(p.segments.map((g) => ({...g, text: p.words.filter((w) => w.start >= g.start && w.start < g.end).map((w) => w.text).join(' ')})));
  }
  return saveTalk(p);
};

const OUT_SIZE = {portrait: [1080, 1920], landscape: [1920, 1080], square: [1080, 1080]};

/** Voice cleanup with ffmpeg: low-cut (rumble), FFT noise reduction, gentle leveling. Video stream is copied. */
const cleanAudio = async (p, src, report) => {
  const out = path.join(dir(p.slug), 'source-clean.mp4');
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) return out;
  if (!FFMPEG || !p.info.hasAudio) return src;
  report?.('Cleaning up the voice (low-cut, noise reduction, leveling)...', 1, 'Cleaning audio');
  await run(FFMPEG, ['-y', '-hide_banner', '-i', src, '-c:v', 'copy', '-af', 'highpass=f=80,afftdn=nf=-25:tn=1,dynaudnorm=f=250:g=15:p=0.9:m=8', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
  return out;
};

/** Person cutout (MediaPipe, CPU): a transparent WebM of just the speaker, for background blur / text behind them. */
const personLayer = async (p, report) => {
  const src = path.join(dir(p.slug), p.source);
  const out = path.join(dir(p.slug), 'person.webm');
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) return 'person.webm';
  if (!FFMPEG) throw new Error('ffmpeg is needed for the person cutout.');
  const matte = path.join(dir(p.slug), 'matte.mp4');
  report?.('Cutting you out of the background (MediaPipe, on the CPU)...', 1, 'Person cutout');
  await run(PY, [path.join(ROOT, 'tools', 'segment.py'), src, matte, FFMPEG], {
    onLine: (l) => {
      const m = l.match(/^PROGRESS (d+)/);
      if (m) report?.(null, Number(m[1]), 'Person cutout');
    },
  });
  await run(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-i', src, '-i', matte, '-filter_complex', '[1:v]format=gray[m];[0:v][m]alphamerge,format=yuva420p', '-an', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '26', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', out]);
  fs.rmSync(matte, {force: true});
  return 'person.webm';
};

/** Save an image for a phone-mockup overlay; returns its path inside the project. */
export const saveTalkImage = (slug, tmpFile, originalName) => {
  const ext = (path.extname(originalName || '.png') || '.png').toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) throw new Error('Use a PNG, JPG, WebP or GIF image.');
  fs.mkdirSync(path.join(dir(slugify(slug)), 'images'), {recursive: true});
  const name = 'img-' + Date.now().toString(36) + ext;
  fs.renameSync(tmpFile, path.join(dir(slugify(slug)), 'images', name));
  return {image: 'images/' + name};
};

export const renderTalk = async (slug, report) => {
  const p = loadTalk(slug);
  if (!p.segments.length) throw new Error('Transcribe the video first.');
  const st = {...DEFAULT_SETTINGS, ...p.settings};
  const [width, height] = OUT_SIZE[st.format] ?? OUT_SIZE.portrait;
  // public dir for this render: the source + our sound effects
  const pub = dir(slug);
  fs.mkdirSync(path.join(pub, 'sfx'), {recursive: true});
  for (const f of fs.readdirSync(path.join(ROOT, 'public', 'sfx'))) {
    const dst = path.join(pub, 'sfx', f);
    if (!fs.existsSync(dst)) fs.copyFileSync(path.join(ROOT, 'public', 'sfx', f), dst);
  }
  const src = st.cleanAudio ? await cleanAudio(p, path.join(pub, p.source), report) : path.join(pub, p.source);

  // Hook slot: the chosen segment is copied to the very start, then the video plays from the top.
  const hookSeg = st.hookSeg ? p.segments.find((s) => s.id === st.hookSeg) : null;
  const hookClip = hookSeg ? {from: Math.max(0, Math.round((hookSeg.start - 0.08) * FPS)), len: Math.max(15, Math.round((hookSeg.end - hookSeg.start + 0.25) * FPS)), at: 0} : null;
  const hookLen = hookClip?.len ?? 0;

  // Jump cuts: kept source pieces, laid end to end on the output timeline (all in frames, so nothing drifts).
  const clips = [];
  let acc = hookLen;
  for (const c of keptClips(p.words, p.info.duration, st.jumpCuts)) {
    const from = Math.round(c.s * FPS);
    const len = Math.max(1, Math.round(c.e * FPS) - from);
    clips.push({from, len, at: acc});
    acc += len;
  }
  const total = acc;
  const hookWords = hookSeg
    ? p.words.filter((w) => w.start >= hookSeg.start - 0.01 && w.start < hookSeg.end).map((w) => ({...w, start: (w.start * FPS - hookClip.from) / FPS, end: (w.end * FPS - hookClip.from) / FPS}))
    : [];
  /** Source seconds → output frame (times inside a cut snap to the next kept piece). */
  const toOut = (t) => {
    const f = t * FPS;
    for (const c of clips) {
      if (f < c.from) return c.at;
      if (f < c.from + c.len) return c.at + Math.round(f - c.from);
    }
    return total;
  };
  const words = [...hookWords, ...p.words.map((w) => ({...w, start: toOut(w.start) / FPS, end: Math.max(toOut(w.end), toOut(w.start) + 1) / FPS}))];
  const segments = [
    ...(hookClip ? [{startFrame: 0, endFrame: hookLen, zoom: 1.1, overlay: null}] : []),
    ...p.segments.map((s) => ({startFrame: toOut(s.start), endFrame: Math.max(toOut(s.end), toOut(s.start) + 15), zoom: s.zoom, overlay: s.overlay})),
  ];
  for (const s of segments) if (s.overlay?.type === 'phone' && s.overlay.image && !fs.existsSync(path.join(pub, s.overlay.image))) s.overlay = {...s.overlay, image: ''};
  const person = st.background !== 'none' || segments.some((s) => s.overlay?.type === 'behind') ? await personLayer(p, report) : null;

  let music = null;
  if (st.music && st.music !== 'off') {
    const media = await import('./media.mjs');
    if (typeof media.makeMusic !== 'function') report('Music generator not available yet; rendering without music.');
    else {
      const seconds = total / FPS;
      const file = 'music-' + st.music + '-' + Math.round(seconds * 10) + '.wav';
      if (!fs.existsSync(path.join(pub, file))) {
        report('Composing ' + st.music + ' background music (' + seconds.toFixed(1) + ' s)...', 1, 'Music');
        await media.makeMusic({mood: st.music, seconds, out: path.join(pub, file), seed: 7});
      }
      music = file;
    }
  }
  const removed = (p.info.duration * FPS - (total - hookLen)) / FPS;
  if (st.jumpCuts !== 'off') report(`Jump cuts: ${clips.length - 1} pause(s) removed, ${removed.toFixed(1)} s shorter.`);

  const props = {
    src: path.basename(src),
    fps: FPS,
    width,
    height,
    durationInFrames: Math.max(1, total),
    person,
    background: st.background,
    hookEnd: hookLen,
    ctaType: st.ctaType,
    music,
    musicVolume: Number(st.musicVolume) || 0.1,
    theme: st.theme,
    captions: st.captions,
    captionStyle: st.captionStyle,
    captionPos: st.captionPos,
    sfx: st.sfx,
    hook: st.hook.trim(),
    cta: st.cta.trim(),
    clips: hookClip ? [hookClip, ...clips] : clips,
    words,
    segments,
  };
  const propsFile = path.join(dir(slug), 'render-props.json');
  fs.writeFileSync(propsFile, JSON.stringify(props, null, 2));

  // Retention: anything that visibly changes the picture.
  const marks = [
    ...clips.map((c) => c.at / FPS),
    ...(hookLen ? [hookLen / FPS] : []),
    ...segments.flatMap((s, i) => [...(s.overlay ? [s.startFrame / FPS, s.endFrame / FPS] : []), ...(i && s.zoom !== segments[i - 1].zoom ? [s.startFrame / FPS] : [])]),
    ...(props.hook ? [3] : []),
    ...(props.cta ? [Math.max(0, total / FPS - 3)] : []),
    ...(st.captions && st.captionStyle !== 'karaoke' ? words.map((w, i) => (i % (st.captionStyle === 'oneword' ? 1 : 3) ? null : w.start)).filter((x) => x != null) : []),
  ];
  const stale = staleStretches(marks, total / FPS, 3.5);

  // If the previous MP4 is open in a player, Windows won't let us replace it: save under a new name instead.
  let outName = `talk-${slug}.mp4`;
  try {
    fs.rmSync(path.join(ROOT, 'out', outName), {force: true});
  } catch {
    outName = `talk-${slug}-${Date.now().toString(36).slice(-5)}.mp4`;
    report(`The old video is open somewhere, so this one is saved as ${outName}.`);
  }
  const outFile = path.join(ROOT, 'out', outName);
  report('Rendering...', 1, 'Rendering frames');
  await renderRemotion({
    composition: 'TalkVideo',
    out: outFile,
    propsFile,
    publicDir: pub,
    onProgress: (pct, stage) => report(null, pct * 0.95, stage),
    onLine: (l) => report(l),
  });
  report('Running quality check...', 96, 'Quality check');
  const qc = await qualityCheck(outFile);
  qc.checks.push({
    name: 'Retention (change every ≤3.5 s)',
    ok: stale.length === 0,
    detail: stale.length ? `static: ${stale.map((x) => `${x.start.toFixed(1)}–${x.end.toFixed(1)}s`).join(', ')}; add a zoom, pop-up or cutaway there` : 'ok',
  });
  const fin = loadTalk(slug);
  fin.video = outName;
  fin.qc = qc;
  fin.status = 'rendered';
  saveTalk(fin);
  report(`QC: ${qc.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}`).join(' · ')}${qc.fixed.length ? ` · fixed: ${qc.fixed.join('; ')}` : ''}`, 100, 'Done');
  return outName;
};
