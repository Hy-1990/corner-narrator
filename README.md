# CornerNarrator

Turn a video, a voiceover, and a portrait into an MP4 with a round, lip-synced presenter. CornerNarrator runs locally on Apple Silicon Macs.

[Quick start](#quick-start) · [Watch the demo](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4) · [简体中文](README.zh-CN.md)

[![CornerNarrator workspace beside an exported vertical video with a circular presenter in the lower-right corner](docs/media/demo-preview.jpg)](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4)

The demo is an actual CornerNarrator export. It uses a generated portrait and a synthetic voice made with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M).

## Quick start

Use an **Apple Silicon Mac** with Homebrew and Git. These commands install FFmpeg and uv, then set up Python 3.12 for the app.

```sh
brew install uv ffmpeg
git clone https://github.com/Hy-1990/corner-narrator.git
cd corner-narrator
uv venv --python 3.12
uv pip install -r requirements.txt
.venv/bin/python app.py
```

Open [127.0.0.1:8765](http://127.0.0.1:8765). Leave the terminal running while you work. The first render downloads the [Ampixa TalkingHead model weights](https://huggingface.co/ampixa/talkinghead).

## Make a video

1. **Import.** Create a project and add the base video, recorded narration, and a front-facing portrait with lips closed. The first video supplies the default project name. Click the name to rename it.
2. **Place the presenter.** Pick a corner or drag the circle in the preview. Adjust its size, crop, and when it appears. The Layout tab uses a still portrait to help you place it.
3. **Render and review.** Watch the progress above the preview. When the export is ready, the app opens it in **Export**, where you can adjust playback volume, mute, or enter full screen. Press <kbd>Space</kbd> to play or pause and <kbd>F</kbd> for full screen. Download the MP4 when it looks right.
4. **Come back later.** Reopen the project from the library to keep editing or view its export history. The interface supports English and Simplified Chinese, with light, dark, and system appearance.

## Output and local files

- The MP4 keeps the base video's duration and uses your narration as its audio track. When narration ends early, the presenter disappears and the remaining video is silent. Preview volume applies to playback only.
- Your media, projects, exports, and model cache stay on your Mac in the repository's ignored `.local/` directory. CornerNarrator uses [Ampixa TalkingHead](https://github.com/Ampixa/talkinghead) with Core ML for lip sync and FFmpeg for compositing. The upstream project documents support for English and Nepali speech.
- Use a portrait and voiceover you have permission to animate. Exports carry an AI-generated presenter tag in their MP4 metadata.

## License

CornerNarrator is [MIT licensed](LICENSE). Ampixa TalkingHead uses Apache-2.0 for its [code](https://github.com/Ampixa/talkinghead) and [model weights](https://huggingface.co/ampixa/talkinghead).
