#!/bin/sh
# ./make.sh <papka>: voice.mp3 + script.txt + reel.html → <papka>.mp4
set -e; cd "$(dirname "$0")/../reels"; S=../studio; python3 $S/sound.py "$1"; node $S/render.mjs "$1"
ffmpeg -y -loglevel error -i "$1/video.mp4" -i "$1/mix.wav" -map 0:v -map 1:a -c:v copy -af loudnorm=I=-14:TP=-1.2:LRA=9 -ar 48000 -c:a aac -b:a 160k -shortest -movflags +faststart "$1/$1.mp4"
ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate,sample_rate -of compact "$1/$1.mp4"
