/** Minimal fal.ai client (queue API) with a content-addressed cache so nothing is paid for twice. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CACHE = path.join(ROOT, 'ai-cache');
fs.mkdirSync(CACHE, {recursive: true});

// ---- .env ----
export const loadEnv = () => {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
};
loadEnv();
export const hasKey = () => {
  loadEnv();
  return Boolean(process.env.FAL_KEY);
};
const headers = () => {
  loadEnv();
  if (!process.env.FAL_KEY) throw new Error('FAL_KEY missing. Add it to the .env file in the project folder.');
  return {Authorization: `Key ${process.env.FAL_KEY}`, 'Content-Type': 'application/json'};
};

// ---- helpers ----
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 24);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const fileToDataUri = (file) => {
  const ext = path.extname(file).slice(1).toLowerCase();
  const mime = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp'}[ext] ?? 'application/octet-stream';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
};

const falError = async (res) => {
  let body = await res.text();
  try {
    const j = JSON.parse(body);
    body = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail ?? j);
  } catch {}
  return new Error(`fal.ai ${res.status}: ${body.slice(0, 500)}`);
};

/** Run a model through fal's queue and return its output JSON. */
export const runQueue = async (endpoint, input, {onStatus, timeoutMs = 15 * 60e3} = {}) => {
  const res = await fetch(`https://queue.fal.run/${endpoint}`, {method: 'POST', headers: headers(), body: JSON.stringify(input)});
  if (!res.ok) throw await falError(res);
  const {status_url, response_url} = await res.json();
  const started = Date.now();
  let last = '';
  while (true) {
    await sleep(2500);
    const s = await fetch(status_url, {headers: headers()});
    if (!s.ok) throw await falError(s);
    const st = await s.json();
    if (st.status !== last) onStatus?.((last = st.status));
    if (st.status === 'COMPLETED') break;
    if (Date.now() - started > timeoutMs) throw new Error(`fal.ai timed out on ${endpoint}`);
  }
  const out = await fetch(response_url, {headers: headers()});
  if (!out.ok) throw await falError(out);
  return out.json();
};

/** OpenAI-compatible chat completion through fal's OpenRouter router. Returns the text reply. */
export const chat = async (model, messages, {temperature = 0.7} = {}) => {
  const res = await fetch('https://fal.run/openrouter/router/openai/v1/chat/completions', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({model, messages, temperature, max_tokens: 8000}),
  });
  if (!res.ok) throw await falError(res);
  const j = await res.json();
  const text = j.choices?.[0]?.message?.content;
  if (!text) throw new Error(`LLM returned no text: ${JSON.stringify(j).slice(0, 300)}`);
  return Array.isArray(text) ? text.map((p) => p.text ?? '').join('') : text;
};

const download = async (url, file) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Download failed (${r.status}) ${url}`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
};

/**
 * Cached generation. The key is a hash of endpoint + full input (reference images included),
 * so identical requests are free and any change — prompt, refs, seed, model — creates a new entry.
 * Returns {file, hash, cached, cost}.
 */
export const generateCached = async ({endpoint, input, kind, cost, onStatus}) => {
  const hash = sha(endpoint + JSON.stringify(input));
  const metaFile = path.join(CACHE, `${hash}.json`);
  if (fs.existsSync(metaFile)) {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    if (fs.existsSync(path.join(CACHE, meta.file))) return {file: meta.file, hash, cached: true, cost: 0};
  }
  const out = await runQueue(endpoint, input, {onStatus});
  const url = kind === 'video' ? out.video?.url : out.images?.[0]?.url;
  if (!url) throw new Error(`No ${kind} in fal.ai response: ${JSON.stringify(out).slice(0, 300)}`);
  const ext = kind === 'video' ? 'mp4' : (url.match(/\.(png|jpe?g|webp)(\?|$)/i)?.[1] ?? 'png').replace('jpeg', 'jpg');
  const file = `${hash}.${ext}`;
  await download(url, path.join(CACHE, file));
  fs.writeFileSync(metaFile, JSON.stringify({file, endpoint, kind, cost, url, created: new Date().toISOString()}, null, 2));
  return {file, hash, cached: false, cost};
};

/** Total spent according to the cache (each paid generation is recorded once). */
export const totalSpent = () =>
  fs
    .readdirSync(CACHE)
    .filter((f) => f.endsWith('.json'))
    .reduce((sum, f) => sum + (JSON.parse(fs.readFileSync(path.join(CACHE, f), 'utf8')).cost || 0), 0);
