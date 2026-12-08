import {AbsoluteFill} from 'remotion';
import {useUnit} from '../theme';

/** Safe-area container; leaves room at the bottom for captions. */
export const Stage: React.FC<{children: React.ReactNode; align?: 'center' | 'flex-start'}> = ({children, align = 'center'}) => {
  const {u, portrait} = useUnit();
  return (
    <AbsoluteFill
      style={{
        justifyContent: 'center',
        alignItems: align,
        padding: portrait ? `${200 * u}px ${80 * u}px ${420 * u}px` : `${90 * u}px ${150 * u}px ${190 * u}px`,
        flexDirection: 'column',
      }}
    >
      {children}
    </AbsoluteFill>
  );
};
