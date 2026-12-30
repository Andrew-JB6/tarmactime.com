#!/usr/bin/env bash
# Encode the homepage takeoff clips and stills from the lossless renders.
# Usage: encode.sh <wide.mkv> <tall.mkv>
# (render-master.py for the master and the climb, cut-jet.py on its last frame, render-ground.py, then render-exit.py wide and tall)
set -euo pipefail
out="$(cd "$(dirname "$0")/../.." && pwd)/assets"
# Smooth the 8-bit steps in the night sky, then dither back down so they stay smooth.
clean="deband=1thr=0.012:2thr=0.012:3thr=0.012:range=20:blur=1,scale=out_color_matrix=bt709:out_range=tv:sws_dither=ed,format=yuv420p"
h264=(-c:v libx264 -preset slow -profile:v high -level 4.2 -refs 4 -aq-mode 3 -g 60 -an -movflags +faststart
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv)

ffmpeg -v error -y -i "$1" -vf "$clean" "${h264[@]}" -crf 20 "$out/takeoff-1080p.mp4" &
ffmpeg -v error -y -i "$2" -vf "$clean" "${h264[@]}" -crf 20 "$out/takeoff-tall.mp4" &
wait

# Phones that refuse to play video (Low Power Mode) get the same takeoff as 30fps WebP frames, end to
# end in one file. home.js draws them.
frames() {
  ffmpeg -v error -y -i "$1" -vf "fps=30,scale=$2:-2:flags=lanczos,format=yuv420p" -c:v libwebp -quality "$3" -compression_level 6 -f image2pipe "$out/$4"
}
frames "$1" 1280 62 takeoff-1080p-frames.bin &
frames "$2" 720 68 takeoff-tall-frames.bin &
wait

# Stills come from the clips themselves so the poster and the first video frame match.
for size in 1080p tall; do
  still() { ffmpeg -v error -y -i "$out/takeoff-$size.mp4" -vf "select=eq(n\,$1),scale=in_color_matrix=bt709:in_range=tv,format=rgb24" -frames:v 1 "${@:3}" "$2"; }
  still 0 "$out/takeoff-$size-poster.webp" -quality 92
  still 73 "$out/takeoff-$size-still.webp" -quality 88
done
ffmpeg -v error -y -i "$out/takeoff-1080p-poster.webp" -q:v 4 "$out/takeoff-1080p-poster.jpg"
