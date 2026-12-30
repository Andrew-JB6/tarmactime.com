"""Build an endless runway from the clip's own footage, so the lights keep receding at the same rate.

Every time a runway light has moved back by one gap, the row of lights looks the same again. So the
footage from one gap earlier can follow on from the clip's last frame. Each pass fades into the pass
before it while their lights are lined up.

The two rows of lights move at slightly different speeds in the footage, so each side has its own loop.
The middle has no lights, so it loops over the last moments only, when the wheels are well clear of it.

Usage: render-ground.py <frames-dir> <rife-v4-model-dir> <out.npz>
"""

import sys

import cv2
import numpy as np
from rife_ncnn_vulkan_python import Rife

from timeline import FPS, jet_source, source, stamps

frames_dir, model, out = sys.argv[1:4]
TOP = 560  # first row kept; everything below holds the runway
FADE = 0.3  # share of each pass spent fading into the next

MIDDLE = 959  # vanishing point

# Two neighbouring lights on each side, followed through the stills from FIRST to 62, and the mean
# height of the left pair.
LEFT_FIRST, RIGHT_FIRST = 46, 38
LEFT = (
    [118, 130.5, 139, 146.5, 158, 166, 172, 180, 189, 196, 202, 211, 217, 222, 230, 235, 241],
    [209, 220, 227, 233, 243, 249, 255, 261, 269, 274, 280, 287, 292, 296, 303, 308, 312],
)
RIGHT = (
    [
        1821,
        1814,
        1807,
        1797,
        1791,
        1784,
        1775,
        1769,
        1762.5,
        1754,
        1748,
        1742,
        1734,
        1729,
        1724,
        1718,
        1711,
        1706,
        1701,
        1694,
        1690,
        1685,
        1679,
        1674,
        1670,
    ],
    [
        1719,
        1714,
        1708,
        1700,
        1695,
        1689,
        1681,
        1676,
        1671,
        1664,
        1659,
        1654,
        1647,
        1643,
        1639,
        1634,
        1628,
        1624,
        1620,
        1614,
        1611,
        1607,
        1602,
        1598,
        1595,
    ],
)
HEIGHT = [733.5, 737.5, 740, 742.5, 747.5, 751.5, 755, 758.5, 765, 769.5, 773.5, 780.5, 784.5, 788.5, 794.5, 797.5, 801]
END = stamps[-1]
STEP = source[-1] - source[-2]  # source time per 60fps frame
height_fit = np.polyfit(stamps[LEFT_FIRST - 1 :], HEIGHT, 3)
height = lambda s: np.polyval(height_fit, s)
horizon_speed = float((height(END) - height(END - 3)) / 3 * STEP * FPS)


class Side:
    def __init__(self, lights, first, span):
        self.x0, self.x1 = span
        self.start = stamps[first - 1]
        # In perspective, 1 / (distance from the vanishing point) grows evenly with depth.
        a, b = (1 / np.abs(np.array(row) - MIDDLE) for row in lights)
        self.fit = np.polyfit(stamps[first - 1 :], (a + b) / 2 / np.mean(b - a), 2)
        self.final = self.phase(END)
        self.cycle = round(1 / ((self.final - self.phase(END - 3)) / 3 * STEP))
        self.grid = np.linspace(self.start - 4, END, 6000)

    def phase(self, s):
        return np.polyval(self.fit, s)

    def moment(self, p):
        return float(np.interp(p, self.phase(self.grid), self.grid))


class Middle:
    x0, x1 = 640, 1280
    span = 8.0  # source time per pass

    def __init__(self):
        self.final = END / self.span
        self.cycle = round(self.span / STEP)

    def phase(self, s):
        return s / self.span

    def moment(self, p):
        return p * self.span


rife = Rife(gpuid=-1, model=model, num_threads=4)
stills = {}


def still(i):
    if i not in stills:
        stills[i] = cv2.imread(f"{frames_dir}/f-{i + 1:03d}.webp")[TOP:].copy()
    return stills[i]


def runway(s, side):
    """One half of the runway at source moment s, shifted so its horizon sits where the last frame's does."""
    i = min(int(np.searchsorted(stamps, s, side="right")) - 1, 60)
    mix = float((s - stamps[i]) / (stamps[i + 1] - stamps[i]))
    a, b = (still(k)[:, side.x0 : side.x1].copy() for k in (i, i + 1))
    image = a if mix < 0.01 else b if mix > 0.99 else rife.process_cv2(a, b, mix)
    # The horizon was level before the tilt began.
    shift = np.float64([[1, 0, 0], [0, 1, height(END) - height(max(s, stamps[LEFT_FIRST - 1]))]])
    if s < stamps[LEFT_FIRST - 1]:
        shift[1, 2] += np.interp(s, EARLY_AT, EARLY_DY)
    return cv2.warpAffine(
        image.astype(np.float32) / 255,
        shift,
        image.shape[1::-1],
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_REPLICATE,
    )


# How far the horizon still had to drop at stills 38-46.
EARLY_AT = stamps[37:46]
EARLY_DY = [24.5, 22.5, 20.5, 17, 14.5, 11.5, 7.5, 4.5, 0]


def horizon_at(s):
    tilting = stamps[LEFT_FIRST - 1]
    return height(max(s, tilting)) - (np.interp(s, EARLY_AT, EARLY_DY) if s < tilting else 0)


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


rows = np.arange(TOP, 1080, dtype=np.float32)[:, None]


def matched(image, target, side):
    """Give image the target's broad brightness, so passes differ only in fine ripple.

    The middle, where the jet's own reflection lies, is matched closely; the lights only loosely.
    """
    below = np.repeat((rows > height(END) - 20).astype(np.float32), image.shape[1], 1)
    x = np.abs(np.arange(side.x0, side.x1) - MIDDLE)[None, :, None]
    middle = ease((330 - x) / 90)
    gains = []
    for sigma, limit in ((45, 2.5), (11, 5)):
        weight = cv2.GaussianBlur(below, (0, 0), sigma) + 1e-3
        level = lambda im: cv2.GaussianBlur(im.mean(2) * below, (0, 0), sigma) / weight + 0.006
        gains.append(np.clip(level(target) / level(image), 1 / limit, limit)[..., None])
    return image * (gains[0] * (1 - middle) + gains[1] * middle)


pack = lambda image: np.clip(image * 65535, 0, 65535).astype(np.uint16)
saved = {"top": TOP, "horizon": height(END), "horizon_speed": horizon_speed}
# Where the horizon sits in each frame of the master, and of the climb.
saved |= {"horizons": [horizon_at(s) for s in source], "climb_horizons": [horizon_at(s) for s in jet_source]}
parts = {
    "left": Side(LEFT, LEFT_FIRST, (0, 960)),
    "middle": Middle(),
    "right": Side(RIGHT, RIGHT_FIRST, (960, 1920)),
}
for name, side in parts.items():
    last = runway(END, side)
    loop = []
    for j in range(side.cycle):
        c = j / side.cycle
        image = matched(runway(side.moment(side.final - 1 + c), side), last, side)
        w = ease((c - (1 - FADE)) / FADE)
        if w > 0:
            image = image * (1 - w) + matched(runway(side.moment(side.final - 2 + c), side), last, side) * w
        loop.append(pack(image))
    # The master's last frames fade into the loop the same way, each at its own horizon.
    join_n, join_w, join_dy, join = [], [], [], []
    for n in range(len(source)):
        w = ease((side.phase(source[n]) - (side.final - FADE)) / FADE) if source[n] > END - 12 else 0
        if w > 0:
            here = runway(source[n], side)
            earlier = matched(runway(side.moment(side.phase(source[n]) - 1), side), here, side)
            join_n.append(n), join_w.append(w), join_dy.append(height(END) - height(source[n])), join.append(
                pack(earlier)
            )
    print(f"{name}: {side.cycle} frames per pass, from {side.moment(side.final - 1 - FADE):.1f}, {len(join)} joined")
    saved |= {
        f"{name}_x0": side.x0,
        f"{name}_loop": np.stack(loop),
        f"{name}_n": join_n,
        f"{name}_w": join_w,
        f"{name}_dy": join_dy,
        f"{name}_join": np.stack(join),
    }
print(f"horizon {height(END):.1f}, tilting {horizon_speed:.1f}px/s")
np.savez(out, **saved)
