import {Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {fadeUp, pop} from '../anim';
import {Stage} from '../components/Layout';
import {Theme, sans, useUnit} from '../theme';
import {Scene} from '../types';

/** Big number that counts up. Headlines like "$1.2M", "98%", "10,000+" keep their prefix/suffix. */
export const StatScene: React.FC<{scene: Scene; theme: Theme}> = ({scene, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {u, portrait} = useUnit();
  const m = scene.headline.match(/^(.*?)(\d[\d,]*(?:\.\d+)?)(.*)$/);
  let display = scene.headline;
  if (m) {
    const target = parseFloat(m[2].replace(/,/g, ''));
    const decimals = (m[2].split('.')[1] ?? '').length;
    const p = interpolate(frame, [5, 5 + fps * 1.4], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    });
    const val = target * p;
    const formatted = m[2].includes(',')
      ? val.toLocaleString('en-US', {minimumFractionDigits: decimals, maximumFractionDigits: decimals})
      : val.toFixed(decimals);
    display = m[1] + formatted + m[3];
  }
  const s = pop(frame, fps);
  return (
    <Stage>
      <div
        style={{
          fontFamily: sans,
          fontWeight: 800,
          fontSize: (portrait ? 220 : 260) * u,
          letterSpacing: '-0.04em',
          fontVariantNumeric: 'tabular-nums',
          transform: `scale(${interpolate(s, [0, 1], [0.6, 1])})`,
          opacity: Math.min(1, s * 1.5),
          background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})`,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          color: 'transparent',
          lineHeight: 1.1,
        }}
      >
        {display}
      </div>
      {scene.sub && (
        <div
          style={{
            ...fadeUp(frame, fps, 18),
            fontFamily: sans,
            fontWeight: 600,
            fontSize: (portrait ? 56 : 54) * u,
            color: theme.text,
            marginTop: 30 * u,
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
