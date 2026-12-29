"""Continue the takeoff from the master's last frame: the jet climbs over the camera and out of shot.

Usage: render-exit.py <wide|tall> <last-frame-16bit.png> <matte.png> <plate.npy> <master.mkv> <out.mkv>
"wide" writes only the exit, to append to the master. "tall" writes the whole clip for upright
screens: the 16:9 scene feathered into the page black, with open sky above it for the jet to climb through.
"""
import subprocess
import sys

import cv2
import numpy as np

shape, last_png, matte_png, plate_npy, master, out = sys.argv[1:7]
tall = shape == "tall"
FPS = 60
W, H = 1920, 1080
SECONDS = 2.7 if tall else 2.2
# The jet's speed on the master's last frame, so the hand-off has no visible join.
RISE, GROW = 156.0, 0.064
RISE_MORE, GROW_MORE, POWER = (374.0, 0.095, 2.6) if tall else (190.0, 0.174, 2.6)
CENTER = (958.5, 480.0)
HORIZON = 795.0
FLOW = 0.10  # how fast the runway keeps streaming past, per second
BLUR_STEPS = 8
PAGE = 11 / 255  # #0b0b0b
SKY = 1.1  # open sky above the scene, in scene widths

last = cv2.imread(last_png, -1).astype(np.float32) / 65535
alpha = cv2.imread(matte_png, 0).astype(np.float32)[..., None] / 255
jet = np.dstack([last * alpha, alpha])
plate = np.load(plate_npy).astype(np.float32)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

scale = 1080 / W if tall else 1.0
out_w = 1080 if tall else W
scene_h = 608 if tall else H
out_h = 1796 if tall else H
top = out_h - scene_h

sky = np.clip((HORIZON - 5 - yy) / 60, 0, 1)[..., None]
water = np.clip((yy - HORIZON - 8) / 40, 0, 1)
thin = cv2.GaussianBlur(plate, (0, 0), 45)
base_sky = np.minimum(thin, 0.5 * thin + 0.03)
under_jet = (np.exp(-(((xx - CENTER[0]) / 330) ** 2)) * water)[..., None]


def runway(t):
    settle = 1 - np.exp(-((t / 0.9) ** 2))
    # Mist thins out and drops once the jet stops feeding it.
    image = plate * (1 - sky * settle * 0.85) + base_sky * sky * settle * 0.85
    image = image * (1 - 0.6 * under_jet * settle)
    zoom = 1 + FLOW * t
    ripple = min(t / 0.4, 1) * water
    mx = (xx - CENTER[0]) / zoom + CENTER[0] + ripple * 1.6 * np.sin(yy / 5.0 + t * 11)
    my = (yy - HORIZON) / zoom + HORIZON + ripple * 1.0 * np.sin(yy / 9.0 - t * 14)
    return cv2.remap(image, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def jet_matrix(t):
    s = np.exp(GROW * t + GROW_MORE * t**POWER)
    y = CENTER[1] - RISE * t - RISE_MORE * t**POWER
    return np.float64([
        [s * scale, 0, (CENTER[0] - s * CENTER[0]) * scale],
        [0, s * scale, (y - s * CENTER[1]) * scale + top],
    ])


def place_scene(image):
    if not tall:
        return image
    image = cv2.resize(image, (out_w, scene_h), interpolation=cv2.INTER_AREA)
    v = (np.arange(scene_h, dtype=np.float32) + 0.5) / scene_h
    smooth = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
    fade = (smooth(v / 0.16) * smooth((1 - v) / 0.24))[:, None, None]
    canvas = np.full((out_h, out_w, 3), PAGE, np.float32)
    canvas[top:] = np.maximum(image * fade, PAGE)
    return canvas


encoder = subprocess.Popen(
    ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr48le", "-s", f"{out_w}x{out_h}",
     "-r", str(FPS), "-i", "-", "-c:v", "ffv1", "-pix_fmt", "gbrp16le", out],
    stdin=subprocess.PIPE,
)
write = lambda image: encoder.stdin.write((np.clip(image, 0, 1) * 65535 + 0.5).astype(np.uint16).tobytes())

if tall:
    reader = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-i", master, "-f", "rawvideo", "-pix_fmt", "bgr48le", "-"], stdout=subprocess.PIPE
    )
    while len(raw := reader.stdout.read(W * H * 6)) == W * H * 6:
        write(place_scene(np.frombuffer(raw, np.uint16).reshape(H, W, 3).astype(np.float32) / 65535))

for n in range(1, round(SECONDS * FPS) + 1):
    t = n / FPS
    frame = place_scene(runway(t))
    # Half-frame shutter, eased in so the first exit frame matches the sharp last one.
    shutter = 0.5 / FPS * min(t / 0.5, 1)
    layer = np.zeros((out_h, out_w, 4), np.float32)
    for k in range(BLUR_STEPS):
        m = jet_matrix(max(0, t + shutter * ((k + 0.5) / BLUR_STEPS - 0.5)))
        layer += cv2.warpAffine(jet, m, (out_w, out_h), flags=cv2.INTER_AREA if m[0, 0] < 0.7 else cv2.INTER_CUBIC)
    layer = np.clip(layer / BLUR_STEPS, 0, 1)
    write(frame * (1 - layer[..., 3:]) + layer[..., :3])
encoder.stdin.close()
sys.exit(encoder.wait())
