# CornerNarrator

Add a round, lip-synced presenter to a video using a portrait and a recorded voiceover. CornerNarrator renders on Apple Silicon with [Ampixa TalkingHead](https://github.com/Ampixa/talkinghead) and composites the result with FFmpeg.

[简体中文](README.zh-CN.md)

## Run locally

You need an Apple Silicon Mac, [uv](https://docs.astral.sh/uv/), Git, and FFmpeg.

    brew install uv ffmpeg
    git clone https://github.com/Hy-1990/corner-narrator.git
    cd corner-narrator
    uv venv --python 3.12
    uv pip install -r requirements.txt
    .venv/bin/python app.py

Open [localhost:8765](http://localhost:8765). The first render downloads the official [Ampixa weights](https://huggingface.co/ampixa/talkinghead). Render inputs and outputs stay on your Mac.

1. Choose the base video, narration, and a front-facing portrait.
2. Drag the bubble to place it. Adjust its size, portrait framing, and timing. Layout preview uses the still portrait.
3. Render the MP4, review the animated result in Export, and download it.

The output keeps the base video's duration and uses the supplied narration as its audio track. If the narration ends earlier, the remaining video is silent and the bubble disappears. Repositioning or retiming the same presenter reuses the cached lip-sync clip. Local output and cache files are stored in the ignored .local directory.

Use a portrait and narration you have permission to animate. Exports carry an AI-generated presenter tag in their MP4 metadata.

This application is MIT licensed. Ampixa TalkingHead code and weights use Apache-2.0.
