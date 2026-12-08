import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {activeWordIndex} from '../anim';
import {Theme, sans, useUnit} from '../theme';
import {Word} from '../types';

const CHUNK = 6;

/** Word-synced captions: shows the current group of words, highlighting the one being spoken. */
export const Captions: React.FC<{words: Word[]; theme: Theme}> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const t = frame / fps;
  const idx = activeWordIndex(words, t);
  if (idx < 0 || t > words[words.length - 1].end + 0.6) return null;
  const startIdx = Math.floor(idx / CHUNK) * CHUNK;
  const chunk = words.slice(startIdx, startIdx + CHUNK);
  return (
    <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: (portrait ? 260 : 70) * u}}>
      <div
        style={{
          fontFamily: sans,
          fontWeight: 800,
          fontSize: (portrait ? 58 : 44) * u,
          maxWidth: '86%',
          textAlign: 'center',
          lineHeight: 1.3,
          padding: `${14 * u}px ${28 * u}px`,
          borderRadius: 18 * u,
          background: 'rgba(0,0,0,0.45)',
          color: '#ffffff',
        }}
      >
        {chunk.map((w, i) => (
          <span
            key={startIdx + i}
            style={{
              color: startIdx + i === idx ? theme.accent2 : startIdx + i < idx ? '#ffffff' : 'rgba(255,255,255,0.55)',
              marginRight: '0.28em',
              display: 'inline-block',
              transform: startIdx + i === idx ? 'scale(1.08)' : 'none',
            }}
          >
            {w.text}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};
