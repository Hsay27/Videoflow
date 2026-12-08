import {interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {activeWordIndex, pop} from '../anim';
import {Stage} from '../components/Layout';
import {Theme, sans, useUnit} from '../theme';
import {Scene} from '../types';

const GROUP = 3;

/** Kinetic typography: the narration itself, 3 words at a time, synced to the voice. */
export const WordsScene: React.FC<{scene: Scene; theme: Theme}> = ({scene, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const t = frame / fps;
  const idx = Math.max(0, activeWordIndex(scene.words, t));
  const g = Math.floor(idx / GROUP);
  const group = scene.words.slice(g * GROUP, g * GROUP + GROUP);
  if (!group.length) return null;
  const groupStartFrame = group[0].start * fps;
  return (
    <Stage>
      <div
        style={{
          fontFamily: sans,
          fontWeight: 800,
          fontSize: (portrait ? 140 : 150) * u,
          textAlign: 'center',
          lineHeight: 1.05,
          letterSpacing: '-0.03em',
          textTransform: 'uppercase',
        }}
      >
        {group.map((w, i) => {
          const p = pop(frame, fps, w.start * fps - 2);
          const active = g * GROUP + i === idx;
          return (
            <div
              key={`${g}-${i}`}
              style={{
                opacity: Math.min(1, p * 1.5),
                transform: `translateY(${interpolate(p, [0, 1], [50, 0])}px) rotate(${interpolate(p, [0, 1], [i % 2 ? 4 : -4, 0])}deg)`,
                color: active ? theme.accent2 : theme.text,
              }}
            >
              {w.text.replace(/[.,!?;:]+$/, '')}
            </div>
          );
        })}
      </div>
      <div
        style={{
          height: 8 * u,
          width: interpolate(frame - groupStartFrame, [0, 10], [0, 200 * u], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
          background: theme.accent,
          borderRadius: 8 * u,
          marginTop: 30 * u,
        }}
      />
    </Stage>
  );
};
