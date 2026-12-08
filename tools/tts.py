"""Generate voiceover for each scene with Microsoft Edge TTS (free, no API key).

Usage: python tools/tts.py jobs.json result.json
jobs.json   = {"voice": "...", "rate": "+0%", "pitch": "+0Hz", "jobs": [{"text": "...", "out": "path.mp3"}]}
result.json = [{"duration": seconds, "words": [{"text", "start", "end"}]}]   (one per job)
"""

import asyncio
import json
import sys

import edge_tts
from mutagen.mp3 import MP3


async def synth(text: str, out: str, voice: str, rate: str, pitch: str) -> dict:
    comm = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, boundary="WordBoundary")
    words = []
    with open(out, "wb") as f:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start = chunk["offset"] / 1e7  # 100-ns ticks -> seconds
                words.append({"text": chunk["text"], "start": start, "end": start + chunk["duration"] / 1e7})
    return {"duration": MP3(out).info.length, "words": words}


async def main() -> None:
    with open(sys.argv[1], encoding="utf-8") as f:
        spec = json.load(f)
    sem = asyncio.Semaphore(4)

    async def run(job: dict) -> dict:
        async with sem:
            for attempt in range(3):
                try:
                    return await synth(job["text"], job["out"], spec["voice"], spec["rate"], spec["pitch"])
                except Exception as e:  # network hiccups are common; retry
                    if attempt == 2:
                        raise
                    print(f"  retrying TTS ({e})", file=sys.stderr)
                    await asyncio.sleep(2)

    results = await asyncio.gather(*(run(j) for j in spec["jobs"]))
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        json.dump(results, f)


if __name__ == "__main__":
    asyncio.run(main())
