"""Cut the jet out of the master's last frame and rebuild the runway behind it.

Usage: cut-jet.py <last-frame-16bit.png> <matte.png> <plate.npy>
The outline below is hand-traced for this one frame, on a view 6% larger than the frame itself.
"""

import sys

import cv2
import numpy as np

im = cv2.imread(sys.argv[1], -1).astype(np.float32) / 65535
H, W = im.shape[:2]
g = (np.clip(im**0.45 * 1.3, 0, 1) * 255).astype(np.uint8)
CX = 958.5
polys = [
    [
        (958, 77),
        (930, 79),
        (908, 87),
        (893, 101),
        (881, 122),
        (870, 150),
        (863, 190),
        (861, 230),
        (862, 266),
        (867, 300),
        (872, 340),
        (862, 365),
        (845, 376),
        (770, 384),
        (500, 397),
        (249, 405),
        (249, 411),
        (428, 427),
        (428, 440),
        (600, 461),
        (765, 478),
        (776, 470),
        (800, 448),
        (862, 440),
        (866, 458),
        (885, 474),
        (935, 478),
        (957, 491),
    ],
    [(868, 265), (721, 290), (721, 298), (868, 291)],
    [(219, 339), (225, 339), (250, 405), (249, 411), (238, 410)],
    [(765, 476), (778, 462), (808, 444), (812, 449), (784, 478), (745, 503), (738, 498)],
    [(810, 440), (832, 440), (832, 494), (812, 494)],
    [
        (796, 492),
        (819, 490),
        (846, 490),
        (848, 498),
        (847, 540),
        (842, 545),
        (824, 544),
        (821, 520),
        (819, 544),
        (801, 545),
        (796, 538),
    ],
    [(848, 335), (872, 345), (872, 372), (845, 372)],
]
m = np.zeros((H, W), np.uint8)


def at(x, y):
    # From the traced view to the frame.
    return round((x - 960) / 1.06 + 960), round((y + 150 - 795) / 1.06 + 795)


def dr(ps):
    cv2.fillPoly(m, [np.int32([at(x, y) for x, y in ps])], 255)


for p in polys:
    dr(p)
    dr([(2 * CX - x, y) for x, y in p])
for cx in (812, 2 * CX - 812):
    cv2.ellipse(m, at(cx, 341), (41, 37), 0, 0, 360, 255, -1)
k = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
gc = np.full((H, W), cv2.GC_BGD, np.uint8)
gc[cv2.dilate(m, k(7)) > 0] = cv2.GC_PR_BGD
gc[m > 0] = cv2.GC_PR_FGD
gc[cv2.erode(m, k(7)) > 0] = cv2.GC_FGD
y0, y1 = 200, 720
sub = gc[y0:y1].copy()
cv2.grabCut(g[y0:y1], sub, None, np.zeros((1, 65)), np.zeros((1, 65)), 3, cv2.GC_INIT_WITH_MASK)
r = np.zeros_like(m)
r[y0:y1] = np.where((sub == 1) | (sub == 3), 255, 0)
r = cv2.bitwise_or(r, cv2.erode(m, k(3)))
al = cv2.GaussianBlur(r, (0, 0), 0.9)
cv2.imwrite(sys.argv[2], al)
# plate: harmonic fill beneath a generous mask (above the horizon), coarse to fine
hole = cv2.dilate(m, k(25)) > 0


def fill(f, h):
    if min(f.shape[:2]) < 20:
        f = f.copy()
        f[h] = f[~h].mean(0)
        for _ in range(200):
            b = cv2.blur(f, (3, 3), borderType=cv2.BORDER_REPLICATE)
            f[h] = b[h]
        return f
    w = (~h).astype(np.float32)
    s = (f.shape[1] // 2, f.shape[0] // 2)
    wd = cv2.resize(w, s, interpolation=cv2.INTER_AREA)
    fd = cv2.resize(f * w[..., None], s, interpolation=cv2.INTER_AREA) / np.maximum(wd, 1e-6)[..., None]
    c = fill(fd, wd < 0.01)
    u = cv2.resize(c, (f.shape[1], f.shape[0]), interpolation=cv2.INTER_CUBIC)
    f = f.copy()
    f[h] = u[h]
    for _ in range(60):
        b = cv2.blur(f, (3, 3), borderType=cv2.BORDER_REPLICATE)
        f[h] = b[h]
    return f


pl = fill(im, hole)
np.save(sys.argv[3], pl)
