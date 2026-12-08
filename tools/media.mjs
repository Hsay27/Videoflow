/** Shared helpers: locate ffmpeg/ffprobe, probe media, run Whisper, run Remotion, quality check. */
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.platform === 'win32' ? 'python' : 'python3';

/** ffmpeg from PATH, or winget's install location (a server started before the install won't have it on PATH). */
const findTool = (name) => {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  if (spawnSync(exe, ['-version']).status === 0) return exe;
  const candidates = [path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', exe)];
  const pkgs = path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(pkgs)) {
    for (const d of fs.readdirSync(pkgs).filter((d) => d.startsWith('Gyan.FFmpeg'))) {
      for (const sub of fs.readdirSync(path.join(pkgs, d))) candidates.push(path.join(pkgs, d, sub, 'bin', exe));
    }
  }
  return candidates.find((c) => fs.existsSync(c)) ?? null;
};
export const FFMPEG = findTool('ffmpeg');
export const FFPROBE = findTool('ffprobe');

export const probe = (file) => {
  if (!FFPROBE) throw new Error('ffprobe not found. Install ffmpeg: winget install Gyan.FFmpeg');
  const r = spawnSync(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`Could not read media file: ${r.stderr.slice(0, 300)}`);
  const j = JSON.parse(r.stdout);
  const v = j.streams.find((s) => s.codec_type === 'video');
  const a = j.streams.find((s) => s.codec_type === 'audio');
  let width = v ? Number(v.width) : 0;
  let height = v ? Number(v.height) : 0;
  const rot = Math.abs(Number(v?.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? v?.tags?.rotate ?? 0));
  if (rot === 90 || rot === 270) [width, height] = [height, width]; // phone videos are often stored sideways
  const [n, d] = (v?.avg_frame_rate || '30/1').split('/').map(Number);
  return {
    duration: Number(j.format.duration),
    width,
    height,
    fps: d ? n / d : 30,
    hasAudio: Boolean(a),
    hasVideo: Boolean(v),
    vcodec: v?.codec_name ?? null,
    rotated: rot === 90 || rot === 270,
  };
};

/** Run a process, streaming each output line to onLine. Resolves on exit code 0. */
export const run = (cmd, args, {cwd = ROOT, onLine} = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {cwd});
    let tail = '';
    const handle = (buf) => {
      const text = buf.toString().replace(/\x1b\[[0-9;]*m/g, '');
      tail = (tail + text).slice(-3000);
      for (const line of text.split(/\r|\n/)) if (line.trim()) onLine?.(line.trim());
    };
    child.stdout.on('data', handle);
    child.stderr.on('data', handle);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(tail) : reject(new Error(`${path.basename(cmd)} failed (${code}): ${tail.slice(-500)}`))));
  });

export const transcribe = (file, outJson, {language = 'auto', model = 'small', onProgress, onLine} = {}) =>
  run(PY, [path.join(ROOT, 'tools', 'transcribe.py'), file, outJson, language, model], {
    onLine: (l) => {
      const m = l.match(/^PROGRESS (\d+)/);
      if (m) onProgress?.(Number(m[1]));
      else onLine?.(l);
    },
  }).then(() => JSON.parse(fs.readFileSync(outJson, 'utf8')));

export const MUSIC_MOODS = ['lofi', 'upbeat', 'corporate', 'cinematic', 'ambient'];

/**
 * Generate royalty-free background music in code (tools/make_music.py), exactly `seconds` long.
 * Reuses the file if it already exists. Resolves to `out`.
 */
export const makeMusic = async ({mood = 'upbeat', seconds, out, seed = 1, peakAt = null, onLine} = {}) => {
  if (!MUSIC_MOODS.includes(mood)) throw new Error(`Unknown music mood "${mood}". Use one of: ${MUSIC_MOODS.join(', ')}`);
  if (!(seconds >= 2)) throw new Error('Music needs at least 2 seconds.');
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(path.dirname(out), {recursive: true});
  const args = [path.join(ROOT, 'tools', 'make_music.py'), '--mood', mood, '--seconds', String(seconds), '--out', out, '--seed', String(seed)];
  if (peakAt != null) args.push('--peak-at', String(peakAt));
  await run(PY, args, {onLine});
  return out;
};

/** Render a Remotion composition. onProgress gets 0–100. */
export const renderRemotion = ({composition, out, propsFile, publicDir, onProgress, onLine}) => {
  const cli = path.join(ROOT, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
  const args = [cli, 'render', 'src/index.ts', composition, out, `--props=${propsFile}`];
  if (publicDir) args.push(`--public-dir=${publicDir}`);
  let last = -1;
  return run(process.execPath, args, {
    onLine: (l) => {
      const m = l.match(/(Rendered|Encoded) (\d+)\/(\d+)/);
      if (!m) return onLine?.(l);
      const p = m[1] === 'Rendered' ? (90 * m[2]) / m[3] : 90 + (10 * m[2]) / m[3];
      if (Math.floor(p) !== last) onProgress?.((last = Math.floor(p)), m[1] === 'Rendered' ? 'Rendering frames' : 'Encoding');
    },
  });
};

/**
 * Quality check of a finished video: black frames, loudness (YouTube plays at about -14 LUFS),
 * long silences, audio present. If loudness is far off, it normalises the audio in place.
 */
export const qualityCheck = async (file, {fixLoudness = true} = {}) => {
  const report = {file: path.basename(file), checks: [], fixed: []};
  if (!FFMPEG) {
    report.checks.push({name: 'ffmpeg', ok: false, detail: 'ffmpeg not installed; checks skipped'});
    return report;
  }
  const info = probe(file);
  report.duration = +info.duration.toFixed(1);
  report.size = `${info.width}x${info.height}`;
  report.checks.push({name: 'Audio track', ok: info.hasAudio, detail: info.hasAudio ? 'present' : 'missing'});

  const r = spawnSync(
    FFMPEG,
    ['-hide_banner', '-nostats', '-i', file, '-vf', 'blackdetect=d=0.4:pix_th=0.08', '-af', 'ebur128=framelog=quiet,silencedetect=n=-45dB:d=2.5', '-f', 'null', '-'],
    {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024},
  );
  const log = r.stderr || '';
  const blacks = [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  report.checks.push({
    name: 'Black frames',
    ok: blacks.length === 0,
    detail: blacks.length ? blacks.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)}s`).join(', ') : 'none',
  });
  const silences = [...log.matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  report.checks.push({
    name: 'Long silences (>2.5s)',
    ok: silences.length === 0,
    detail: silences.length ? silences.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)}s`).join(', ') : 'none',
  });
  const lufs = Number(log.match(/I:\s+(-?[\d.]+) LUFS/g)?.pop()?.match(/-?[\d.]+/)?.[0]);
  const loudOk = Number.isFinite(lufs) && Math.abs(lufs + 14) <= 2;
  report.checks.push({name: 'Loudness', ok: loudOk, detail: Number.isFinite(lufs) ? `${lufs.toFixed(1)} LUFS (target −14)` : 'not measured'});

  if (!loudOk && fixLoudness && info.hasAudio && Number.isFinite(lufs)) {
    const tmp = file.replace(/\.mp4$/, '.loudnorm.mp4');
    const fx = spawnSync(FFMPEG, ['-y', '-hide_banner', '-i', file, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', tmp], {encoding: 'utf8'});
    if (fx.status === 0) {
      fs.renameSync(tmp, file);
      report.fixed.push(`Loudness normalised from ${lufs.toFixed(1)} to about −14 LUFS`);
    } else fs.rmSync(tmp, {force: true});
  }
  report.ok = report.checks.every((c) => c.ok) || report.checks.filter((c) => !c.ok).every((c) => c.name === 'Loudness' && report.fixed.length);
  return report;
};
