export type Word = {text: string; start: number; end: number};

export type SceneType = 'title' | 'text' | 'bullets' | 'stat' | 'quote' | 'code' | 'words';

export type Scene = {
  type: SceneType;
  headline: string;
  sub: string;
  bullets: string[];
  code: string;
  narration: string;
  audio: string | null; // path relative to /public
  words: Word[]; // seconds, relative to scene start
  durationInFrames: number;
};

export type VideoProps = {
  title: string;
  format: 'landscape' | 'portrait' | 'square';
  theme: string;
  captions: boolean;
  music: string | null; // file in public/music
  musicVolume: number;
  sfx?: boolean; // whoosh on scene changes (default on)
  fps: number;
  scenes: Scene[];
};
