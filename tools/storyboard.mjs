/** Storyboard: one still per scene (bundled once, so it takes seconds rather than a full render). */
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition} from '@remotion/renderer';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from './media.mjs';

const TRANSITION = 12; // must match TRANSITION_FRAMES in src/Main.tsx

export const makeStoryboard = async (propsFile, outDir, onProgress) => {
  const props = JSON.parse(fs.readFileSync(propsFile, 'utf8'));
  fs.rmSync(outDir, {recursive: true, force: true});
  fs.mkdirSync(outDir, {recursive: true});
  onProgress?.(5, 'Bundling');
  const serveUrl = await bundle({entryPoint: path.join(ROOT, 'src', 'index.ts'), publicDir: path.join(ROOT, 'public')});
  const composition = await selectComposition({serveUrl, id: 'Main', inputProps: props});
  const frames = [];
  let start = 0;
  props.scenes.forEach((s, i) => {
    // pick a moment after the entrance animations have settled
    const at = Math.min(s.durationInFrames - 1, Math.max(Math.round(s.durationInFrames * 0.65), 45));
    frames.push({index: i, frame: start + at, start, duration: s.durationInFrames});
    start += s.durationInFrames - TRANSITION;
  });
  const scale = composition.width > composition.height ? 0.3 : 0.25;
  for (const f of frames) {
    const file = `scene-${f.index}.jpg`;
    await renderStill({composition, serveUrl, frame: f.frame, output: path.join(outDir, file), inputProps: props, imageFormat: 'jpeg', jpegQuality: 80, scale});
    f.file = file;
    onProgress?.(10 + (85 * (f.index + 1)) / frames.length, `Drawing scene ${f.index + 1}/${frames.length}`);
  }
  const fps = props.fps;
  const board = frames.map((f) => {
    const s = props.scenes[f.index];
    return {
      index: f.index,
      file: f.file,
      type: s.type,
      headline: s.headline,
      narration: s.narration,
      startSec: +(f.start / fps).toFixed(1),
      seconds: +(f.duration / fps).toFixed(1),
    };
  });
  fs.writeFileSync(path.join(outDir, 'board.json'), JSON.stringify({format: props.format, scenes: board}, null, 2));
  return board;
};
