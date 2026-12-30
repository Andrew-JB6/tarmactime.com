"""Render the homepage takeoff as an evenly timed 60fps lossless master.

The 62 source stills were exported with every third or fourth source frame
dropped, so playing them back one by one stutters. This gives those longer gaps
their real duration, retimes the clip so the jet rolls from a standstill, and
fills in the in-between frames with RIFE.

Usage: render-master.py <frames-dir> <rife-v4-model-dir> <out.mkv> [part parts]
       render-master.py <frames-dir> <rife-v4-model-dir> <climb.mkv> climb
"climb" renders the frames after liftoff on the jet's own, quicker clock (see timeline.py).
Needs: ffmpeg, opencv-python-headless, rife-ncnn-vulkan-python-tntwise, and the
models from https://github.com/nihui/rife-ncnn-vulkan.
"""

import subprocess
import sys

import cv2
import numpy as np
from rife_ncnn_vulkan_python import Rife

from timeline import FPS, jet_source, source, stamps

frames_dir, model, out = sys.argv[1:4]
climb = sys.argv[4:] == ["climb"]
moments = jet_source if climb else source
part, parts = (int(sys.argv[4]), int(sys.argv[5])) if len(sys.argv) > 5 else (0, 1)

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
    [
        "ffmpeg",
        "-v",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr48le",
        "-s",
        f"{width}x{height}",
        "-r",
        str(FPS),
        "-i",
        "-",
        "-c:v",
        "ffv1",
        "-pix_fmt",
        "gbrp16le",
        out,
    ],
    stdin=subprocess.PIPE,
)
lo, hi = len(moments) * part // parts, len(moments) * (part + 1) // parts
for n in range(lo, hi):
    i = min(int(np.searchsorted(stamps, moments[n], side="right")) - 1, 60)
    mix = float((moments[n] - stamps[i]) / (stamps[i + 1] - stamps[i]))
    if mix < 0.01:
        image = frame(i)
    elif mix > 0.99:
        image = frame(i + 1)
    else:
        image = rife.process_cv2(frame(i), frame(i + 1), mix)
    image = image.astype(np.uint16) * 257
    encoder.stdin.write(image.tobytes())
encoder.stdin.close()
sys.exit(encoder.wait())
