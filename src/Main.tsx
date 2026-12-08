import {linearTiming, TransitionSeries} from '@remotion/transitions';
import {fade} from '@remotion/transitions/fade';
import {slide} from '@remotion/transitions/slide';
import React, {useMemo} from 'react';
import {AbsoluteFill, Audio, staticFile, useVideoConfig} from 'remotion';
import {Background} from './components/Background';
import {Captions} from './components/Captions';
import {BulletsScene} from './scenes/BulletsScene';
import {CodeScene} from './scenes/CodeScene';
import {QuoteScene} from './scenes/QuoteScene';
import {StatScene} from './scenes/StatScene';
import {TitleScene} from './scenes/TitleScene';
import {WordsScene} from './scenes/WordsScene';
import {getTheme, Theme} from './theme';
import {Scene, VideoProps} from './types';

export const TRANSITION_FRAMES = 12;

const renderScene = (scene: Scene, theme: Theme) => {
  switch (scene.type) {
    case 'title':
      return <TitleScene scene={scene} theme={theme} />;
    case 'bullets':
      return <BulletsScene scene={scene} theme={theme} />;
    case 'stat':
      return <StatScene scene={scene} theme={theme} />;
    case 'quote':
      return <QuoteScene scene={scene} theme={theme} />;
    case 'code':
      return <CodeScene scene={scene} theme={theme} />;
    case 'words':
      return <WordsScene scene={scene} theme={theme} />;
    default:
      return <TitleScene scene={scene} theme={theme} size="medium" />;
  }
};

/** Speech intervals [start, end] in video frames, from each scene's word timings (scenes overlap by TRANSITION_FRAMES). */
const speechIntervals = (scenes: Scene[], fps: number): [number, number][] => {
  const out: [number, number][] = [];
  let sceneStart = 0;
  for (const s of scenes) {
    for (const w of s.words) {
      const a = sceneStart + w.start * fps;
      const b = sceneStart + w.end * fps;
      const last = out[out.length - 1];
      if (last && a - last[1] < 0.4 * fps) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    sceneStart += s.durationInFrames - TRANSITION_FRAMES;
  }
  return out;
};

/** Background music that sits at `volume` between lines and drops to ~35% of it while someone speaks (0.3 s ramps). */
const DuckedMusic: React.FC<{src: string; volume: number; scenes: Scene[]}> = ({src, volume, scenes}) => {
  const {fps} = useVideoConfig();
  const intervals = useMemo(() => speechIntervals(scenes, fps), [scenes, fps]);
  const ramp = 0.3 * fps;
  const duckAt = (f: number) => {
    // binary search: first interval ending after f - ramp
    let lo = 0;
    let hi = intervals.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (intervals[mid][1] + ramp < f) lo = mid + 1;
      else hi = mid;
    }
    let d = 0;
    for (let i = lo; i < intervals.length && intervals[i][0] - ramp <= f; i++) {
      const [a, b] = intervals[i];
      const v = f < a ? 1 - (a - f) / ramp : f > b ? 1 - (f - b) / ramp : 1;
      d = Math.max(d, Math.min(1, Math.max(0, v)));
    }
    return d;
  };
  return <Audio src={src} loop volume={(f) => volume * (1 - 0.65 * duckAt(f))} />;
};

export const Main: React.FC<VideoProps> = (props) => {
  const theme = getTheme(props.theme);
  const items: React.ReactNode[] = [];
  props.scenes.forEach((scene, i) => {
    if (i > 0) {
      items.push(
        <TransitionSeries.Transition
          key={`t${i}`}
          presentation={i % 3 === 0 ? slide({direction: 'from-right'}) : fade()}
          timing={linearTiming({durationInFrames: TRANSITION_FRAMES})}
        />,
      );
    }
    items.push(
      <TransitionSeries.Sequence key={`s${i}`} durationInFrames={scene.durationInFrames}>
        <AbsoluteFill>
          {renderScene(scene, theme)}
          {props.captions && scene.type !== 'words' && scene.words.length > 0 && <Captions words={scene.words} theme={theme} />}
          {scene.audio && <Audio src={staticFile(scene.audio)} />}
          {props.sfx !== false && i > 0 && <Audio src={staticFile('sfx/whoosh.wav')} volume={0.3} />}
        </AbsoluteFill>
      </TransitionSeries.Sequence>,
    );
  });

  return (
    <AbsoluteFill>
      <Background theme={theme} />
      <TransitionSeries>{items}</TransitionSeries>
      {props.music && <DuckedMusic src={staticFile(`music/${props.music}`)} volume={props.musicVolume} scenes={props.scenes} />}
    </AbsoluteFill>
  );
};
