import {interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {fadeUp, pop} from '../anim';
import {Stage} from '../components/Layout';
import {Theme, sans, useUnit} from '../theme';
import {Scene} from '../types';

/** Headline + numbered bullets revealed across the spoken part of the scene. */
export const BulletsScene: React.FC<{scene: Scene; theme: Theme}> = ({scene, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const spoken = scene.words.length ? scene.words[scene.words.length - 1].end * fps : scene.durationInFrames * 0.7;
  const n = scene.bullets.length;
  const revealAt = (i: number) => 12 + (n > 1 ? (i / n) * Math.max(spoken - 30, n * 10) : 0);
  return (
    <Stage align="flex-start">
      <div
        style={{
          ...fadeUp(frame, fps),
          fontFamily: sans,
          fontWeight: 800,
          fontSize: (portrait ? 84 : 80) * u,
          color: theme.text,
          letterSpacing: '-0.02em',
          marginBottom: 50 * u,
        }}
      >
        {scene.headline}
      </div>
      {scene.bullets.map((b, i) => {
        const p = pop(frame, fps, revealAt(i));
        const color = i % 2 ? theme.accent2 : theme.accent;
        return (
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 30 * u,
              marginBottom: 28 * u,
              opacity: Math.min(1, p * 1.3),
              transform: `translateX(${interpolate(p, [0, 1], [-80, 0])}px)`,
              background: theme.panel,
              borderRadius: 20 * u,
              padding: `${22 * u}px ${34 * u}px`,
              borderLeft: `${8 * u}px solid ${color}`,
            }}
          >
            <div style={{fontFamily: sans, fontWeight: 800, fontSize: 40 * u, color, minWidth: 50 * u}}>{String(i + 1).padStart(2, '0')}</div>
            <div style={{fontFamily: sans, fontWeight: 600, fontSize: (portrait ? 50 : 48) * u, color: theme.text}}>{b}</div>
          </div>
        );
      })}
    </Stage>
  );
};
