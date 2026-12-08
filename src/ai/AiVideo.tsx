import {linearTiming, TransitionSeries} from '@remotion/transitions';
import {fade} from '@remotion/transitions/fade';
import React from 'react';
import {AbsoluteFill, Audio, Img, interpolate, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {activeWordIndex} from '../anim';
import {sans} from '../theme';
import {Word} from '../types';

export const AI_TRANSITION = 10; // must match TRANSITION in tools/ai/pipeline.mjs

export type AiScene = {
  video: string | null;
  image?: string | null;
  clipSeconds: number;
  audio: string | null;
  words: Word[];
  durationInFrames: number;
};

export type AiProps = {
  fps: number;
  width: number;
  height: number;
  captions: boolean;
  music: string | null;
  musicVolume: number;
  scenes: AiScene[];
};

const CHUNK = 3;

/** Shorts-style captions: 3 big words at a time, white with a heavy outline, spoken word in yellow. */
export const ShortsCaptions: React.FC<{words: Word[]; bottom?: number}> = ({words, bottom = 560}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const u = Math.min(width, height) / 1080;
  const t = frame / fps;
  const idx = activeWordIndex(words, t);
  if (idx < 0 || t > words[words.length - 1].end + 0.4) return null;
  const start = Math.floor(idx / CHUNK) * CHUNK;
  const chunk = words.slice(start, start + CHUNK);
  const chunkStart = chunk[0].start * fps;
  const pop = interpolate(frame - chunkStart, [0, 4], [0.8, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: bottom * u}}>
      <div
        style={{
          fontFamily: sans,
          fontWeight: 800,
          fontSize: 86 * u,
          lineHeight: 1.1,
          textAlign: 'center',
          textTransform: 'uppercase',
          maxWidth: '88%',
          transform: `scale(${pop})`,
          WebkitTextStroke: `${10 * u}px #000`,
          paintOrder: 'stroke fill',
          textShadow: `0 ${6 * u}px ${18 * u}px rgba(0,0,0,0.6)`,
          letterSpacing: '-0.01em',
        }}
      >
        {chunk.map((w, i) => (
          <span key={start + i} style={{color: start + i === idx ? '#FFE14D' : '#FFFFFF', marginRight: '0.25em', display: 'inline-block'}}>
            {w.text.replace(/[.,!?;:"]+$/, '')}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** One scene: the animated clip (slowed slightly if it's shorter than the narration), or a still with a slow zoom. */
const Shot: React.FC<{scene: AiScene}> = ({scene}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const fill: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'cover'};
  if (scene.video) {
    const rate = Math.max(0.5, Math.min(1, (scene.clipSeconds * fps - 2) / scene.durationInFrames));
    return <OffthreadVideo src={staticFile(scene.video)} muted playbackRate={rate} style={fill} />;
  }
  if (scene.image) {
    const z = interpolate(frame, [0, scene.durationInFrames], [1, 1.12]);
    return <Img src={staticFile(scene.image)} style={{...fill, transform: `scale(${z})`}} />;
  }
  return <AbsoluteFill style={{background: '#111'}} />;
};

export const AiVideo: React.FC<AiProps> = ({scenes, captions, music, musicVolume}) => {
  const items: React.ReactNode[] = [];
  scenes.forEach((s, i) => {
    if (i > 0)
      items.push(<TransitionSeries.Transition key={`t${i}`} presentation={fade()} timing={linearTiming({durationInFrames: AI_TRANSITION})} />);
    items.push(
      <TransitionSeries.Sequence key={`s${i}`} durationInFrames={s.durationInFrames}>
        <AbsoluteFill style={{background: '#000'}}>
          <Shot scene={s} />
          {/* soft bottom shade so captions read on bright scenes */}
          <AbsoluteFill style={{background: 'linear-gradient(to top, rgba(0,0,0,0.45) 0%, transparent 45%)'}} />
          {captions && s.words.length > 0 && <ShortsCaptions words={s.words} />}
          {s.audio && <Audio src={staticFile(s.audio)} />}
        </AbsoluteFill>
      </TransitionSeries.Sequence>,
    );
  });
  return (
    <AbsoluteFill style={{background: '#000'}}>
      <TransitionSeries>{items}</TransitionSeries>
      {music && <Audio src={staticFile(music)} volume={musicVolume} loop />}
    </AbsoluteFill>
  );
};
