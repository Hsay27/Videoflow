"""Clip Studio for Windows: a long video -> finished vertical Shorts.

  python tools/clips/clipstudio.py run <video file or URL> --channel "Tech Adda" [--count 4] [--lang hi|en|auto]
                                     [--min 20] [--max 55] [--ai] [--no-headline] [--no-zoom] [--model small]

Steps (each can also be run alone on a job folder: ingest | transcribe | find | render):
  1. ingest      copy the file (or download a URL with yt-dlp) into  Desktop/<channel>/clips/<name>/source.mp4
  2. transcribe  faster-whisper, word timings (Hindi / Hinglish / English)            -> transcript.json
  3. find        candidate moments 20-55 s scored for hook, pace, loudness, clean ends -> moments.json
                 --ai: Claude (the `claude` CLI) picks the best ones and writes a hook headline for each
  4. render      9:16 reframe that follows the face (OpenCV), punch-in zooms on sentence changes, word-by-word
                 captions (current word highlighted), hook headline on top, loudness -14 LUFS -> clip01.mp4 ...
Only use it on videos you own or have the rights to: clipping other channels' videos breaks copyright and YouTube's
reused-content rules.
"""
import argparse, json, math, os, re, shutil, subprocess, sys, statistics
from pathlib import Path

HERE = Path(__file__).resolve().parent
DESKTOP = Path.home() / 'Desktop'
FONT_DIR = HERE / 'fonts'
FONT = 'Mukta ExtraBold'
W, H = 1080, 1920

def ffmpeg_bin(name='ffmpeg'):
    p = shutil.which(name)
    if p: return p
    for c in (Path.home() / 'AppData/Local/Microsoft/WinGet/Packages').glob(f'Gyan.FFmpeg*/*/bin/{name}.exe'):
        return str(c)
    sys.exit(f'{name} not found: install it with  winget install Gyan.FFmpeg')
FF, FP = ffmpeg_bin('ffmpeg'), ffmpeg_bin('ffprobe')

def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace', **kw)
    if r.returncode: sys.exit(f'command failed: {" ".join(map(str, cmd))[:300]}\n{r.stderr[-1500:]}')
    return r.stdout

def probe(f):
    j = json.loads(run([FP, '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', str(f)]))
    v = next(s for s in j['streams'] if s['codec_type'] == 'video')
    num, den = (v.get('avg_frame_rate') or '30/1').split('/'); fps = float(num) / float(den or 1) if float(num) else 30.0
    rot = 0
    for sd in v.get('side_data_list', []) or []:
        if 'rotation' in sd: rot = int(sd['rotation'])
    w, h = int(v['width']), int(v['height'])
    if abs(rot) in (90, 270): w, h = h, w
    return {'w': w, 'h': h, 'fps': fps, 'dur': float(j['format']['duration'])}

def slug(s): return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:40] or 'video'

# ---------------------------------------------------------------- 1. ingest
def ingest(src, channel):
    base = DESKTOP / channel / 'clips'
    if re.match(r'https?://', src):
        import yt_dlp
        info = yt_dlp.YoutubeDL({'quiet': True, 'skip_download': True}).extract_info(src, download=False)
        job = base / slug(info.get('title') or info.get('id')); job.mkdir(parents=True, exist_ok=True)
        if not (job / 'source.mp4').exists():
            print('downloading', info.get('title'))
            yt_dlp.YoutubeDL({'outtmpl': str(job / 'source.%(ext)s'), 'format': 'bv*[height<=1080]+ba/b[height<=1080]/b', 'merge_output_format': 'mp4', 'quiet': True}).download([src])
        (job / 'meta.json').write_text(json.dumps({'source': src, 'title': info.get('title')}, ensure_ascii=False, indent=1), encoding='utf-8')
    else:
        p = Path(src)
        if not p.exists(): sys.exit(f'file not found: {src}')
        job = base / slug(p.stem); job.mkdir(parents=True, exist_ok=True)
        if not (job / 'source.mp4').exists():
            run([FF, '-v', 'error', '-y', '-i', str(p), '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '192k', str(job / 'source.mp4')])
        (job / 'meta.json').write_text(json.dumps({'source': str(p), 'title': p.stem}, ensure_ascii=False, indent=1), encoding='utf-8')
    print('job folder:', job); return job

# ---------------------------------------------------------------- 2. transcribe
# keep Devanagari, Latin, digits and punctuation: Whisper sometimes drops stray characters of other scripts into Hindi
_KEEP = re.compile(r"[^ऀ-ॿ -~‘-”…₹%₹]")
def clean(t): return re.sub(r'\s+', ' ', _KEEP.sub('', t)).strip()

def transcribe(job, lang='auto', model='small'):
    out = job / 'transcript.json'
    if out.exists(): print('transcript exists'); return json.loads(out.read_text(encoding='utf-8'))
    from faster_whisper import WhisperModel
    print(f'transcribing with Whisper {model} (first run downloads the model)...')
    m = WhisperModel(model, device='cpu', compute_type='int8')
    segs, info = m.transcribe(str(job / 'source.mp4'), language=None if lang == 'auto' else lang, word_timestamps=True, vad_filter=True,
                              vad_parameters={'min_silence_duration_ms': 400}, beam_size=5)
    S = []
    for s in segs:
        ws = [{'w': clean(w.word), 's': round(w.start, 2), 'e': round(w.end, 2)} for w in (s.words or [])]
        S.append({'start': round(s.start, 2), 'end': round(s.end, 2), 'text': clean(s.text), 'words': [w for w in ws if w['w']]})
        print(f'  {s.end:7.1f}s  {s.text.strip()[:70]}', flush=True)
    T = {'language': info.language, 'segments': S}
    out.write_text(json.dumps(T, ensure_ascii=False, indent=1), encoding='utf-8'); return T

# ---------------------------------------------------------------- 3. find moments
HOOK = re.compile(r'(\?|क्या|क्यों|कैसे|कौन|सोचो|सच|राज़|राज|सबसे|कभी|नहीं|पहली|गलती|secret|never|why|how|what|who|best|worst|biggest|mistake|truth|imagine|\d)', re.I)
WEAK_START = re.compile(r'^(और|तो|लेकिन|पर|मतलब|हाँ|अच्छा|so|and|but|um|uh|like|okay|ok)\b', re.I)
def loudness(job, dur):
    raw = subprocess.run([FF, '-v', 'error', '-i', str(job / 'source.mp4'), '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], capture_output=True).stdout
    import array
    a = array.array('h', raw); step = 8000
    return [math.sqrt(sum(x * x for x in a[i:i + step:8]) / max(1, len(a[i:i + step:8]))) for i in range(0, len(a), step)]

def find(job, count=4, mn=20, mx=55, ai=False):
    T = json.loads((job / 'transcript.json').read_text(encoding='utf-8')); S = [s for s in T['segments'] if s['words']]
    info = probe(job / 'source.mp4'); L = loudness(job, info['dur']); Lm = statistics.median(L) or 1
    C = []
    for i in range(len(S)):
        if WEAK_START.match(S[i]['text']): continue
        for j in range(i, len(S)):
            d = S[j]['end'] - S[i]['start']
            if d > mx: break
            if d < mn: continue
            text = ' '.join(s['text'] for s in S[i:j + 1]); words = sum(len(s['words']) for s in S[i:j + 1])
            gaps = [S[k + 1]['start'] - S[k]['end'] for k in range(i, j)]
            loud = statistics.mean(L[int(S[i]['start']):max(int(S[i]['start']) + 1, int(S[j]['end']))]) / Lm
            score = (3 if HOOK.search(S[i]['text']) else 0) + (2 if S[i]['text'].rstrip().endswith('?') else 0) \
                + min(3, words / d - 1.2) + 2 * min(1.5, loud) + (1.5 if re.search(r'[.!?।]$', S[j]['text'].strip()) else -1) \
                - 2 * sum(1 for g in gaps if g > 1.5) - abs(d - 38) / 20
            C.append({'start': S[i]['start'], 'end': S[j]['end'], 'score': round(score, 2), 'text': text, 'first': S[i]['text']})
    C.sort(key=lambda c: -c['score'])
    picked = []
    for c in C:   # greedy, no overlaps
        if all(c['end'] <= p['start'] or c['start'] >= p['end'] for p in picked): picked.append(c)
        if len(picked) >= max(count * 3, 12): break
    if ai: picked = ai_pick(picked, count, T['language'])
    else:
        picked = picked[:count]
        for c in picked: c['headline'] = ' '.join(c['first'].split()[:6])
    picked.sort(key=lambda c: c['start'])
    (job / 'moments.json').write_text(json.dumps(picked, ensure_ascii=False, indent=1), encoding='utf-8')
    for k, c in enumerate(picked, 1): print(f"  clip{k:02d}  {c['start']:7.1f}-{c['end']:7.1f}s  score {c['score']:5.2f}  {c.get('headline','')}  | {c['text'][:80]}")
    return picked

def ai_pick(cands, count, lang):
    claude = shutil.which('claude')
    if not claude: print('`claude` not found: using the score only'); return cands[:count]
    listing = '\n'.join(f"[{i}] {c['start']:.1f}-{c['end']:.1f}s: {c['text']}" for i, c in enumerate(cands))
    prompt = (f"You pick moments from a long video to post as YouTube Shorts / Reels. Here are candidate segments (language: {lang}).\n{listing}\n\n"
              f"Choose the {count} that would hold a viewer best: a strong first line (a question, a surprise, a number, a bold claim), "
              f"one complete idea, a satisfying end. For each, write a hook headline of at most 6 words in the video's language "
              f"(Hinglish in Devanagari if the video is Hindi). Reply with JSON only: "
              f'[{{"i": <index>, "headline": "...", "why": "..."}}]')
    r = subprocess.run([claude, '-p', prompt], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=600)
    m = re.search(r'\[.*\]', r.stdout, re.S)
    if not m: print('Claude gave no list: using the score only'); return cands[:count]
    out = []
    for p in json.loads(m.group(0))[:count]:
        c = dict(cands[int(p['i'])]); c['headline'] = p.get('headline', ''); c['why'] = p.get('why', ''); out.append(c)
    return out

# ---------------------------------------------------------------- 4. render
def face_track(src, t0, t1, info):
    """Horizontal centre of the speaker's face (0..1), sampled every 0.5 s; None where no face."""
    import cv2
    cas = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    cap = cv2.VideoCapture(str(src)); out = []
    t = t0
    while t < t1:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, fr = cap.read()
        if not ok: break
        g = cv2.cvtColor(cv2.resize(fr, (640, int(640 * fr.shape[0] / fr.shape[1]))), cv2.COLOR_BGR2GRAY)
        f = cas.detectMultiScale(g, 1.15, 6, minSize=(40, 40))
        out.append((t - t0, (max(f, key=lambda r: r[2] * r[3])[0] + max(f, key=lambda r: r[2] * r[3])[2] / 2) / g.shape[1] if len(f) else None))
        t += 0.5
    cap.release(); return out

def crop_x_expr(track, cw, sw):
    """Piecewise-constant crop x: a new framing only when the face moves more than 12% of the frame (no wobble)."""
    xs = [c for _, c in track if c is not None]
    if not xs: return str(int((sw - cw) / 2)), [(0, 0.5)]
    keys, cur = [], None
    win = []
    for t, c in track:
        if c is not None: win.append(c)
        win = win[-5:]
        if not win: continue
        m = statistics.median(win)
        if cur is None or abs(m - cur) > 0.12: cur = m; keys.append((t, m))
    def px(c): return int(min(max(c * sw - cw / 2, 0), sw - cw))
    # build nested if from the end: if(lt(t,t1), x0, if(lt(t,t2), x1, ...))
    expr = str(px(keys[-1][1]))
    for k in range(len(keys) - 2, -1, -1): expr = f"if(lt(t,{keys[k + 1][0]:.2f}),{px(keys[k][1])},{expr})"
    return expr, keys

def ass_time(t): h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60; return f'{h}:{m:02d}:{s:05.2f}'

def make_ass(words, headline, dur, path):
    """Word-by-word captions: 2-4 words on screen, the spoken word bigger and yellow; a hook headline in a white box on top."""
    head = ['[Script Info]', 'ScriptType: v4.00+', f'PlayResX: {W}', f'PlayResY: {H}', 'WrapStyle: 2', '', '[V4+ Styles]',
            'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
            f'Style: Cap,{FONT},92,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,7,3,2,60,60,470,1',
            f'Style: Head,{FONT},70,&H00101010,&H00101010,&H00FFFFFF,&H00FFFFFF,0,0,0,0,100,100,0,0,3,22,0,8,80,80,230,1',
            '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text']
    ev = []
    if headline: ev.append(f'Dialogue: 1,{ass_time(0)},{ass_time(dur)},Head,,0,0,0,,{headline}')
    # group words into chunks of up to 3 (or up to a pause)
    chunks, cur = [], []
    for w in words:
        if cur and (len(cur) >= 3 or w['s'] - cur[-1]['e'] > 0.45): chunks.append(cur); cur = []
        cur.append(w)
    if cur: chunks.append(cur)
    for ci, c in enumerate(chunks):
        end_chunk = chunks[ci + 1][0]['s'] if ci + 1 < len(chunks) else c[-1]['e'] + 0.4
        for k, w in enumerate(c):
            a = w['s']; b = c[k + 1]['s'] if k + 1 < len(c) else end_chunk
            txt = ' '.join((r'{\c&H00F0FF&\fscx112\fscy112}' + x['w'] + r'{\r}') if x is w else x['w'] for x in c)
            pop = r'{\t(0,80,\fscx106\fscy106)\t(80,160,\fscx100\fscy100)}' if k == 0 else ''
            ev.append(f'Dialogue: 0,{ass_time(max(0, a))},{ass_time(max(a + 0.05, b))},Cap,,0,0,0,,{pop}{txt}')
    Path(path).write_text('\n'.join(head + ev) + '\n', encoding='utf-8-sig')

def render(job, headline=True, zoom=True):
    T = json.loads((job / 'transcript.json').read_text(encoding='utf-8')); M = json.loads((job / 'moments.json').read_text(encoding='utf-8'))
    src = job / 'source.mp4'; info = probe(src); sw, sh = info['w'], info['h']
    outdir = job / 'shorts'; outdir.mkdir(exist_ok=True)
    allw = [w for s in T['segments'] for w in s['words']]
    for k, m in enumerate(M, 1):
        t0, t1 = max(0, m['start'] - 0.15), m['end'] + 0.35; dur = t1 - t0
        words = [{'w': w['w'], 's': w['s'] - t0, 'e': w['e'] - t0} for w in allw if w['s'] >= t0 - 0.05 and w['e'] <= t1 + 0.05]
        ass = outdir / f'clip{k:02d}.ass'; make_ass(words, m.get('headline', '') if headline else '', dur, ass)
        # framing: vertical sources are only scaled; wide ones are cropped to 9:16 around the face
        if sw / sh < 0.7: vf = f'scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}'; keys = []
        else:
            cw = int(sh * 9 / 16) // 2 * 2; expr, keys = crop_x_expr(face_track(src, t0, t1, info), cw, sw)
            vf = f"crop={cw}:{sh}:x='{expr}':y=0,scale={W}:{H}"
        if zoom:   # punch in 12% on alternate sentences (jump-cut feel)
            segs = [s for s in T['segments'] if s['end'] > t0 and s['start'] < t1]
            zs = [(max(0, s['start'] - t0), 1.12 if i % 2 else 1.0) for i, s in enumerate(segs)]
            ze = '1.0'
            for a, z in zs: ze = f"if(gte(t,{a:.2f}),{z},{ze})"
            vf += f",scale=w='trunc({W}*({ze})/2)*2':h='trunc({H}*({ze})/2)*2':eval=frame,crop={W}:{H}"
        fdir = str(FONT_DIR).replace('\\', '/').replace(':', '\\:'); af = str(ass).replace('\\', '/').replace(':', '\\:')
        vf += f",subtitles='{af}':fontsdir='{fdir}'"
        out = outdir / f'clip{k:02d}.mp4'
        run([FF, '-v', 'error', '-y', '-ss', f'{t0:.2f}', '-t', f'{dur:.2f}', '-i', str(src), '-vf', vf, '-r', '30',
             '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p',
             '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', str(out)])
        print(f'  {out}  ({dur:.1f}s, {len(keys)} framing(s))')
    (outdir / 'README.txt').write_text('\n'.join(f"clip{k:02d}.mp4  {m['start']:.1f}-{m['end']:.1f}s  {m.get('headline','')}\n   {m['text'][:200]}" for k, m in enumerate(M, 1)), encoding='utf-8')
    print('done:', outdir)

# ---------------------------------------------------------------- CLI
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('step', choices=['run', 'ingest', 'transcribe', 'find', 'render'])
    ap.add_argument('src', help='video file or URL (run/ingest), or the job folder (other steps)')
    ap.add_argument('--channel', default='Tech Adda'); ap.add_argument('--count', type=int, default=4)
    ap.add_argument('--lang', default='auto'); ap.add_argument('--model', default=None, help='Whisper size; default medium for Hindi, small otherwise')
    ap.add_argument('--min', type=float, default=20); ap.add_argument('--max', type=float, default=55)
    ap.add_argument('--ai', action='store_true'); ap.add_argument('--no-headline', action='store_true'); ap.add_argument('--no-zoom', action='store_true')
    a = ap.parse_args()
    job = ingest(a.src, a.channel) if a.step in ('run', 'ingest') else Path(a.src)
    if a.step in ('run', 'transcribe'): transcribe(job, a.lang, a.model or ('medium' if a.lang in ('hi', 'auto') else 'small'))
    if a.step in ('run', 'find'): find(job, a.count, a.min, a.max, a.ai)
    if a.step in ('run', 'render'): render(job, not a.no_headline, not a.no_zoom)

if __name__ == '__main__':
    main()
