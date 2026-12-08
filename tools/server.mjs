#!/usr/bin/env node
/** Local web UI for script -> video.  npm run ui  →  http://localhost:3123 */
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as ai from './ai/pipeline.mjs';
import * as talk from './talk.mjs';
import {FFMPEG, qualityCheck} from './media.mjs';
import {makeStoryboard} from './storyboard.mjs';
import {CACHE, hasKey} from './ai/fal.mjs';
import {DEFAULT_SETTINGS, IMAGE_MODELS, LLM_MODELS, VIDEO_MODELS} from './ai/models.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3123);
const OUT = path.join(ROOT, 'out');
const SCRIPTS = path.join(ROOT, 'scripts');
fs.mkdirSync(OUT, {recursive: true});

const jobs = new Map(); // id -> {log: string[], progress, status, file, clients:Set}
let running = null;
let runningKind = null;
let voicesCache = null;

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const slugify = (s) => (s || 'video').toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video';

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, {'Content-Type': type});
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 2e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'));
      } catch (e) {
        reject(e);
      }
    });
  });

const broadcast = (job, event, data) => {
  for (const c of job.clients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

const getVoices = () => {
  if (voicesCache) return voicesCache;
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const code =
    'import asyncio,json,edge_tts;v=asyncio.run(edge_tts.list_voices());' +
    'print(json.dumps([{"name":x["ShortName"],"gender":x["Gender"],"locale":x["Locale"]} for x in v]))';
  const r = spawnSync(py, ['-c', code], {encoding: 'utf8'});
  if (r.status === 0) voicesCache = JSON.parse(r.stdout);
  return voicesCache ?? [];
};

const startJob = ({name, script, format, theme, voice, rate, captions}) => {
  const slug = slugify(name);
  const file = path.join(SCRIPTS, `${slug}.md`);
  fs.writeFileSync(file, script.replace(/\r\n/g, '\n'));
  const id = `${slug}-${Date.now()}`;
  const job = {id, slug, log: [], progress: 0, stage: 'Starting', status: 'running', file: null, clients: new Set()};
  jobs.set(id, job);
  running = id;
  runningKind = 'slides';

  const args = [path.join(ROOT, 'tools', 'make.mjs'), file];
  const opts = {format, theme, voice, rate, captions: captions === false ? 'false' : undefined};
  for (const [k, v] of Object.entries(opts)) if (v) args.push(`--${k}`, String(v));

  const child = spawn(process.execPath, args, {cwd: ROOT});
  const onData = (buf) => {
    for (const rawLine of strip(buf.toString()).split(/\r|\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      // Remotion prints a line per frame; only pass on every ~0.5% of progress.
      const fm = line.match(/(Rendered|Encoded) (\d+)\/(\d+)/);
      if (fm) {
        const step = Math.floor((200 * fm[2]) / fm[3]);
        if (step === job.lastStep && fm[2] !== fm[3]) continue;
        job.lastStep = step;
      }
      job.log.push(line);
      if (job.log.length > 400) job.log.shift();
      let m;
      if (/Generating voiceover/.test(line)) [job.stage, job.progress] = ['Generating voice', 5];
      else if (/Built props/.test(line)) [job.stage, job.progress] = ['Preparing render', 15];
      else if ((m = line.match(/Rendered (\d+)\/(\d+)/))) [job.stage, job.progress] = ['Rendering frames', 15 + (75 * m[1]) / m[2]];
      else if ((m = line.match(/Encoded (\d+)\/(\d+)/))) [job.stage, job.progress] = ['Encoding video', 90 + (10 * m[1]) / m[2]];
      else if (/Bundl/.test(line)) job.stage = 'Bundling';
      else if (/Downloading/.test(line)) job.stage = 'Downloading Chrome (first run only)';
      broadcast(job, 'log', {line, progress: job.progress, stage: job.stage});
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('close', async (code) => {
    if (code === 0) {
      job.file = `${slug}.mp4`;
      job.stage = 'Quality check';
      broadcast(job, 'log', {line: 'Running quality check...', progress: 99, stage: job.stage});
      try {
        job.qc = await qualityCheck(path.join(OUT, job.file));
      } catch (e) {
        job.qc = {checks: [{name: 'Quality check', ok: false, detail: e.message}], fixed: []};
      }
      job.progress = 100;
      job.stage = 'Done';
      job.status = 'done';
    } else {
      job.status = 'error';
      job.stage = 'Failed';
    }
    running = null;
    runningKind = null;
    broadcast(job, 'end', {status: job.status, file: job.file, stage: job.stage, qc: job.qc});
    for (const c of job.clients) c.end();
  });
  return job;
};

/** Generic background job (used by the AI pipeline); same SSE protocol as script renders. */
const runTask = (slug, kind, fn) => {
  const id = `${slug}-${Date.now()}`;
  const job = {id, slug, log: [], progress: 0, stage: 'Starting', status: 'running', file: null, clients: new Set()};
  jobs.set(id, job);
  running = id;
  runningKind = kind;
  const report = (line, progress, stage) => {
    if (progress !== undefined) job.progress = progress;
    if (stage) job.stage = stage;
    if (line) {
      job.log.push(line);
      if (job.log.length > 400) job.log.shift();
    }
    broadcast(job, 'log', {line: line || '', progress: job.progress, stage: job.stage});
  };
  fn(report)
    .then((file) => {
      job.status = 'done';
      job.file = file;
      if (kind === 'talk-render') job.qc = talk.loadTalk(slug).qc;
      job.progress = 100;
      job.stage = 'Done';
    })
    .catch((e) => {
      job.status = 'error';
      job.stage = 'Failed';
      report(`ERROR: ${e.message}`);
    })
    .finally(() => {
      running = null;
      runningKind = null;
      broadcast(job, 'end', {status: job.status, file: job.file, stage: job.stage, qc: job.qc});
      for (const c of job.clients) c.end();
    });
  return job;
};

const sendFile = (res, file, type) => {
  if (!fs.existsSync(file)) return send(res, 404, {error: 'not found'});
  res.writeHead(200, {'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable'});
  fs.createReadStream(file).pipe(res);
};
const MIME = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mp3: 'audio/mpeg'};
const withEstimate = (p) => ({...p, estimate: ai.estimate(p)});

const serveVideo = (req, res, file) => {
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range) {
    const [s, e] = range.replace('bytes=', '').split('-');
    const start = Number(s);
    const end = e ? Number(e) : stat.size - 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(file, {start, end}).pipe(res);
  } else {
    res.writeHead(200, {'Content-Length': stat.size, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes'});
    fs.createReadStream(file).pipe(res);
  }
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = decodeURIComponent(url.pathname);
  let m;
  try {
    if (req.method === 'GET' && p === '/') return send(res, 200, fs.readFileSync(path.join(ROOT, 'ui', 'index.html')), 'text/html; charset=utf-8');

    if (req.method === 'GET' && p === '/api/voices') return send(res, 200, getVoices());

    if (req.method === 'GET' && p === '/api/current') return running ? send(res, 200, {id: running, kind: runningKind}) : send(res, 404, {error: 'idle'});

    if (req.method === 'GET' && p === '/api/example')
      return send(res, 200, fs.readFileSync(path.join(SCRIPTS, 'example.md'), 'utf8'), 'text/plain; charset=utf-8');

    if (req.method === 'GET' && p === '/api/videos') {
      const vids = fs
        .readdirSync(OUT)
        .filter((f) => f.endsWith('.mp4'))
        .map((f) => ({file: f, mtime: fs.statSync(path.join(OUT, f)).mtimeMs, size: fs.statSync(path.join(OUT, f)).size}))
        .sort((a, b) => b.mtime - a.mtime);
      return send(res, 200, vids);
    }

    if (req.method === 'GET' && p.startsWith('/api/scripts/')) {
      const f = path.join(SCRIPTS, `${slugify(p.slice(13).replace(/\.mp4$/, ''))}.md`);
      return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f, 'utf8'), 'text/plain; charset=utf-8') : send(res, 404, {error: 'not found'});
    }

    if (req.method === 'POST' && p === '/api/render') {
      if (running) return send(res, 409, {error: 'A video is already rendering. Wait for it to finish.'});
      const body = await readBody(req);
      if (!body.script || !/^## /m.test(body.script)) return send(res, 400, {error: 'Script needs at least one scene starting with "## ".'});
      const job = startJob(body);
      return send(res, 200, {id: job.id});
    }

    const ev = p.match(/^\/api\/jobs\/([\w-]+)\/events$/);
    if (req.method === 'GET' && ev) {
      const job = jobs.get(ev[1]);
      if (!job) return send(res, 404, {error: 'no such job'});
      res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive'});
      res.write(`event: init\ndata: ${JSON.stringify({log: job.log, progress: job.progress, stage: job.stage})}\n\n`);
      if (job.status !== 'running') {
        res.write(`event: end\ndata: ${JSON.stringify({status: job.status, file: job.file, stage: job.stage, qc: job.qc})}\n\n`);
        return res.end();
      }
      job.clients.add(res);
      req.on('close', () => job.clients.delete(res));
      return;
    }

    // ---------------- Storyboard (slides) ----------------
    if (req.method === 'POST' && p === '/api/storyboard') {
      if (running) return send(res, 409, {error: 'A video is rendering. Wait for it to finish.'});
      const body = await readBody(req);
      if (!body.script || !/^## /m.test(body.script)) return send(res, 400, {error: 'Script needs at least one scene starting with "## ".'});
      const slug = slugify(body.name);
      const file = path.join(SCRIPTS, `${slug}.md`);
      fs.writeFileSync(file, body.script.replace(/\r\n/g, '\n'));
      const job = runTask(slug, 'storyboard', async (report) => {
        const args = [path.join(ROOT, 'tools', 'make.mjs'), file, '--no-render'];
        const opts = {format: body.format, theme: body.theme, voice: body.voice, rate: body.rate, captions: body.captions === false ? 'false' : undefined};
        for (const [k, v] of Object.entries(opts)) if (v) args.push(`--${k}`, String(v));
        report('Generating voiceover...', 2, 'Generating voice');
        const r = spawnSync(process.execPath, args, {cwd: ROOT, encoding: 'utf8'});
        if (r.status !== 0) throw new Error(strip(r.stderr || r.stdout).slice(-400));
        await makeStoryboard(path.join(ROOT, 'public', 'build', slug, 'props.json'), path.join(OUT, 'storyboard', slug), (pct, stage) => report(null, pct, stage));
        return slug;
      });
      return send(res, 200, {id: job.id});
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/storyboard\/([\w-]+)$/))) {
      const f = path.join(OUT, 'storyboard', m[1], 'board.json');
      return fs.existsSync(f) ? send(res, 200, JSON.parse(fs.readFileSync(f, 'utf8'))) : send(res, 404, {error: 'No storyboard yet'});
    }
    if (req.method === 'GET' && (m = p.match(/^\/media\/storyboard\/([\w-]+)\/([\w.-]+)$/)))
      return sendFile(res, path.join(OUT, 'storyboard', m[1], m[2]), 'image/jpeg');

    // ---------------- Talking head ----------------
    if (req.method === 'GET' && p === '/talk.html') return send(res, 200, fs.readFileSync(path.join(ROOT, 'ui', 'talk.html')), 'text/html; charset=utf-8');
    if (req.method === 'GET' && p === '/api/talk') return send(res, 200, {projects: talk.listTalks(), ffmpeg: Boolean(FFMPEG), overlayTypes: talk.OVERLAY_TYPES});
    if (req.method === 'POST' && p === '/api/talk/upload') {
      const tmpDir = path.join(talk.TALKS, '_uploads');
      fs.mkdirSync(tmpDir, {recursive: true});
      const tmp = path.join(tmpDir, `${Date.now()}.part`);
      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(tmp);
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });
      try {
        return send(res, 200, talk.createTalk(url.searchParams.get('name') || '', tmp, url.searchParams.get('filename') || 'video.mp4'));
      } catch (e) {
        fs.rmSync(tmp, {force: true});
        throw e;
      }
    }
    if ((m = p.match(/^\/api\/talk\/([\w-]+)$/))) {
      if (req.method === 'GET') return send(res, 200, talk.loadTalk(m[1]));
      if (req.method === 'PUT') return send(res, 200, talk.updateTalk(m[1], await readBody(req)));
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/talk\/([\w-]+)\/(transcribe|render)$/))) {
      if (running) return send(res, 409, {error: 'Another job is running. Wait for it to finish.'});
      const slug = m[1];
      const body = await readBody(req);
      if (body.settings) talk.updateTalk(slug, {settings: body.settings});
      const fn = m[2] === 'transcribe' ? talk.transcribeTalk : talk.renderTalk;
      const job = runTask(slug, `talk-${m[2]}`, (report) => fn(slug, report));
      return send(res, 200, {id: job.id});
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/talk\/([\w-]+)\/image$/))) {
      const tmp = path.join(talk.TALKS, '_uploads', `${Date.now()}.img.part`);
      fs.mkdirSync(path.dirname(tmp), {recursive: true});
      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(tmp);
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });
      try {
        return send(res, 200, talk.saveTalkImage(m[1], tmp, url.searchParams.get('filename') || 'image.png'));
      } catch (e) {
        fs.rmSync(tmp, {force: true});
        throw e;
      }
    }
    if (req.method === 'GET' && (m = p.match(/^\/media\/talk\/([\w-]+)\/images\/([\w.-]+)$/))) {
      const f = path.join(talk.TALKS, m[1], 'images', m[2]);
      const type = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif'}[path.extname(f).toLowerCase()];
      return fs.existsSync(f) && type ? send(res, 200, fs.readFileSync(f), type) : send(res, 404, {error: 'not found'});
    }
    if (req.method === 'GET' && (m = p.match(/^\/media\/talk\/([\w-]+)\/source\.mp4$/))) {
      const f = path.join(talk.TALKS, m[1], 'source.mp4');
      return fs.existsSync(f) ? serveVideo(req, res, f) : send(res, 404, {error: 'not ready'});
    }

    // ---------------- AI Animated ----------------
    if (req.method === 'GET' && p === '/ai.html') return send(res, 200, fs.readFileSync(path.join(ROOT, 'ui', 'ai.html')), 'text/html; charset=utf-8');

    if (req.method === 'GET' && p === '/api/ai/config') {
      const musicDir = path.join(ROOT, 'public', 'music');
      return send(res, 200, {
        hasKey: hasKey(),
        defaults: DEFAULT_SETTINGS,
        llms: LLM_MODELS,
        imageModels: Object.entries(IMAGE_MODELS).map(([id, m]) => ({id, label: m.label, price: m.price})),
        videoModels: Object.entries(VIDEO_MODELS).map(([id, m]) => ({id, label: m.label, pricePerSecond: m.pricePerSecond, durations: m.durations})),
        music: fs.existsSync(musicDir) ? fs.readdirSync(musicDir).filter((f) => /\.(mp3|wav|m4a|ogg)$/i.test(f)) : [],
      });
    }

    if (req.method === 'GET' && p === '/api/ai/projects') return send(res, 200, ai.listProjects());

    if (req.method === 'POST' && p === '/api/ai/projects') {
      const body = await readBody(req);
      if (!body.script?.trim()) return send(res, 400, {error: 'Paste a script first.'});
      return send(res, 200, withEstimate(await ai.createProject(body)));
    }

    if ((m = p.match(/^\/api\/ai\/projects\/([\w-]+)$/))) {
      if (req.method === 'GET') return send(res, 200, withEstimate(ai.load(m[1])));
      if (req.method === 'PUT') return send(res, 200, withEstimate(await ai.updateProject(m[1], await readBody(req))));
    }

    if (req.method === 'POST' && (m = p.match(/^\/api\/ai\/projects\/([\w-]+)\/(characters|scenes)\/([\w-]+)\/image$/))) {
      const body = await readBody(req);
      const fn = m[2] === 'characters' ? ai.generateCharacter : ai.generateSceneImage;
      return send(res, 200, withEstimate(await fn(m[1], m[3], {regenerate: Boolean(body.regenerate)})));
    }

    if (req.method === 'POST' && (m = p.match(/^\/api\/ai\/projects\/([\w-]+)\/render$/))) {
      if (running) return send(res, 409, {error: 'Another video is rendering. Wait for it to finish.'});
      const slug = m[1];
      ai.load(slug); // 404s early if missing
      const job = runTask(slug, 'ai', (report) => ai.renderProject(slug, report));
      return send(res, 200, {id: job.id});
    }

    if (req.method === 'GET' && (m = p.match(/^\/media\/cache\/([\w.-]+)$/)))
      return sendFile(res, path.join(CACHE, m[1]), MIME[m[1].split('.').pop()] || 'application/octet-stream');

    if (req.method === 'GET' && (m = p.match(/^\/media\/audio\/([\w-]+)\/([\w.-]+)$/)))
      return sendFile(res, path.join(ai.PROJECTS, m[1], 'audio', m[2]), 'audio/mpeg');

    if (req.method === 'GET' && p.startsWith('/out/')) {
      const f = path.join(OUT, path.basename(p));
      if (f.endsWith('.mp4') && fs.existsSync(f)) return serveVideo(req, res, f);
    }

    send(res, 404, {error: 'not found'});
  } catch (e) {
    console.error(e);
    send(res, 500, {error: String(e.message || e)});
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`\n🎬 Script → Video UI running at http://localhost:${PORT}\n`));
