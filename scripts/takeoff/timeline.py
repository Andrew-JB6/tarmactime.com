"""When each of the 62 source stills happens, and which moment each 60fps frame shows."""

import numpy as np

FPS = 60
SECONDS = 3.6
RAMP = 1.3  # seconds from standstill to full speed
# Steps (1-based: from frame n to n + 1) that skip source time, and by how much.
LONG_STEPS = {3, 6, 9, 12, 15, 19, 22, 25, 28, 31, 34, 37, 40, 43, 46, 49, 53, 56, 59}
LONG = 1.6

stamps = np.concatenate([[0], np.cumsum([LONG if n in LONG_STEPS else 1 for n in range(1, 62)])])
total = round(FPS * SECONDS)
_t = np.arange(total) / FPS


def _travel(x):
    # Integral of a smoothstep speed ramp: no jump in speed or acceleration.
    r = np.minimum(x / RAMP, 1)
    return RAMP * (r**3 - r**4 / 2) + np.maximum(x - RAMP, 0)


source = _travel(_t) / _travel(_t[-1:])[0] * stamps[-1]
