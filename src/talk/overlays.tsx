/** Talking Head pop-ups: checklist, count-up number, phone mockup, text behind the speaker, end cards. */
import React from 'react';
import {AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {sans, Theme, useUnit} from '../theme';

export type OverlayData = {headline: string; sub: string; bullets: string[]; image?: string};

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** Frosted dark card used by the pop-ups, so they read on any background. */
const glass = (u: number): React.CSSProperties => ({
  background: 'rgba(12,14,28,0.78)',
  backdropFilter: 'blur(18px)',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: 34 * u,
  boxShadow: `0 ${24 * u}px ${60 * u}px rgba(0,0,0,0.45)`,
  color: '#fff',
  fontFamily: sans,
});

/** Fade + lift out over the last few frames of an overlay. */
const useExit = (duration: number) => {
  const frame = useCurrentFrame();
  return interpolate(frame, [duration - 7, duration], [1, 0], clamp);
};

// ---------------------------------------------------------------- checklist
/** Items appear one by one. "✓ x" / "+ x" = green tick, "✕ x" / "x " / "- x" = red cross, otherwise numbered. */
export const Checklist: React.FC<{o: OverlayData; theme: Theme; duration: number}> = ({o, theme, duration}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u} = useUnit();
  const items = (o.bullets.length ? o.bullets : [o.headline]).slice(0, 6).map((raw, i) => {
    const t = raw.trim();
    const good = /^(✓|✔|\+|v\s)/i.test(t);
    const bad = /^(✕|✗|❌|x\s|-\s)/i.test(t);
    return {kind: good ? 'good' : bad ? 'bad' : 'num', n: i + 1, text: t.replace(/^(✓|✔|\+|✕|✗|❌|x\s|-\s|v\s)\s*/i, '')};
  });
  const title = o.bullets.length ? o.headline : '';
  const step = Math.max(5, Math.min(14, Math.floor((duration * 0.55) / items.length)));
  const exit = useExit(duration);
  const card = spring({frame, fps, config: {damping: 16, stiffness: 160}});
  return (
    <AbsoluteFill style={{alignItems: 'center', paddingTop: 210 * u, opacity: exit}}>
      <div style={{...glass(u), width: '86%', padding: `${34 * u}px ${38 * u}px`, transform: `translateY(${(1 - card) * 60 * u}px) scale(${0.94 + card * 0.06})`, opacity: card}}>
        {title && (
          <div style={{fontWeight: 900, fontSize: 54 * u, marginBottom: 22 * u, lineHeight: 1.1, letterSpacing: '-0.01em'}}>
            {title}
            <div style={{height: 6 * u, width: 90 * u, borderRadius: 6 * u, background: theme.accent, marginTop: 14 * u}} />
          </div>
        )}
        {items.map((it, i) => {
          const s = spring({frame: frame - 6 - i * step, fps, config: {damping: 14, stiffness: 190}});
          const color = it.kind === 'good' ? '#22c55e' : it.kind === 'bad' ? '#ef4444' : theme.accent;
          return (
            <div key={i} style={{display: 'flex', alignItems: 'center', gap: 22 * u, margin: `${14 * u}px 0`, opacity: s, transform: `translateX(${(1 - s) * -50 * u}px)`}}>
              <div
                style={{
                  flex: `0 0 ${64 * u}px`,
                  height: 64 * u,
                  borderRadius: 64 * u,
                  background: color,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: 38 * u,
                  transform: `scale(${0.6 + s * 0.4})`,
                  boxShadow: `0 0 ${24 * u}px ${color}66`,
                }}
              >
                {it.kind === 'good' ? '✓' : it.kind === 'bad' ? '✕' : it.n}
              </div>
              <div style={{fontWeight: 750, fontSize: 48 * u, lineHeight: 1.15, textDecoration: it.kind === 'bad' ? 'line-through' : 'none', textDecorationColor: '#ef4444aa', textDecorationThickness: 4 * u}}>
                {it.text}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- counter
type Parsed = {pre: string; value: number; suf: string; decimals: number};
const MULT: Record<string, number> = {k: 1e3, m: 1e6, b: 1e9, l: 1e5, lakh: 1e5, cr: 1e7, crore: 1e7};
const parseNum = (s: string): Parsed | null => {
  const m = s.trim().match(/^([^\d-]*)(-?[\d,]*\.?\d+)\s*([a-z%+x×]*)(.*)$/i);
  if (!m) return null;
  const num = m[2].replace(/,/g, '');
  return {pre: m[1], value: Number(num), suf: (m[3] + m[4]).trim(), decimals: (num.split('.')[1] || '').length};
};
const fmt = (p: Parsed, v: number) => {
  const n = v.toLocaleString('en-IN', {minimumFractionDigits: p.decimals, maximumFractionDigits: p.decimals});
  return `${p.pre}${n}${p.suf && !/^[%+x×]/i.test(p.suf) ? '' : ''}${p.suf}`;
};

/** A number that counts up, e.g. "2.4K → 3.7M views" or "₹50,000". The label goes in the small text. */
export const Counter: React.FC<{o: OverlayData; theme: Theme; duration: number}> = ({o, theme, duration}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u} = useUnit();
  const [fromS, toS] = o.headline.includes('→') || o.headline.includes('->') ? o.headline.split(/→|->/) : ['', o.headline];
  const to = parseNum(toS) ?? {pre: '', value: 0, suf: toS, decimals: 0};
  const from = fromS ? parseNum(fromS) : null;
  // counting happens in the same unit as the target (2.4K → 3.7M counts 0.0024M → 3.7M)
  const unit = (p: Parsed) => MULT[p.suf.toLowerCase().split(/\s/)[0]] ?? 1;
  const start = from ? (from.value * unit(from)) / unit(to) : 0;
  const len = Math.min(Math.round(fps * 1.4), Math.max(10, duration - 18));
  const k = interpolate(frame, [6, 6 + len], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)});
  const value = start + (to.value - start) * k;
  const s = spring({frame, fps, config: {damping: 14, stiffness: 170}});
  const done = spring({frame: frame - 6 - len, fps, config: {damping: 9, stiffness: 220}});
  const exit = useExit(duration);
  return (
    <AbsoluteFill style={{alignItems: 'center', paddingTop: 240 * u, opacity: exit}}>
      <div style={{...glass(u), padding: `${30 * u}px ${56 * u}px ${36 * u}px`, textAlign: 'center', transform: `scale(${0.8 + s * 0.2})`, opacity: s, minWidth: '58%'}}>
        {from && (
          <div style={{fontSize: 40 * u, fontWeight: 700, color: 'rgba(255,255,255,0.6)', textDecoration: 'line-through', textDecorationColor: '#ef4444', textDecorationThickness: 4 * u}}>
            {fromS.trim()}
          </div>
        )}
        <div
          style={{
            fontSize: 150 * u,
            fontWeight: 900,
            lineHeight: 1.05,
            letterSpacing: '-0.03em',
            fontVariantNumeric: 'tabular-nums',
            background: `linear-gradient(135deg, #fff 10%, ${theme.accent2} 60%, ${theme.accent})`,
            WebkitBackgroundClip: 'text',
            color: 'transparent',
            transform: `scale(${1 + done * 0.06 - Math.max(0, done - 1) * 0.06})`,
            filter: `drop-shadow(0 ${8 * u}px ${24 * u}px rgba(0,0,0,0.4))`,
          }}
        >
          {fmt(to, value)}
        </div>
        {o.sub && <div style={{fontSize: 44 * u, fontWeight: 700, marginTop: 6 * u, color: 'rgba(255,255,255,0.88)'}}>{o.sub}</div>}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- phone mockup + hand-drawn arrow
/** A screenshot in a phone (with a dynamic island) that slides up and tilts in; a hand-drawn arrow points at it from the label. */
export const PhoneCard: React.FC<{o: OverlayData; theme: Theme; duration: number}> = ({o, theme, duration}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const s = spring({frame, fps, config: {damping: 15, stiffness: 120}});
  const exit = useExit(duration);
  const w = (portrait ? 500 : 380) * u;
  const h = w * 2.05;
  const draw = interpolate(frame, [12, 30], [1, 0], {...clamp, easing: Easing.inOut(Easing.cubic)});
  const label = spring({frame: frame - 10, fps, config: {damping: 14, stiffness: 170}});
  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: portrait ? 'flex-start' : 'center', paddingTop: portrait ? 150 * u : 0, opacity: exit}}>
      <div
        style={{
          width: w,
          height: h,
          borderRadius: w * 0.16,
          background: '#0b0b0f',
          padding: w * 0.035,
          boxShadow: `0 ${40 * u}px ${90 * u}px rgba(0,0,0,0.55), inset 0 0 0 ${3 * u}px #3a3a44`,
          transform: `translateY(${(1 - s) * 700 * u}px) rotate(${interpolate(s, [0, 1], [-10, -3])}deg)`,
          position: 'relative',
        }}
      >
        <div style={{width: '100%', height: '100%', borderRadius: w * 0.13, overflow: 'hidden', position: 'relative', background: `linear-gradient(160deg, ${theme.bg2}, ${theme.bg1})`}}>
          {o.image ? (
            <Img src={staticFile(o.image)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
          ) : (
            <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 40 * u, textAlign: 'center', fontFamily: sans, fontWeight: 900, fontSize: 64 * u, color: '#fff', lineHeight: 1.1}}>
              {o.headline}
            </div>
          )}
          <div style={{position: 'absolute', top: w * 0.035, left: '50%', transform: 'translateX(-50%)', width: w * 0.3, height: w * 0.085, borderRadius: w, background: '#000'}} />
        </div>
      </div>
      {(o.sub || (o.image && o.headline)) && (
        <div style={{position: 'absolute', left: portrait ? '7%' : '16%', top: portrait ? 150 * u + h * 0.78 : '68%', display: 'flex', alignItems: 'flex-end', gap: 6 * u}}>
          <div
            style={{
              background: '#fff',
              color: '#111',
              fontFamily: sans,
              fontWeight: 900,
              fontSize: 46 * u,
              padding: `${12 * u}px ${24 * u}px`,
              borderRadius: 16 * u,
              transform: `rotate(-4deg) scale(${label})`,
              boxShadow: `0 ${12 * u}px ${30 * u}px rgba(0,0,0,0.4)`,
              borderBottom: `${6 * u}px solid ${theme.accent}`,
              maxWidth: 520 * u,
            }}
          >
            {o.sub || o.headline}
          </div>
          <svg width={200 * u} height={200 * u} viewBox="0 0 200 200" style={{marginBottom: 40 * u, overflow: 'visible'}}>
            <path d="M10 170 C 60 160, 120 120, 150 50" fill="none" stroke="#fff" strokeWidth={9} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={draw} />
            <path d="M118 62 L 152 44 L 166 82" fill="none" stroke="#fff" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={interpolate(frame, [28, 36], [1, 0], clamp)} />
          </svg>
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- big text behind the speaker
/** Huge headline placed between the background and the cut-out speaker. */
export const BehindText: React.FC<{o: OverlayData; theme: Theme; duration: number}> = ({o, theme, duration}) => {
  const frame = useCurrentFrame();
  const {fps, width} = useVideoConfig();
  const {u, portrait} = useUnit();
  const text = o.headline.toUpperCase();
  const longest = Math.max(...text.split(/\s+/).map((w) => w.length), 1);
  const size = Math.min((portrait ? 280 : 320) * u, (width * 0.9) / (longest * 0.78));
  const s = spring({frame, fps, config: {damping: 18, stiffness: 120}});
  const exit = useExit(duration);
  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'flex-start', paddingTop: (portrait ? 430 : 150) * u, opacity: exit * s}}>
      <div
        style={{
          fontFamily: sans,
          fontWeight: 900,
          fontSize: size,
          lineHeight: 0.92,
          letterSpacing: `${interpolate(s, [0, 1], [0.12, -0.02])}em`,
          textAlign: 'center',
          transform: `scale(${interpolate(s, [0, 1], [1.25, 1])})`,
          background: `linear-gradient(180deg, #ffffff 30%, ${theme.accent2})`,
          WebkitBackgroundClip: 'text',
          color: 'transparent',
          filter: `drop-shadow(0 ${10 * u}px ${30 * u}px rgba(0,0,0,0.35))`,
          maxWidth: '96%',
        }}
      >
        {text}
      </div>
      {o.sub && <div style={{fontFamily: sans, fontWeight: 800, fontSize: 52 * u, color: '#fff', marginTop: 18 * u, letterSpacing: '0.18em', textTransform: 'uppercase', opacity: 0.9}}>{o.sub}</div>}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- end cards
export type CtaType = 'comment' | 'save' | 'follow' | 'series' | 'custom';

const Icon: React.FC<{kind: CtaType; size: number; color: string; fill: number}> = ({kind, size, color, fill}) => {
  const common = {width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  if (kind === 'comment')
    return (
      <svg {...common}>
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12Z" fill={color} fillOpacity={fill * 0.25} />
        <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" strokeWidth={3} />
      </svg>
    );
  if (kind === 'save')
    return (
      <svg {...common}>
        <path d="M6 3h12v18l-6-4.5L6 21V3Z" fill={color} fillOpacity={fill} />
      </svg>
    );
  if (kind === 'follow')
    return (
      <svg {...common}>
        <circle cx="10" cy="8" r="4" />
        <path d="M2.5 20a7.5 7.5 0 0 1 15 0M19 8v6M16 11h6" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
};

/** One call to action at the end: Comment KEYWORD / Save / Follow / Part 2 / your own words. */
export const EndCard: React.FC<{kind: CtaType; text: string; theme: Theme}> = ({kind, text, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u} = useUnit();
  const s = spring({frame, fps, config: {damping: 12, stiffness: 150}});
  const icon = spring({frame: frame - 8, fps, config: {damping: 8, stiffness: 200}});
  const wiggle = Math.sin(frame / 3) * interpolate(frame, [10, 30], [8, 0], clamp);
  const oneWord = !/\s/.test(text.trim());
  const card: React.CSSProperties = {
    background: '#fff',
    color: '#111',
    fontFamily: sans,
    borderRadius: 36 * u,
    padding: `${30 * u}px ${44 * u}px`,
    boxShadow: `0 ${24 * u}px ${60 * u}px rgba(0,0,0,0.5)`,
    transform: `translateY(${(1 - s) * 80 * u}px) scale(${0.85 + s * 0.15})`,
    opacity: Math.min(1, s * 1.4),
    maxWidth: '88%',
    textAlign: 'center',
  };
  const iconEl = (k: CtaType) => (
    <div style={{display: 'inline-flex', transform: `scale(${icon}) rotate(${wiggle}deg)`}}>
      <Icon kind={k} size={84 * u} color={theme.accent} fill={icon} />
    </div>
  );
  let body: React.ReactNode;
  if (kind === 'comment' && oneWord && text) {
    body = (
      <>
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 20 * u}}>
          {iconEl('comment')}
          <span style={{fontWeight: 900, fontSize: 66 * u}}>Comment</span>
          <span style={{background: theme.accent, color: '#fff', fontWeight: 900, fontSize: 66 * u, padding: `${4 * u}px ${24 * u}px`, borderRadius: 18 * u, transform: `rotate(-3deg) scale(${0.9 + icon * 0.1})`, display: 'inline-block'}}>
            {text.toUpperCase()}
          </span>
        </div>
        <div style={{fontWeight: 650, fontSize: 40 * u, color: '#555', marginTop: 10 * u}}>and I&apos;ll send it to you</div>
      </>
    );
  } else if (kind === 'series') {
    body = (
      <div style={{display: 'flex', alignItems: 'center', gap: 20 * u}}>
        <span style={{fontWeight: 900, fontSize: 96 * u, letterSpacing: '-0.02em'}}>{text && /part/i.test(text) ? text : 'Part 2'}</span>
        <div style={{transform: `translateX(${Math.sin(frame / 5) * 10 * u}px)`}}>
          <Icon kind="series" size={90 * u} color={theme.accent} fill={1} />
        </div>
        {!/part/i.test(text) && <span style={{fontWeight: 700, fontSize: 40 * u, color: '#555', maxWidth: 360 * u, textAlign: 'left'}}>{text || 'coming tomorrow'}</span>}
      </div>
    );
  } else {
    const fallback = {comment: 'Comment below', save: 'Save this for later', follow: 'Follow for more', custom: '', series: ''}[kind];
    const main = kind === 'follow' && text.startsWith('@') ? 'Follow' : text || fallback;
    body = (
      <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 22 * u}}>
        {kind !== 'custom' && iconEl(kind)}
        <div style={{textAlign: kind === 'custom' ? 'center' : 'left'}}>
          <div style={{fontWeight: 900, fontSize: 64 * u, lineHeight: 1.08}}>{main}</div>
          {kind === 'follow' && text.startsWith('@') && <div style={{fontWeight: 800, fontSize: 44 * u, color: theme.accent}}>{text}</div>}
        </div>
      </div>
    );
  }
  return (
    <AbsoluteFill style={{alignItems: 'center', paddingTop: 300 * u}}>
      <div style={card}>{body}</div>
    </AbsoluteFill>
  );
};
