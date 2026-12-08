import React from 'react';
import {AbsoluteFill, Audio, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {activeWordIndex} from '../anim';
import {Background} from '../components/Background';
import {BulletsScene} from '../scenes/BulletsScene';
import {CodeScene} from '../scenes/CodeScene';
import {QuoteScene} from '../scenes/QuoteScene';
import {StatScene} from '../scenes/StatScene';
import {TitleScene} from '../scenes/TitleScene';
import {WordsScene} from '../scenes/WordsScene';
import {getTheme, sans, Theme, useUnit} from '../theme';
import {Scene, Word} from '../types';
import {BehindText, Checklist, Counter, CtaType, EndCard, PhoneCard} from './overlays';

export type TalkOverlay = {
  type: 'popup' | 'checklist' | 'counter' | 'phone' | 'behind' | 'title' | 'stat' | 'bullets' | 'quote' | 'words' | 'code';
  headline: string;
  sub: string;
  bullets: string[];
  code: string;
  image?: string;
};
/** Pop-ups drawn over the speaker (not full-screen cutaways). */
const OVER_SPEAKER = ['popup', 'checklist', 'counter', 'phone', 'behind'];
export type TalkSegment = {startFrame: number; endFrame: number; zoom: number; overlay: TalkOverlay | null};
export type TalkClip = {from: number; len: number; at: number}; // source start frame, length, output start frame
export type CaptionStyle = 'keyword' | 'karaoke' | 'oneword' | 'bold';
export type TalkProps = {
  src: string;
  clips?: TalkClip[]; // jump cuts; missing = the whole source
  captionStyle?: CaptionStyle;
  captionPos?: 'middle' | 'bottom';
  hook?: string;
  hookEnd?: number; // frames of the copied hook clip at the start (0 = none)
  cta?: string;
  ctaType?: CtaType;
  person?: string | null; // transparent WebM of the speaker (cutout)
  background?: 'none' | 'blur' | 'theme';
  music?: string | null;
  musicVolume?: number;
  fps: number;
  width: number;
  height: number;
  durationInFrames: number;
  theme: string;
  captions: boolean;
  sfx: boolean;
  words: Word[];
  segments: TalkSegment[];
};

const FADE = 6;

/** The kept pieces (jump cuts) of one video, back to back. Silent: the voice is played separately. */
const Pieces: React.FC<{src: string; pieces: TalkClip[]; transparent?: boolean; style?: React.CSSProperties}> = ({src, pieces, transparent, style}) => {
  const frame = useCurrentFrame();
  // only mount the piece that is on screen (keeps rendering fast with many cuts)
  const c = pieces.find((p) => frame >= p.at && frame < p.at + p.len);
  if (!c) return null;
  return (
    <Sequence from={c.at} durationInFrames={c.len} layout="none">
      <AbsoluteFill>
        <OffthreadVideo src={staticFile(src)} startFrom={c.from} muted transparent={transparent} style={{width: '100%', height: '100%', objectFit: 'cover', ...style}} />
      </AbsoluteFill>
    </Sequence>
  );
};

/**
 * Speaker: background (original / blurred / theme) → text behind the speaker → cut-out speaker on top.
 * A punch-in zoom per segment plus a slow push inside it, applied to all layers together.
 */
const Speaker: React.FC<{src: string; person?: string | null; background: 'none' | 'blur' | 'theme'; segments: TalkSegment[]; clips?: TalkClip[]; theme: Theme}> = ({src, person, background, segments, clips, theme}) => {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const {u} = useUnit();
  const seg = segments.find((s) => frame >= s.startFrame && frame < s.endFrame) ?? segments.filter((s) => s.startFrame <= frame).pop();
  const zoom = seg?.zoom ?? 1;
  const push = seg ? interpolate(frame, [seg.startFrame, seg.endFrame], [0, 0.03], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) : 0;
  const pieces = clips?.length ? clips : [{from: 0, len: durationInFrames, at: 0}];
  const behind = segments.filter((s) => s.overlay?.type === 'behind');
  const behindNow = behind.some((s) => frame >= s.startFrame && frame < s.endFrame);
  const bg = person ? background : 'none';
  const showPerson = Boolean(person) && (bg !== 'none' || behindNow);
  return (
    <AbsoluteFill style={{background: '#000', overflow: 'hidden'}}>
      <AbsoluteFill style={{transform: `scale(${zoom + push})`, transformOrigin: '50% 38%'}}>
        {bg === 'theme' ? (
          <Background theme={theme} />
        ) : (
          <Pieces src={src} pieces={pieces} style={bg === 'blur' ? {filter: `blur(${34 * u}px) brightness(0.62) saturate(1.15)`, transform: 'scale(1.15)'} : undefined} />
        )}
        {behind.map((s, i) => (
          <Sequence key={i} from={s.startFrame} durationInFrames={s.endFrame - s.startFrame} layout="none">
            <BehindText o={s.overlay!} theme={theme} duration={s.endFrame - s.startFrame} />
          </Sequence>
        ))}
        {showPerson && <Pieces src={person!} pieces={pieces} transparent />}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** The voice, cut exactly like the picture. */
const Voice: React.FC<{src: string; pieces: TalkClip[]}> = ({src, pieces}) => (
  <>
    {pieces.map((c, i) => (
      <Sequence key={i} from={c.at} durationInFrames={c.len} layout="none">
        <Audio src={staticFile(src)} startFrom={c.from} />
      </Sequence>
    ))}
  </>
);

/** Background music that dips under the voice (≈35% while speaking, 0.35 s ramps). */
const Music: React.FC<{src: string; volume: number; words: Word[]}> = ({src, volume, words}) => {
  const {fps} = useVideoConfig();
  const gap = (t: number) => {
    let lo = 0;
    let hi = words.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (words[mid].start <= t) lo = mid;
      else hi = mid - 1;
    }
    const w = words[lo];
    if (!w) return 9;
    const next = words[lo + 1];
    const after = t <= w.end ? 0 : t - w.end;
    const before = w.start > t ? w.start - t : next ? next.start - t : 9;
    return Math.min(after, Math.max(0, before));
  };
  return <Audio src={staticFile(src)} volume={(f) => volume * interpolate(gap(f / fps), [0, 0.35], [0.35, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})} />;
};

const clean = (t: string) => t.replace(/[.,!?;:"“”]+$/g, '').replace(/^\*|\*$/g, '');
const STOP = new Set('the a an and or but to of in on at for is are was it this that with you your i we they he she hai ka ki ke ko se me mein aur ye wo toh bhi ek'.split(' '));
/** The word to emphasise in a chunk: one marked *like this*, else the longest non-filler word. */
const keyIndex = (chunk: Word[]) => {
  const marked = chunk.findIndex((w) => /^\*.*\*[.,!?]*$/.test(w.text));
  if (marked >= 0) return marked;
  let best = -1;
  chunk.forEach((w, i) => {
    const t = clean(w.text);
    if (!STOP.has(t.toLowerCase()) && (best < 0 || t.length > clean(chunk[best].text).length)) best = i;
  });
  return best;
};

const SIZE: Record<CaptionStyle, number> = {keyword: 4, karaoke: 7, oneword: 1, bold: 3};

/**
 * Captions in four looks (what top short-form creators use):
 * keyword = 3–4 words, key word bigger in yellow · karaoke = a full line, the spoken word lit
 * oneword = one word at a time · bold = 3 words UPPERCASE, the spoken word highlighted.
 */
const TalkCaptions: React.FC<{words: Word[]; style: CaptionStyle; pos: 'middle' | 'bottom'}> = ({words, style, pos}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const t = frame / fps;
  const idx = activeWordIndex(words, t);
  if (idx < 0 || t > words[words.length - 1].end + 0.4) return null;
  const size = SIZE[style] ?? 4;
  const start = Math.floor(idx / size) * size;
  const chunk = words.slice(start, start + size);
  const pop = interpolate(frame - chunk[0].start * fps, [0, 4], [0.82, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const key = style === 'keyword' ? keyIndex(chunk) : -1;
  const karaoke = style === 'karaoke';
  const base = (style === 'oneword' ? 96 : karaoke ? 58 : 70) * (portrait ? 1 : 0.75) * u;
  const bottom = pos === 'middle' ? (portrait ? 620 : 300) : portrait ? 420 : 90;
  return (
    <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: bottom * u}}>
      <div
        style={{
          fontFamily: sans,
          fontWeight: 800,
          fontSize: base,
          lineHeight: 1.15,
          textAlign: 'center',
          textTransform: style === 'bold' || style === 'oneword' ? 'uppercase' : 'none',
          maxWidth: '88%',
          transform: `scale(${karaoke ? 1 : pop})`,
          WebkitTextStroke: karaoke ? undefined : `${8 * u}px #000`,
          paintOrder: 'stroke fill',
          textShadow: `0 ${6 * u}px ${18 * u}px rgba(0,0,0,0.65)`,
          background: karaoke ? 'rgba(0,0,0,0.45)' : undefined,
          padding: karaoke ? `${12 * u}px ${26 * u}px` : 0,
          borderRadius: 18 * u,
        }}
      >
        {chunk.map((w, i) => {
          const spoken = start + i === idx;
          const isKey = i === key;
          const color =
            style === 'keyword'
              ? isKey
                ? '#FACC15'
                : '#FFFFFF'
              : karaoke
                ? spoken
                  ? '#FACC15'
                  : start + i < idx
                    ? '#FFFFFF'
                    : 'rgba(255,255,255,0.6)'
                : spoken && style === 'bold'
                  ? '#FACC15'
                  : '#FFFFFF';
          return (
            <span key={start + i} style={{color, marginRight: '0.25em', display: 'inline-block', fontSize: isKey ? '1.25em' : undefined}}>
              {clean(w.text)}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** Hook headline at the top for the first ~3 s: say it AND show it. */
const Hook: React.FC<{text: string; theme: Theme}> = ({text, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u} = useUnit();
  const s = spring({frame, fps, config: {damping: 14, stiffness: 170}});
  const out = interpolate(frame, [fps * 2.7, fps * 3], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{alignItems: 'center', paddingTop: 230 * u, opacity: out}}>
      <div
        style={{
          transform: `translateY(${interpolate(s, [0, 1], [-40, 0]) * u}px) scale(${interpolate(s, [0, 1], [0.85, 1])})`,
          background: '#fff',
          color: '#111',
          fontFamily: sans,
          fontWeight: 900,
          fontSize: 64 * u,
          lineHeight: 1.1,
          padding: `${16 * u}px ${30 * u}px`,
          borderRadius: 18 * u,
          maxWidth: '86%',
          textAlign: 'center',
          boxShadow: `0 ${14 * u}px ${36 * u}px rgba(0,0,0,0.45)`,
          borderBottom: `${8 * u}px solid ${theme.accent}`,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};

/** A short text pop-up over the speaker (keyword, number, emoji) in the upper third. */
const Popup: React.FC<{o: TalkOverlay; theme: Theme}> = ({o, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u} = useUnit();
  const s = spring({frame, fps, config: {damping: 12, stiffness: 160}});
  return (
    <AbsoluteFill style={{alignItems: 'center', paddingTop: 260 * u}}>
      <div
        style={{
          transform: `scale(${interpolate(s, [0, 1], [0.4, 1])}) rotate(${interpolate(s, [0, 1], [-6, -2])}deg)`,
          opacity: Math.min(1, s * 1.5),
          background: theme.accent,
          color: '#fff',
          fontFamily: sans,
          fontWeight: 800,
          fontSize: 78 * u,
          padding: `${18 * u}px ${36 * u}px`,
          borderRadius: 24 * u,
          boxShadow: `0 ${16 * u}px ${40 * u}px rgba(0,0,0,0.45)`,
          textAlign: 'center',
          maxWidth: '86%',
          lineHeight: 1.1,
        }}
      >
        {o.headline}
        {o.sub && <div style={{fontSize: 40 * u, fontWeight: 600, opacity: 0.9, marginTop: 8 * u}}>{o.sub}</div>}
      </div>
    </AbsoluteFill>
  );
};

/** Full-screen animated cutaway (reuses the slide scenes) that fades in and out over the speaker. */
const Cutaway: React.FC<{o: TalkOverlay; theme: Theme; duration: number; words: Word[]}> = ({o, theme, duration, words}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, FADE, duration - FADE, duration], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const scene: Scene = {
    type: (OVER_SPEAKER.includes(o.type) ? 'title' : o.type) as Scene['type'],
    headline: o.headline,
    sub: o.sub,
    bullets: o.bullets,
    code: o.code,
    narration: '',
    audio: null,
    words,
    durationInFrames: duration,
  };
  const body = (() => {
    switch (o.type) {
      case 'stat':
        return <StatScene scene={scene} theme={theme} />;
      case 'bullets':
        return <BulletsScene scene={scene} theme={theme} />;
      case 'quote':
        return <QuoteScene scene={scene} theme={theme} />;
      case 'words':
        return <WordsScene scene={scene} theme={theme} />;
      case 'code':
        return <CodeScene scene={scene} theme={theme} />;
      default:
        return <TitleScene scene={scene} theme={theme} />;
    }
  })();
  return (
    <AbsoluteFill style={{opacity}}>
      <Background theme={theme} />
      {body}
    </AbsoluteFill>
  );
};

/** Captions over the speaker; hidden while a full-screen cutaway already shows text. */
const CaptionsOutsideCutaways: React.FC<{words: Word[]; segments: TalkSegment[]; style: CaptionStyle; pos: 'middle' | 'bottom'}> = ({words, segments, style, pos}) => {
  const frame = useCurrentFrame();
  const inCutaway = segments.some((s) => s.overlay && !OVER_SPEAKER.includes(s.overlay.type) && frame >= s.startFrame && frame < s.endFrame);
  // phone mockups fill the middle, so captions drop to the bottom while one is up
  const phone = segments.some((s) => s.overlay?.type === 'phone' && frame >= s.startFrame && frame < s.endFrame);
  return inCutaway ? null : <TalkCaptions words={words} style={style} pos={phone ? 'bottom' : pos} />;
};

const SFX: Record<TalkOverlay['type'], string> = {
  popup: 'pop',
  checklist: 'pop',
  counter: 'pop',
  phone: 'whoosh',
  behind: 'hit',
  title: 'whoosh',
  stat: 'whoosh',
  bullets: 'whoosh',
  quote: 'whoosh',
  words: 'whoosh',
  code: 'whoosh',
};

/** Quick white flash + whoosh where the copied hook clip ends and the video starts from the top. */
const HookFlash: React.FC = () => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{background: '#fff', opacity: interpolate(frame, [0, 1, 5], [0, 0.85, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}} />;
};

export const TalkVideo: React.FC<TalkProps> = (props) => {
  const {src, clips, segments, words, theme: themeName, captions, captionStyle = 'keyword', captionPos = 'middle', hook, hookEnd = 0, cta, ctaType = 'custom', person, background = 'none', music, musicVolume = 0.1, sfx, fps, durationInFrames} = props;
  const theme = getTheme(themeName);
  const pieces = clips?.length ? clips : [{from: 0, len: durationInFrames, at: 0}];
  const ctaFrames = Math.min(Math.round(fps * 3), Math.floor(durationInFrames / 3));
  return (
    <AbsoluteFill style={{background: '#000'}}>
      <Speaker src={src} person={person} background={background} segments={segments} clips={pieces} theme={theme} />
      <Voice src={src} pieces={pieces} />
      {music && <Music src={music} volume={musicVolume} words={words} />}
      {segments.map((s, i) => {
        if (!s.overlay) return null;
        const duration = s.endFrame - s.startFrame;
        const o = s.overlay;
        const segWords = words
          .filter((w) => w.start * fps >= s.startFrame - 2 && w.start * fps < s.endFrame)
          .map((w) => ({...w, start: w.start - s.startFrame / fps, end: w.end - s.startFrame / fps}));
        const body = (() => {
          switch (o.type) {
            case 'behind':
              return null; // drawn inside <Speaker>, between background and speaker
            case 'popup':
              return <Popup o={o} theme={theme} />;
            case 'checklist':
              return <Checklist o={o} theme={theme} duration={duration} />;
            case 'counter':
              return <Counter o={o} theme={theme} duration={duration} />;
            case 'phone':
              return <PhoneCard o={o} theme={theme} duration={duration} />;
            default:
              return <Cutaway o={o} theme={theme} duration={duration} words={segWords} />;
          }
        })();
        return (
          <Sequence key={i} from={s.startFrame} durationInFrames={duration} layout="none">
            {body}
            {sfx && <Audio src={staticFile(`sfx/${SFX[o.type] ?? 'pop'}.wav`)} volume={o.type === 'behind' ? 0.3 : 0.35} />}
          </Sequence>
        );
      })}
      {captions && words.length > 0 && <CaptionsOutsideCutaways words={words} segments={segments} style={captionStyle} pos={captionPos} />}
      {hook && (
        <Sequence from={0} durationInFrames={Math.round(fps * 3)} layout="none">
          <Hook text={hook} theme={theme} />
          {sfx && <Audio src={staticFile('sfx/pop.wav')} volume={0.35} />}
        </Sequence>
      )}
      {hookEnd > 0 && (
        <Sequence from={hookEnd} durationInFrames={6} layout="none">
          <HookFlash />
        </Sequence>
      )}
      {hookEnd > 0 && sfx && (
        <Sequence from={Math.max(0, hookEnd - 5)} durationInFrames={fps} layout="none">
          <Audio src={staticFile('sfx/whoosh.wav')} volume={0.4} />
        </Sequence>
      )}
      {cta && ctaFrames > 0 && (
        <Sequence from={durationInFrames - ctaFrames} durationInFrames={ctaFrames} layout="none">
          <EndCard kind={ctaType} text={cta} theme={theme} />
          {sfx && <Audio src={staticFile('sfx/pop.wav')} volume={0.35} />}
        </Sequence>
      )}
    </AbsoluteFill>
  );
};
