import {interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {fadeUp, pop} from '../anim';
import {Stage} from '../components/Layout';
import {Theme, sans, useUnit} from '../theme';
import {Scene} from '../types';

/** Pull quote: giant quote mark, words light up progressively, author below. */
export const QuoteScene: React.FC<{scene: Scene; theme: Theme}> = ({scene, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const words = scene.headline.split(/\s+/).filter(Boolean);
  const per = Math.max(1.5, Math.min(5, (scene.durationInFrames * 0.5) / Math.max(words.length, 1)));
  return (
    <Stage>
      <div
        style={{
          fontFamily: 'Georgia, serif',
          fontSize: 260 * u,
          lineHeight: 0.6,
          color: theme.accent,
          transform: `scale(${pop(frame, fps)})`,
          marginBottom: 20 * u,
        }}
      >
        {'“'}
      </div>
      <div
        style={{
          fontFamily: sans,
          fontWeight: 600,
          fontSize: (portrait ? 68 : 70) * u * (scene.headline.length > 120 ? 0.75 : 1),
          color: theme.text,
          textAlign: 'center',
          lineHeight: 1.3,
          maxWidth: 1500 * u,
        }}
      >
        {words.map((w, i) => (
          <span
            key={i}
            style={{opacity: interpolate(frame, [8 + i * per, 14 + i * per], [0.12, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}}
          >
            {w}{' '}
          </span>
        ))}
      </div>
      {scene.sub && (
        <div
          style={{
            ...fadeUp(frame, fps, 8 + words.length * per),
            fontFamily: sans,
            fontWeight: 400,
            fontSize: 44 * u,
            color: theme.muted,
            marginTop: 40 * u,
          }}
        >
          {'—'} {scene.sub}
        </div>
      )}
    </Stage>
  );
};
