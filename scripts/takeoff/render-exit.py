"""Finish the takeoff: the jet keeps climbing out of shot while the camera keeps tracking back.

The camera never zooms. The runway comes from render-ground.py, so its lights recede at the same
rate from the first frame to the last. From liftoff the jet runs on its own quicker clock (timeline.py),
so it gathers pace in one smooth sweep from the runway to the top of the frame.

Usage: render-exit.py <wide|tall> <master.mkv> <climb.mkv> <matte.png> <plate.npy> <ground.npz> <out.mkv>
Both shapes write the whole clip. "tall" is for upright screens: the 16:9 scene feathered into the
page black, with open sky above it for the jet to climb through.
"""

import subprocess
import sys

import cv2
import numpy as np

from timeline import CLIMB, CLIMB_FRAMES, FPS, LIFTOFF, SPEED

shape, master, climb, matte_png, plate_npy, ground_npz, out = sys.argv[1:8]
tall = shape == "tall"
W, H = 1920, 1080
# Times and speeds below are at the natural rate; SPEED is applied to the clock.
SECONDS = 2.05 if tall else 1.75
# The jet's speed away from the horizon at the end of the footage, so the hand-off has no visible join.
RISE, GROW = 143.0, 0.05
RISE_MORE, GROW_MORE, POWER = (152.0, 0.017, 2.4) if tall else (75.0, 0.025, 2.2)
TILT_SETTLE = 0.6 if tall else 1.1  # seconds for the upward tilt to ease off
CENTER = (959.0, 500.0)
BLUR_STEPS = 16
PAGE = 11 / 255  # #0b0b0b

ground = np.load(ground_npz)
top_row = int(ground["top"])
sides = {
    name: {k: ground[f"{name}_{k}"] for k in ("x0", "loop", "n", "w", "dy", "join")}
    for name in ("left", "middle", "right")
}
horizon, horizon_speed = float(ground["horizon"]), float(ground["horizon_speed"]) / SPEED
alpha = cv2.imread(matte_png, 0).astype(np.float32)[..., None] / 255
plate = np.load(plate_npy).astype(np.float32)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


# Runway below, sky above, meeting just over the row of lights, and lower in the middle where the
# wheels are close to the ground.
middle = ease((235 - np.abs(xx - CENTER[0])) / 50)[..., None]
ground_mask = ease((yy[..., None] - (horizon - 32 + 14 * middle)) / 14)
under_jet = (np.exp(-(((xx - CENTER[0]) / 330) ** 2)) * ease((yy - horizon - 8) / 40))[..., None]
# Smear the lights' own glow out of the sky just above them; the runway footage brings its own.
smear = cv2.GaussianBlur(plate, (0, 0), sigmaX=70, sigmaY=3)
near = ease((yy - (horizon - 80)) / 40)[..., None]
sky = plate * (1 - near) + smear * near
clear = cv2.GaussianBlur(cv2.GaussianBlur(sky, (0, 0), 60), (0, 0), sigmaX=420, sigmaY=20)

out_w = 1080 if tall else W
scene_h = 608 if tall else H
out_h = 1796 if tall else H
scale = out_w / W
top = out_h - scene_h


# The two rows of lights and the middle each loop on their own.
part_mask = {
    "left": (xx < 960)[..., None] * (1 - middle),
    "middle": middle,
    "right": (xx >= 960)[..., None] * (1 - middle),
}


def full(side, image16):
    canvas = np.zeros((H, W, 3), np.float32)
    x0 = int(side["x0"])
    canvas[top_row:, x0 : x0 + image16.shape[1]] = image16.astype(np.float32) / 65535
    return canvas


def move(image, dy):
    return cv2.warpAffine(
        image, np.float64([[1, 0, 0], [0, 1, dy]]), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )


def tilt(t):
    return horizon_speed * TILT_SETTLE * (1 - np.exp(-t / TILT_SETTLE))


horizons = ground["horizons"]
end = len(horizons) - 1  # the master's last frame


def drop(n):
    """How far the horizon has moved from where it is on the master's last frame."""
    return float(horizons[n]) - horizon if n <= end else tilt((n - end) / FPS * SPEED)


def joined(n, image):
    """A frame of the master with the endless runway faded in over its last moments."""
    for name, side in sides.items():
        for k in np.flatnonzero(side["n"] == n):
            dy = -float(side["dy"][k])
            w = move((ground_mask * part_mask[name]).astype(np.float32), dy)[..., None] * side["w"][k]
            image = image * (1 - w) + move(full(side, side["join"][k]), dy) * w
    return image


def runway(n):
    if n <= end:
        return runways[n]
    n -= end
    return move(
        sum(full(s, s["loop"][n % len(s["loop"])]) * part_mask[name] for name, s in sides.items()), drop(n + end)
    )


def over_runway(n, above, shade=0):
    """Put the sky, and anything in it, over the runway of output frame n."""
    mask = move(ground_mask.astype(np.float32), drop(n))[..., None]
    dark = move(under_jet.astype(np.float32), drop(n))[..., None] * shade
    return above * (1 - mask) + runway(n) * (1 - dark) * mask


def scene(n, t):
    settle = 1 - np.exp(-((t / 0.9) ** 2))
    # Mist drifts back with the runway and disperses once the jet stops feeding it.
    back = 1 - 0.07 * t * ease(t / 1.2)
    m = np.float64([[back, 0, CENTER[0] * (1 - back)], [0, back, horizon * (1 - back)]])
    mist = cv2.warpAffine(
        sky * (1 - settle) + clear * 0.8 * settle, m, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101
    )
    return over_runway(n, move(mist, drop(n)), 0.55 * settle)


def jet_matrix(t):
    drop_now = np.interp(handoff + t / SPEED * FPS, np.arange(len(drops)), drops)
    t = CLIMB * t
    s = np.exp(GROW * t + GROW_MORE * t**POWER)
    y = CENTER[1] - RISE * t - RISE_MORE * t**POWER + drop_now
    return np.float64(
        [
            [s * scale, 0, (CENTER[0] - s * CENTER[0]) * scale],
            [0, s * scale, (y - s * CENTER[1]) * scale + top],
        ]
    )


def place_scene(image):
    if not tall:
        return image
    image = cv2.resize(image, (out_w, scene_h), interpolation=cv2.INTER_AREA)
    v = (np.arange(scene_h, dtype=np.float32) + 0.5) / scene_h
    fade = (ease(v / 0.16) * ease((1 - v) / 0.2))[:, None, None]
    canvas = np.full((out_h, out_w, 3), PAGE, np.float32)
    canvas[top:] = np.maximum(image * fade, PAGE)
    return canvas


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
        f"{out_w}x{out_h}",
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
write = lambda image: encoder.stdin.write((np.clip(image, 0, 1) * 65535 + 0.5).astype(np.uint16).tobytes())


def read(path):
    reader = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "bgr48le", "-"], stdout=subprocess.PIPE
    )
    while len(raw := reader.stdout.read(W * H * 6)) == W * H * 6:
        yield np.frombuffer(raw, np.uint16).reshape(H, W, 3).astype(np.float32) / 65535


handoff = LIFTOFF + CLIMB_FRAMES  # last output frame that shows the jet from the footage
frames = round(SECONDS / SPEED * FPS)
drops = [drop(n) for n in range(handoff + frames + 3)]
runways = {}
for n, image in enumerate(read(master)):
    if n <= LIFTOFF:
        write(place_scene(image))
    else:
        runways[n] = joined(n, image)

for k, last in enumerate(read(climb)):
    n = LIFTOFF + 1 + k
    write(place_scene(over_runway(n, move(last, drops[n] - (float(ground["climb_horizons"][k]) - horizon)))))

jet = np.dstack([last * alpha, alpha])
for n in range(1, frames + 1):
    t = n / FPS * SPEED
    frame = place_scene(scene(handoff + n, t))
    # Half-frame shutter, eased in so the first exit frame matches the sharp last one.
    shutter = 0.5 / FPS * SPEED * min(t / 0.5, 1)
    layer = np.zeros((out_h, out_w, 4), np.float32)
    for k in range(BLUR_STEPS):
        m = jet_matrix(max(0, t + shutter * ((k + 0.5) / BLUR_STEPS - 0.5)))
        layer += cv2.warpAffine(jet, m, (out_w, out_h), flags=cv2.INTER_AREA if m[0, 0] < 0.7 else cv2.INTER_CUBIC)
    layer = np.clip(layer / BLUR_STEPS, 0, 1)
    write(frame * (1 - layer[..., 3:]) + layer[..., :3])
encoder.stdin.close()
sys.exit(encoder.wait())
