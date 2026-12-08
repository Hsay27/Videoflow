import {interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {fadeUp, pop} from '../anim';
import {Stage} from '../components/Layout';
import {Theme, sans, useUnit} from '../theme';
import {Scene} from '../types';

/** Big kinetic headline: words spring in one by one, accent bar sweeps under, subtitle fades up. */
export const TitleScene: React.FC<{scene: Scene; theme: Theme; size?: 'big' | 'medium'}> = ({scene, theme, size = 'big'}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const words = scene.headline.split(/\s+/).filter(Boolean);
  const fontSize = (size === 'big' ? (portrait ? 120 : 130) : portrait ? 88 : 96) * u * (scene.headline.length > 40 ? 0.75 : 1);
  const barDelay = words.length * 3 + 4;
  return (
    <Stage>
      <div style={{fontFamily: sans, fontWeight: 800, fontSize, color: theme.text, textAlign: 'center', lineHeight: 1.08, letterSpacing: '-0.03em'}}>
        {words.map((w, i) => {
          const p = pop(frame, fps, i * 3);
          return (
            <span
              key={i}
              style={{
                display: 'inline-block',
                marginRight: '0.25em',
                opacity: Math.min(1, p * 1.3),
                transform: `translateY(${interpolate(p, [0, 1], [60, 0])}px) scale(${interpolate(p, [0, 1], [0.85, 1])})`,
                color: i === words.length - 1 && size === 'big' ? theme.accent : theme.text,
              }}
            >
              {w}
            </span>
          );
        })}
      </div>
      <div
        style={{
          height: 10 * u,
          borderRadius: 10 * u,
          marginTop: 36 * u,
          width: interpolate(pop(frame, fps, barDelay), [0, 1], [0, 260 * u]),
          background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})`,
        }}
      />
      {scene.sub && (
        <div
          style={{
            ...fadeUp(frame, fps, barDelay + 6),
            fontFamily: sans,
            fontWeight: 400,
            fontSize: (portrait ? 48 : 44) * u,
            color: theme.muted,
            marginTop: 36 * u,
            textAlign: 'center',
            maxWidth: 1300 * u,
          }}
        >
          {scene.sub}
        </div>
      )}
    </Stage>
  );
};
