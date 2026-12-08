"""Person cutout for Talking Head mode (free, on the CPU): video -> grayscale matte video.

Uses Google's MediaPipe selfie segmenter (tools/models/selfie_segmenter.tflite, Apache 2.0).
The matte is smoothed over time (no flicker) and feathered at the edges (no hard cut-out look).

    python tools/segment.py <in.mp4> <matte.mp4> <ffmpeg>
Prints "PROGRESS <0-100>" lines.
"""
import os
import subprocess
import sys

import cv2
import mediapipe as mp
import numpy as np

MODEL = os.path.join(os.path.dirname(__file__), "models", "selfie_segmenter.tflite")


def main(src, out, ffmpeg):
    cap = cv2.VideoCapture(src)
    if not cap.isOpened():
        sys.exit(f"Cannot open {src}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1

    enc = subprocess.Popen(
        [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}",
         "-r", f"{fps}", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", out],
        stdin=subprocess.PIPE,
    )
    opts = mp.tasks.vision.ImageSegmenterOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=MODEL),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        output_confidence_masks=True,
    )
    prev = None
    feather = max(3, int(round(min(w, h) / 180)) * 2 + 1)  # odd kernel, ~6 px at 1080p
    with mp.tasks.vision.ImageSegmenter.create_from_options(opts) as seg:
        i = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            res = seg.segment_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(i * 1000 / fps))
            m = res.confidence_masks[0].numpy_view().astype(np.float32)
            if m.ndim == 3:
                m = m[..., 0]
            if m.shape != (h, w):
                m = cv2.resize(m, (w, h), interpolation=cv2.INTER_LINEAR)
            # temporal smoothing: fast when the person moves, steady when still
            if prev is not None:
                diff = np.abs(m - prev)
                a = np.clip(0.45 + diff * 1.5, 0.45, 1.0)
                m = prev + (m - prev) * a
            prev = m
            # tighten the soft probabilities into a clean edge, then feather it
            hard = np.clip((m - 0.35) / 0.3, 0, 1)
            hard = cv2.GaussianBlur(hard, (feather, feather), 0)
            enc.stdin.write((hard * 255).astype(np.uint8).tobytes())
            i += 1
            if i % 15 == 0:
                print(f"PROGRESS {min(99, int(i * 100 / total))}", flush=True)
    cap.release()
    enc.stdin.close()
    if enc.wait() != 0:
        sys.exit("ffmpeg failed while writing the matte")
    print("PROGRESS 100", flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:4])
