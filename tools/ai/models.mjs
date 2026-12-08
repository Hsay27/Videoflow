/**
 * Model registry for the AI Animated style. Add or swap models here; the UI reads this list.
 * Prices are USD from fal.ai model pages (Nov 2026) and are estimates — fal bills the real amount.
 */

export const STYLE =
  '3D Pixar-style animated film still, stylized characters with big expressive eyes and appealing proportions, ' +
  'glossy subsurface-scattered materials, cinematic lighting, soft global illumination, volumetric light, ' +
  'shallow depth of field, richly detailed realistic environment, high-end feature animation render quality';

export const LLM_MODELS = [
  {id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5 (best)'},
  {id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5 (fast, cheapest)'},
  {id: 'google/gemini-3.8-flash', label: 'Gemini 3.8 Flash'},
];

export const IMAGE_MODELS = {
  'nano-banana-2': {
    label: 'Nano Banana 2 — best character consistency',
    price: 0.08,
    textToImage: 'fal-ai/nano-banana-2',
    edit: 'fal-ai/nano-banana-2/edit',
    // aspect: '9:16' | '3:4'
    input: ({prompt, refs, aspect, seed}) => ({
      prompt,
      ...(refs.length ? {image_urls: refs} : {}),
      aspect_ratio: aspect,
      resolution: '1K',
      output_format: 'jpeg',
      num_images: 1,
      seed,
    }),
  },
  'seedream-4.5': {
    label: 'Seedream 4.5 — cheaper',
    price: 0.04,
    textToImage: 'fal-ai/bytedance/seedream/v4.5/text-to-image',
    edit: 'fal-ai/bytedance/seedream/v4.5/edit',
    input: ({prompt, refs, aspect, seed}) => ({
      prompt,
      ...(refs.length ? {image_urls: refs} : {}),
      image_size: aspect === '9:16' ? 'portrait_16_9' : 'portrait_4_3',
      num_images: 1,
      seed,
    }),
  },
};

const pick = (allowed, seconds) => allowed.find((d) => d >= seconds) ?? allowed[allowed.length - 1];
const range = (a, b) => Array.from({length: b - a + 1}, (_, i) => a + i);

export const VIDEO_MODELS = {
  'seedance-pro-fast': {
    label: 'Seedance 1.0 Pro Fast 720p — cheap, flexible length',
    endpoint: 'fal-ai/bytedance/seedance/v1/pro/fast/image-to-video',
    durations: range(2, 12),
    // 1M video tokens = $1; tokens = w*h*fps*sec/1024 → 720x1280@24fps ≈ $0.0216/s
    pricePerSecond: (720 * 1280 * 24) / 1024 / 1e6,
    input: ({prompt, image, duration, seed}) => ({
      prompt,
      image_url: image,
      duration: String(duration),
      resolution: '720p',
      aspect_ratio: '9:16',
      camera_fixed: false,
      seed,
    }),
  },
  'kling-3-pro': {
    label: 'Kling 3 Pro — best motion & emotion',
    endpoint: 'fal-ai/kling-video/v3/pro/image-to-video',
    durations: range(3, 15),
    pricePerSecond: 0.112,
    input: ({prompt, image, duration}) => ({
      prompt,
      start_image_url: image,
      duration: String(duration),
      generate_audio: false,
      negative_prompt: 'blur, distort, low quality, text, watermark, extra limbs',
    }),
  },
  'kling-2.6-pro': {
    label: 'Kling 2.6 Pro — 5s or 10s clips',
    endpoint: 'fal-ai/kling-video/v2.6/pro/image-to-video',
    durations: [5, 10],
    pricePerSecond: 0.07,
    input: ({prompt, image, duration}) => ({
      prompt,
      start_image_url: image,
      duration: String(duration),
      generate_audio: false,
      negative_prompt: 'blur, distort, low quality, text, watermark',
    }),
  },
  'hailuo-02': {
    label: 'Hailuo 02 768p — 6s or 10s clips',
    endpoint: 'fal-ai/minimax/hailuo-02/standard/image-to-video',
    durations: [6, 10],
    pricePerSecond: 0.045,
    input: ({prompt, image, duration}) => ({
      prompt,
      image_url: image,
      duration: String(duration),
      resolution: '768P',
      prompt_optimizer: true,
    }),
  },
};

/** Clip length a model will generate for a scene that must cover `seconds`. */
export const clipDuration = (modelKey, seconds) => pick(VIDEO_MODELS[modelKey].durations, Math.ceil(seconds));

export const DEFAULT_SETTINGS = {
  llm: LLM_MODELS[0].id,
  imageModel: 'nano-banana-2',
  videoModel: 'seedance-pro-fast',
  voice: 'en-US-AvaMultilingualNeural',
  rate: '+0%',
  captions: true,
  music: '',
  musicVolume: 0.12,
};
