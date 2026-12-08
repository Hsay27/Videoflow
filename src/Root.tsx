import {CalculateMetadataFunction, Composition} from 'remotion';
import {AI_TRANSITION, AiProps, AiVideo} from './ai/AiVideo';
import latest from './latest-props.json';
import {Main, TRANSITION_FRAMES} from './Main';
import {TalkProps, TalkVideo} from './talk/TalkVideo';
import {VideoProps} from './types';

const SIZES: Record<VideoProps['format'], [number, number]> = {
  landscape: [1920, 1080],
  portrait: [1080, 1920],
  square: [1080, 1080],
};

// Duration and size come from the props, so one composition fits every script.
const calculateMetadata: CalculateMetadataFunction<VideoProps> = ({props}) => {
  const [width, height] = SIZES[props.format] ?? SIZES.landscape;
  const total =
    props.scenes.reduce((sum, s) => sum + s.durationInFrames, 0) - Math.max(0, props.scenes.length - 1) * TRANSITION_FRAMES;
  return {durationInFrames: Math.max(1, total), width, height, fps: props.fps};
};

const calculateAiMetadata: CalculateMetadataFunction<AiProps> = ({props}) => {
  const total = props.scenes.reduce((sum, s) => sum + s.durationInFrames, 0) - Math.max(0, props.scenes.length - 1) * AI_TRANSITION;
  return {durationInFrames: Math.max(1, total), width: props.width, height: props.height, fps: props.fps};
};

const calculateTalkMetadata: CalculateMetadataFunction<TalkProps> = ({props}) => ({
  durationInFrames: Math.max(1, props.durationInFrames),
  width: props.width,
  height: props.height,
  fps: props.fps,
});

const talkDefault: TalkProps = {src: '', fps: 30, width: 1080, height: 1920, durationInFrames: 30, theme: 'midnight', captions: true, sfx: true, words: [], segments: []};

const aiDefault: AiProps = {fps: 30, width: 1080, height: 1920, captions: true, music: null, musicVolume: 0.12, scenes: []};

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="Main"
      component={Main}
      defaultProps={latest as VideoProps}
      calculateMetadata={calculateMetadata}
      durationInFrames={300}
      fps={30}
      width={1920}
      height={1080}
    />
    <Composition
      id="AiVideo"
      component={AiVideo}
      defaultProps={aiDefault}
      calculateMetadata={calculateAiMetadata}
      durationInFrames={300}
      fps={30}
      width={1080}
      height={1920}
    />
    <Composition
      id="TalkVideo"
      component={TalkVideo}
      defaultProps={talkDefault}
      calculateMetadata={calculateTalkMetadata}
      durationInFrames={30}
      fps={30}
      width={1080}
      height={1920}
    />
  </>
);
