#!/usr/bin/env bash
# Encode the homepage takeoff clips and stills from the lossless renders.
# Usage: encode.sh <master.mkv> <wide-exit.mkv> <tall.mkv>
# (render-master.py, then cut-jet.py on its last frame, then render-exit.py wide and tall)
set -euo pipefail
out="$(cd "$(dirname "$0")/../.." && pwd)/assets"
# Smooth the 8-bit steps in the night sky, then dither back down so they stay smooth.
clean="deband=1thr=0.012:2thr=0.012:3thr=0.012:range=20:blur=1,scale=out_color_matrix=bt709:out_range=tv:sws_dither=ed,format=yuv420p"
h264=(-c:v libx264 -preset slow -profile:v high -level 4.2 -refs 4 -aq-mode 3 -g 60 -an -movflags +faststart
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv)

ffmpeg -v error -y -i "$1" -i "$2" -filter_complex "[0:v][1:v]concat=n=2:v=1,$clean" "${h264[@]}" -crf 18 "$out/takeoff-1080p.mp4" &
ffmpeg -v error -y -i "$3" -vf "$clean" "${h264[@]}" -crf 20 "$out/takeoff-tall.mp4" &
wait

# Stills come from the clips themselves so the poster and the first video frame match.
for size in 1080p tall; do
  still() { ffmpeg -v error -y -i "$out/takeoff-$size.mp4" -vf "select=eq(n\,$1),scale=in_color_matrix=bt709:in_range=tv,format=rgb24" -frames:v 1 "${@:3}" "$2"; }
  still 0 "$out/takeoff-$size-poster.webp" -quality 92
  still 110 "$out/takeoff-$size-still.webp" -quality 88
done
ffmpeg -v error -y -i "$out/takeoff-1080p-poster.webp" -q:v 4 "$out/takeoff-1080p-poster.jpg"
