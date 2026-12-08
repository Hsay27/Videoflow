import {loadFont as loadInter} from '@remotion/google-fonts/Inter';
import {loadFont as loadMono} from '@remotion/google-fonts/JetBrainsMono';
import {useVideoConfig} from 'remotion';

export const sans = loadInter('normal', {weights: ['400', '600', '800'], subsets: ['latin']}).fontFamily;
export const mono = loadMono('normal', {weights: ['400', '700'], subsets: ['latin']}).fontFamily;

export type Theme = {
  bg1: string;
  bg2: string;
  accent: string;
  accent2: string;
  text: string;
  muted: string;
  panel: string;
};

export const themes: Record<string, Theme> = {
  midnight: {bg1: '#070b1a', bg2: '#1a1d4d', accent: '#7c5cff', accent2: '#22d3ee', text: '#f5f7ff', muted: '#a3acc9', panel: 'rgba(255,255,255,0.06)'},
  sunset: {bg1: '#1a0b1e', bg2: '#521736', accent: '#ff7a59', accent2: '#ffd166', text: '#fff7f0', muted: '#e6c3cc', panel: 'rgba(255,255,255,0.07)'},
  forest: {bg1: '#04140f', bg2: '#0f3b2e', accent: '#34d399', accent2: '#facc15', text: '#f0fdf4', muted: '#a7c4b5', panel: 'rgba(255,255,255,0.06)'},
  paper: {bg1: '#f7f4ec', bg2: '#e8e1cf', accent: '#e4572e', accent2: '#2e86ab', text: '#1d1d1f', muted: '#5f5b53', panel: 'rgba(0,0,0,0.05)'},
  mono: {bg1: '#0a0a0a', bg2: '#262626', accent: '#ffffff', accent2: '#a3a3a3', text: '#fafafa', muted: '#a3a3a3', panel: 'rgba(255,255,255,0.06)'},
};

export const getTheme = (name: string): Theme => themes[name] ?? themes.midnight;

/** Size unit: 1u = 1px on a 1080px short side. Keeps layouts identical across 16:9, 9:16 and 1:1. */
export const useUnit = () => {
  const {width, height} = useVideoConfig();
  return {u: Math.min(width, height) / 1080, portrait: height > width, width, height};
};
