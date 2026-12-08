/**
 * Script review + retention check (our own rules, from creator research on what kills short videos):
 * generic opener, slow hook, filler words, too many / no calls to action, vague advice,
 * and stretches where nothing changes on screen.
 *
 *   node tools/review.mjs scripts/<name>.md        # review a script's narration
 */
import fs from 'node:fs';

const GENERIC_OPENERS = [
  /^(hi|hey|hello|namaste|namaskar)( (guys|everyone|everybody|friends|dosto|doston|there))?\b/i,
  /\bwelcome back\b/i,
  /\b(swagat hai|welcome to (my|the) channel)\b/i,
  /^(so,? )?(today|in this video|in today'?s video|aaj ki (is )?video|aaj hum)\b/i,
  /^(so|okay|ok|alright|um|uh|toh)[,.\s]/i,
  /^(my name is|i'?m [a-z]+ and|mera naam)\b/i,
];
const FILLERS = /\b(um+|uh+|erm|you know|i mean|basically|actually|literally|kind of|sort of|matlab|yaani|toh basically)\b/gi;
const CTAS = [
  /\bfollow\b/i,
  /\bcomment\b/i,
  /\b(share (this|it|with (a|your) friend)|send this|share kar)/i,
  /\bsave (this|it|kar)/i,
  /\blink in (my |the )?(bio|description)\b/i,
  /\bsubscribe\b/i,
  /\blike (this|the) (video|reel)\b/i,
  /\b(bell icon|notification)\b/i,
];
const VAGUE = /\b(be consistent|just post|work hard|stay motivated|provide value|be authentic|mehnat karo|consistent raho)\b/i;

/**
 * lines: [{start, end, text}] with times in seconds (start/end may be null for a written script).
 * Returns {score, summary, issues: [{kind, at, message}]}.
 */
export const reviewScript = (lines) => {
  const issues = [];
  const real = lines.filter((l) => l.text && l.text.trim());
  if (!real.length) return {score: 0, summary: 'Nothing to review.', issues};
  const first = real[0];
  const firstText = first.text.trim();
  if (GENERIC_OPENERS.some((r) => r.test(firstText)))
    issues.push({kind: 'generic-opener', at: first.start, message: `Opens with a generic line ("${firstText.slice(0, 50)}"). Start with the hook (a benefit, a warning or a bold claim) and cut the greeting.`});
  const firstSentence = firstText.split(/(?<=[.!?।])\s/)[0];
  const firstWords = firstSentence.split(/\s+/).length;
  const firstSecs = first.end != null && first.start != null ? first.end - first.start : firstWords / 2.5;
  if (firstSecs > 4 || firstWords > 18)
    issues.push({kind: 'slow-hook', at: first.start, message: `The first line takes ~${firstSecs.toFixed(1)} s. Viewers decide in 1–3 s: make the hook one short sentence.`});

  let fillers = 0;
  let firstFiller = null;
  for (const l of real) {
    const m = l.text.match(FILLERS);
    if (m) {
      fillers += m.length;
      firstFiller ??= l.start;
    }
  }
  if (fillers >= 3) issues.push({kind: 'filler', at: firstFiller, message: `${fillers} filler words (um, basically, you know, matlab…). Cut them; jump cuts hide the edits.`});

  const kinds = new Set(real.flatMap((l) => CTAS.filter((r) => r.test(l.text)).map((r) => r.source)));
  const firstCta = real.find((l) => CTAS.some((r) => r.test(l.text)));
  if (kinds.size >= 3)
    issues.push({kind: 'too-many-ctas', at: firstCta?.start ?? null, message: `${kinds.size} different calls to action. Keep ONE, e.g. "Comment KEYWORD" or "Save this".`});
  else if (kinds.size === 0)
    issues.push({kind: 'no-cta', at: null, message: 'No call to action. End with one: "Comment KEYWORD and I\'ll send you…", "Save this", or "Part 2 tomorrow".'});

  const vague = real.find((l) => VAGUE.test(l.text));
  if (vague) issues.push({kind: 'vague', at: vague.start, message: `Vague advice ("${vague.text.match(VAGUE)[0]}"). Give a specific example, number or step instead.`});

  const score = Math.max(0, 100 - issues.length * 18);
  return {score, summary: issues.length ? `${issues.length} thing(s) to fix before posting.` : 'Strong: hook first, clean delivery, one clear CTA.', issues};
};

/** Stretches (seconds) longer than maxGap with no visual change. `marks` = times where something changes. */
export const staleStretches = (marks, total, maxGap = 3.5) => {
  const pts = [...new Set([0, total, ...marks.filter((t) => t >= 0 && t <= total)])].sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < pts.length; i++) if (pts[i] - pts[i - 1] > maxGap) out.push({start: +pts[i - 1].toFixed(2), end: +pts[i].toFixed(2)});
  return out;
};

// CLI: review the narration of a scripts/*.md file.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node tools/review.mjs scripts/<name>.md');
    process.exit(1);
  }
  const lines = fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^(#|>|-|\*|```|---|\w+:\s)/.test(l.trim()))
    .map((text) => ({start: null, end: null, text}));
  const r = reviewScript(lines);
  console.log(`Score ${r.score}/100: ${r.summary}`);
  for (const i of r.issues) console.log(`- [${i.kind}] ${i.message}`);
}
