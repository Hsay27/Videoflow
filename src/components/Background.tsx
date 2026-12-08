import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {Theme, useUnit} from '../theme';

/** Persistent animated backdrop: deep gradient, two drifting glow blobs and a faint grid. */
export const Background: React.FC<{theme: Theme}> = ({theme}) => {
  const frame = useCurrentFrame();
  const {u, width, height} = useUnit();
  const t = frame / 30;
  const blob = (size: number, x: number, y: number, color: string) => (
    <div
      style={{
        position: 'absolute',
        width: size * u,
        height: size * u,
        left: x - (size * u) / 2,
        top: y - (size * u) / 2,
        // A radial gradient looks like a blurred circle but costs far less to paint than filter: blur().
        background: `radial-gradient(circle closest-side, ${color}99 0%, ${color}40 45%, transparent 100%)`,
      }}
    />
  );
  return (
    <AbsoluteFill style={{background: `linear-gradient(145deg, ${theme.bg1} 0%, ${theme.bg2} 100%)`, overflow: 'hidden'}}>
      {blob(1100, width * (0.2 + 0.08 * Math.sin(t * 0.4)), height * (0.25 + 0.1 * Math.cos(t * 0.3)), theme.accent)}
      {blob(950, width * (0.8 + 0.07 * Math.cos(t * 0.35)), height * (0.75 + 0.08 * Math.sin(t * 0.45)), theme.accent2)}
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${theme.text}0d 1px, transparent 1px), linear-gradient(90deg, ${theme.text}0d 1px, transparent 1px)`,
          backgroundSize: `${80 * u}px ${80 * u}px`,
          backgroundPosition: `0 ${(frame * 0.4) % (80 * u)}px`,
          maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 80%)',
        }}
      />
    </AbsoluteFill>
  );
};
