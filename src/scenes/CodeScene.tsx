import {interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {fadeUp, pop} from '../anim';
import {Stage} from '../components/Layout';
import {Theme, mono, sans, useUnit} from '../theme';
import {Scene} from '../types';

const KEYWORDS = new Set(
  'const let var function return if else for while import from export default class new await async def print in of true false null None True False'.split(' '),
);
const TOKEN = /("[^"]*"|'[^']*'|`[^`]*`|\/\/.*|#.*|\b\d+\b|\w+)/;

const highlight = (line: string, accent: string, accent2: string) =>
  line.split(TOKEN).map((tok, i) => {
    let color = '#e5e7eb';
    if (/^["'`]/.test(tok)) color = accent2;
    else if (/^(\/\/|#)/.test(tok)) color = '#6b7280';
    else if (KEYWORDS.has(tok)) color = accent;
    else if (/^\d+$/.test(tok)) color = '#fbbf24';
    return (
      <span key={i} style={{color}}>
        {tok}
      </span>
    );
  });

/** Code window with a typewriter effect over the first ~60% of the scene. */
export const CodeScene: React.FC<{scene: Scene; theme: Theme}> = ({scene, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const code = scene.code.replace(/\s+$/, '');
  const chars = Math.floor(
    interpolate(frame, [12, Math.max(13, scene.durationInFrames * 0.6)], [0, code.length], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
  );
  const shown = code.slice(0, chars);
  const s = pop(frame, fps);
  const lines = code.split('\n');
  const longest = Math.max(...lines.map((l) => l.length), 20);
  const fontSize = Math.min(portrait ? 40 : 44, ((portrait ? 900 : 1500) / longest) * 1.6) * u;
  return (
    <Stage>
      {scene.headline && (
        <div style={{...fadeUp(frame, fps), fontFamily: sans, fontWeight: 800, fontSize: 64 * u, color: theme.text, marginBottom: 36 * u, textAlign: 'center'}}>
          {scene.headline}
        </div>
      )}
      <div
        style={{
          transform: `scale(${interpolate(s, [0, 1], [0.92, 1])})`,
          opacity: s,
          background: 'rgba(10,12,24,0.88)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 24 * u,
          boxShadow: `0 ${30 * u}px ${80 * u}px rgba(0,0,0,0.45)`,
          width: '100%',
          maxWidth: 1500 * u,
          overflow: 'hidden',
        }}
      >
        <div style={{display: 'flex', gap: 12 * u, padding: `${20 * u}px ${24 * u}px`, borderBottom: '1px solid rgba(255,255,255,0.08)'}}>
          {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
            <div key={c} style={{width: 20 * u, height: 20 * u, borderRadius: '50%', background: c}} />
          ))}
        </div>
        <pre
          style={{
            margin: 0,
            padding: `${30 * u}px ${40 * u}px`,
            fontFamily: mono,
            fontSize,
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
            minHeight: lines.length * fontSize * 1.5,
          }}
        >
          {shown.split('\n').map((l, i, arr) => (
            <div key={i}>
              {highlight(l, theme.accent, theme.accent2)}
              {i === arr.length - 1 && <span style={{opacity: Math.floor(frame / 15) % 2 ? 0 : 1, color: theme.accent2}}>{'▍'}</span>}
            </div>
          ))}
        </pre>
      </div>
    </Stage>
  );
};
