# CornerNarrator

Turn a video, a voiceover, and a portrait into an MP4 with a round, lip-synced presenter. CornerNarrator runs locally on Apple Silicon Macs.

[Quick start](#quick-start) · [TalkingHead setup](#ampixa-talkinghead-setup) · [Watch the demo](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4) · [简体中文](README.zh-CN.md)

[![CornerNarrator workspace beside an exported vertical video with a circular presenter in the lower-right corner](docs/media/demo-preview.jpg)](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4)

The demo is an actual CornerNarrator export. It uses a generated portrait and a synthetic voice made with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M).

## Quick start

Use an **Apple Silicon Mac** with native arm64 Python 3.12, pip, Git, and FFmpeg (`brew install ffmpeg`). From the project directory, install the Python dependencies once and start the app with your existing Python:

```sh
git clone https://github.com/Hy-1990/corner-narrator.git
cd corner-narrator
python3.12 -m pip install --target .local/dependencies -r requirements.txt
PYTHONPATH="$PWD/.local/dependencies" python3.12 app.py
```

Open [127.0.0.1:8765](http://127.0.0.1:8765) and keep the terminal running while you work. For later sessions, run the last line from the project directory. The dependencies stay in `.local/dependencies/`. If port `8765` is already in use, set `CORNER_NARRATOR_PORT=8766 PYTHONPATH="$PWD/.local/dependencies" python3.12 app.py`.

## Ampixa TalkingHead setup

The pip command above installs the [pinned TalkingHead package](https://github.com/Ampixa/talkinghead/tree/df63432690f1bd30f8d78ffd2f11cee625c591fc) and runs it with Core ML on Apple Silicon. The first render downloads ~322 MB of model weights from [Hugging Face](https://huggingface.co/ampixa/talkinghead) into `.local/weights/`. Subsequent renders reuse those local weights, and repositioning or resizing the same presenter reuses the cached lip-sync clip in `.local/avatars/` so re-exports finish in seconds.

<details>
<summary>Download the weights in advance</summary>

After installing the dependencies, run this from the project directory to pre-download the pinned weights:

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

Replace `face.png` and `voice.wav` with your own files to generate a standalone talking-head clip (`avatar.mp4`):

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

1. **Import.** Create a project and drop a base video, recorded narration, and a front-facing portrait (lips closed) onto the source cards or directly onto the preview canvas. The first video supplies the default project name; click the title to rename it.
2. **Place the presenter.** Pick a corner preset or drag the circle in the preview (magnetic center and safe-margin guides appear while dragging; hold <kbd>Alt</kbd> to disable snapping). Use arrow keys to nudge (<kbd>Shift</kbd> + arrow for 0.5% steps), and adjust bubble size, crop, timing, and **Output audio** (**Narration** or **Base video** to keep background music/SFX while driving lip-sync from a dry vocal).
3. **Render and review.** Watch live progress above the preview. Finished exports open in **Export**, with playback volume/mute and full screen. Press <kbd>Space</kbd> to play or pause and <kbd>F</kbd> for full screen. Download the MP4 when ready.
4. **Manage projects.** Reopen any project from the library to tweak placement or browse export history, or delete unused projects from their card menu. The interface supports English and Simplified Chinese, with light, dark, and system appearance.

## Output and local files

- Exports keep the base video's duration. In **Narration** mode, the narration track replaces the base audio (if it ends early, the presenter disappears and remaining video is silent). In **Base video** mode, the uploaded dry voice drives lip-sync while the exported MP4 keeps the base video's full audio track. Preview volume applies to playback only.
- Source files, projects, exports, cached avatars, and model weights stay locally in `.local/` (ignored by Git). CornerNarrator uses [Ampixa TalkingHead](https://github.com/Ampixa/talkinghead) with Core ML for lip sync and FFmpeg for compositing. Upstream documents speech support for English and Nepali.
- Use a portrait and voiceover you have permission to animate, and follow your publishing platform's disclosure rules where required.

## License

CornerNarrator is [MIT licensed](LICENSE). Ampixa TalkingHead uses Apache-2.0 for its [code](https://github.com/Ampixa/talkinghead) and [model weights](https://huggingface.co/ampixa/talkinghead).
