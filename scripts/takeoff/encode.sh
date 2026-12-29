#!/usr/bin/env bash
# Encode the homepage takeoff clips and stills from the lossless master.
# Usage: encode.sh <master.mkv>   (see render-master.py)
set -euo pipefail
master=$1
out="$(cd "$(dirname "$0")/../.." && pwd)/assets"
# Smooth the 8-bit steps in the night sky, then dither back down so they stay smooth.
clean="deband=1thr=0.012:2thr=0.012:3thr=0.012:range=20:blur=1"
h264=(-c:v libx264 -preset slower -profile:v high -aq-mode 3 -g 60 -an -movflags +faststart
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv)
yuv="out_color_matrix=bt709:out_range=tv:sws_dither=ed,format=yuv420p"

ffmpeg -v error -y -i "$master" -vf "$clean,scale=$yuv" "${h264[@]}" -crf 18 "$out/takeoff-1080p.mp4" &
ffmpeg -v error -y -i "$master" -vf "$clean,scale=1280:720:flags=lanczos:$yuv" "${h264[@]}" -crf 20 "$out/takeoff-720p.mp4" &
wait

# Stills come from the clips themselves so the poster and the first video frame match.
for size in 1080p 720p; do
  still() { ffmpeg -v error -y -i "$out/takeoff-$size.mp4" -vf "select=eq(n\,$1),scale=in_color_matrix=bt709:in_range=tv,format=rgb24" -frames:v 1 "${@:3}" "$2"; }
  still 0 "$out/takeoff-$size-poster.webp" -quality 92
  still 110 "$out/takeoff-$size-still.webp" -quality 88
done
ffmpeg -v error -y -i "$out/takeoff-720p-poster.webp" -q:v 3 "$out/takeoff-720p-poster.jpg"
