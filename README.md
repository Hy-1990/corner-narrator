# CornerNarrator

Turn a video, a voiceover, and a portrait into an MP4 with a round, lip-synced presenter. CornerNarrator runs locally on Apple Silicon Macs.

[Quick start](#quick-start) · [TalkingHead setup](#ampixa-talkinghead-setup) · [Watch the demo](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4) · [简体中文](README.zh-CN.md)

[![CornerNarrator workspace beside an exported vertical video with a circular presenter in the lower-right corner](docs/media/demo-preview.jpg)](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4)

The demo is an actual CornerNarrator export. It uses a generated portrait and a synthetic voice made with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M).

## Quick start

Use an **Apple Silicon Mac** with native arm64 Python 3.12, pip, Git, and FFmpeg. With Homebrew, install FFmpeg using `brew install ffmpeg` if needed. From the project directory, install the Python dependencies once and start the app with your existing Python.

```sh
git clone https://github.com/Hy-1990/corner-narrator.git
cd corner-narrator
python3.12 -m pip install --target .local/dependencies -r requirements.txt
PYTHONPATH="$PWD/.local/dependencies" python3.12 app.py
```

Open [127.0.0.1:8765](http://127.0.0.1:8765). Leave the terminal running while you work. For later sessions, run the last line from the project directory. The dependencies stay in `.local/dependencies/`.

## Ampixa TalkingHead setup

The pip command above installs the [pinned TalkingHead package](https://github.com/Ampixa/talkinghead/tree/df63432690f1bd30f8d78ffd2f11cee625c591fc). CornerNarrator loads it in the app process and uses Core ML on Apple Silicon. The first render downloads the required files from [Hugging Face](https://huggingface.co/ampixa/talkinghead) into `.local/weights/`. The progress bar shows model preparation while the files download. Later renders reuse those files.

<details>
<summary>Download the weights in advance</summary>

After installing the dependencies, run this from the project directory. It downloads the weight revision used by the installed model and keeps its directory structure.

```sh
PYTHONPATH="$PWD/.local/dependencies" python3.12 - <<'PY'
from ampixa_talkinghead.weights import HF_REPO, HF_REVISION
from huggingface_hub import snapshot_download

snapshot_download(
    repo_id=HF_REPO,
    revision=HF_REVISION,
    allow_patterns=["MANIFEST.json", "common/*", "coreml/*", "web/*"],
    ignore_patterns=["*.ref.npz"],
    local_dir=".local/weights",
)
PY

AMPIXA_TH_WEIGHTS="$PWD/.local/weights" \
  PYTHONPATH="$PWD/.local/dependencies" python3.12 app.py
```

If the weights are already on your Mac, point `AMPIXA_TH_WEIGHTS` to the folder that contains `MANIFEST.json`, `common/`, `coreml/`, and `web/`.

</details>

<details>
<summary>Run TalkingHead on its own</summary>

Replace `face.png` and `voice.wav` with your own files. This creates a standalone talking-head video named `avatar.mp4`. For a circular overlay, import the base video, portrait, and narration into CornerNarrator.

```sh
AMPIXA_TH_CACHE="$PWD/.local/weights" \
  PYTHONPATH="$PWD/.local/dependencies" python3.12 - <<'PY'
from ampixa_talkinghead import Avatar

avatar = Avatar("face.png", renderer="realtime")
avatar.speak("voice.wav", "avatar.mp4")
PY
```

</details>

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
