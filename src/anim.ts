import {interpolate, spring} from 'remotion';

export const pop = (frame: number, fps: number, delay = 0) =>
  spring({frame: frame - delay, fps, config: {damping: 14, stiffness: 120, mass: 0.7}});

export const fadeUp = (frame: number, fps: number, delay = 0) => {
  const p = pop(frame, fps, delay);
  return {opacity: Math.min(1, p * 1.2), transform: `translateY(${interpolate(p, [0, 1], [40, 0])}px)`};
};

/** Index of the word being spoken at time t (seconds), or -1 before the first word. */
export const activeWordIndex = (words: {start: number; end: number}[], t: number) => {
  let idx = -1;
  for (let i = 0; i < words.length; i++) {
    if (words[i].start <= t) idx = i;
    else break;
  }
  return idx;
};
