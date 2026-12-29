"""Render the homepage takeoff as an evenly timed 60fps lossless master.

The 62 source stills were exported with every third or fourth source frame
dropped, so playing them back one by one stutters. This gives those longer gaps
their real duration, retimes the clip so the jet rolls from a standstill, and
fills in the in-between frames with RIFE.

Usage: render-master.py <frames-dir> <rife-v4-model-dir> <out.mkv> [part parts]
Needs: ffmpeg, opencv-python-headless, rife-ncnn-vulkan-python-tntwise, and the
models from https://github.com/nihui/rife-ncnn-vulkan.
"""
import subprocess
import sys

import cv2
import numpy as np
from rife_ncnn_vulkan_python import Rife

FPS = 60
SECONDS = 3.6
RAMP = 1.3  # seconds from standstill to full speed
# Steps (1-based: from frame n to n + 1) that skip source time, and by how much.
LONG_STEPS = {3, 6, 9, 12, 15, 19, 22, 25, 28, 31, 34, 37, 40, 43, 46, 49, 53, 56, 59}
LONG = 1.6
PUSH_START = 1.5  # seconds; slow push-in as the jet rotates
PUSH = 0.06
HORIZON = (0.5, 424 / 576)

frames_dir, model, out = sys.argv[1:4]
part, parts = (int(sys.argv[4]), int(sys.argv[5])) if len(sys.argv) > 5 else (0, 1)

stamps = np.concatenate([[0], np.cumsum([LONG if n in LONG_STEPS else 1 for n in range(1, 62)])])
total = round(FPS * SECONDS)
t = np.arange(total) / FPS
end = t[-1]


def travel(x):
    # Integral of a smoothstep speed ramp: no jump in speed or acceleration.
    r = np.minimum(x / RAMP, 1)
    return RAMP * (r**3 - r**4 / 2) + np.maximum(x - RAMP, 0)


source = travel(t) / travel(np.array([end]))[0] * stamps[-1]
push = np.clip((t - PUSH_START) / (end - PUSH_START), 0, 1) ** 2

cache = {}


def frame(i):
    if i not in cache:
        cache[i] = cv2.imread(f"{frames_dir}/f-{i + 1:03d}.webp")
        for old in [k for k in cache if k < i - 2]:
            del cache[old]
    return cache[i]


rife = Rife(gpuid=-1, model=model, num_threads=2)
height, width = frame(0).shape[:2]
encoder = subprocess.Popen(
    ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr48le", "-s", f"{width}x{height}",
     "-r", str(FPS), "-i", "-", "-c:v", "ffv1", "-pix_fmt", "gbrp16le", out],
    stdin=subprocess.PIPE,
)
lo, hi = total * part // parts, total * (part + 1) // parts
for n in range(lo, hi):
    i = min(int(np.searchsorted(stamps, source[n], side="right")) - 1, 60)
    mix = float((source[n] - stamps[i]) / (stamps[i + 1] - stamps[i]))
    if mix < 0.01:
        image = frame(i)
    elif mix > 0.99:
        image = frame(i + 1)
    else:
        image = rife.process_cv2(frame(i), frame(i + 1), mix)
    image = image.astype(np.uint16) * 257
    zoom = 1 + PUSH * push[n]
    if zoom > 1:
        cx, cy = HORIZON[0] * width, HORIZON[1] * height
        matrix = np.float64([[zoom, 0, cx * (1 - zoom)], [0, zoom, cy * (1 - zoom)]])
        image = cv2.warpAffine(image, matrix, (width, height), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    encoder.stdin.write(image.tobytes())
encoder.stdin.close()
sys.exit(encoder.wait())
