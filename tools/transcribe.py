"""Word-level transcription with faster-whisper (free, runs locally on CPU).

Usage: python tools/transcribe.py <media file> <out.json> [language|auto] [model size]
Output: {"language", "duration", "segments": [{"start","end","text","words":[{"text","start","end"}]}]}
Prints "PROGRESS <0-100>" lines so the UI can show progress.
"""
import json
import os
import sys
import warnings

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
warnings.filterwarnings("ignore")

from faster_whisper import WhisperModel

src, out = sys.argv[1], sys.argv[2]
lang = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != "auto" else None
size = sys.argv[4] if len(sys.argv) > 4 else "small"

print(f"Loading Whisper '{size}' model (first time downloads it)...", flush=True)
model = WhisperModel(size, device="cpu", compute_type="int8")
segments, info = model.transcribe(
    src,
    language=lang,
    word_timestamps=True,
    vad_filter=True,
    vad_parameters={"min_silence_duration_ms": 400},
    beam_size=5,
)
print(f"Language: {info.language} ({info.language_probability:.0%}), audio {info.duration:.1f}s", flush=True)

result = {"language": info.language, "duration": info.duration, "segments": []}
for seg in segments:
    words = [{"text": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)} for w in (seg.words or []) if w.word.strip()]
    result["segments"].append({"start": round(seg.start, 3), "end": round(seg.end, 3), "text": seg.text.strip(), "words": words})
    if info.duration:
        print(f"PROGRESS {min(99, int(100 * seg.end / info.duration))}", flush=True)

with open(out, "w", encoding="utf-8") as f:
    json.dump(result, f, ensure_ascii=False, indent=1)
print("PROGRESS 100", flush=True)
