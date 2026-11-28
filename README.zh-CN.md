# CornerNarrator

导入原视频、旁白和一张人像，生成带圆形讲解小窗的 MP4。讲解员的口型跟随旁白，整个合成过程在 Apple 芯片 Mac 上本地完成。

[快速开始](#快速开始) · [模型安装](#ampixa-talkinghead-模型安装) · [观看演示](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4) · [English](README.md)

[![CornerNarrator 编辑工作台和一段实际导出的竖屏视频，右下角是圆形讲解小窗](docs/media/demo-preview.jpg)](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4)

演示成片由 CornerNarrator 实际导出，使用生成的头像和 [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) 合成的旁白。

## 快速开始

需要一台 **Apple 芯片 Mac**，以及原生 arm64 Python 3.12、pip、Git 和 FFmpeg（`brew install ffmpeg`）。在项目目录安装一次 Python 依赖，然后直接用现有 Python 启动：

```sh
git clone https://github.com/Hy-1990/corner-narrator.git
cd corner-narrator
python3.12 -m pip install --target .local/dependencies -r requirements.txt
PYTHONPATH="$PWD/.local/dependencies" python3.12 app.py
```

打开 [127.0.0.1:8765](http://127.0.0.1:8765)，使用时保持终端运行。以后启动只需在项目目录运行最后一行，依赖会保留在 `.local/dependencies/`。如 `8765` 端口被占用，可通过 `CORNER_NARRATOR_PORT=8766 PYTHONPATH="$PWD/.local/dependencies" python3.12 app.py` 指定其他端口。

## Ampixa TalkingHead 模型安装

上面的 pip 命令会安装[指定版本的 TalkingHead](https://github.com/Ampixa/talkinghead/tree/df63432690f1bd30f8d78ffd2f11cee625c591fc)，在 Apple 芯片上通过 Core ML 本地运行。首次点击「生成视频」时会从 [Hugging Face](https://huggingface.co/ampixa/talkinghead) 下载约 **322 MB** 权重到 `.local/weights/`。之后复用本地权重；并且只要人像、取景与旁白未变，调整小窗位置、大小或显示时段都会直接命中 `.local/avatars/` 口型缓存，几秒即可重新导出。

<details>
<summary>提前下载模型权重</summary>

装好依赖后，在项目目录运行以下命令即可预先下载对应版本的权重：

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

如果本地已有权重，将 `AMPIXA_TH_WEIGHTS` 指向包含 `MANIFEST.json`、`common/`、`coreml/` 和 `web/` 的目录即可。

</details>

<details>
<summary>单独运行 TalkingHead</summary>

把 `face.png` 和 `voice.wav` 换成你自己的文件，可单独生成口型视频 `avatar.mp4`：

```sh
AMPIXA_TH_CACHE="$PWD/.local/weights" \
  PYTHONPATH="$PWD/.local/dependencies" python3.12 - <<'PY'
from ampixa_talkinghead import Avatar

avatar = Avatar("face.png", renderer="realtime")
avatar.speak("voice.wav", "avatar.mp4")
PY
```

</details>

## 做一条解说视频

1. **导入素材。** 新建项目后，直接将原视频、旁白和一张嘴唇自然闭合的正脸照拖放到右侧素材卡片或预览画布即可自动识别导入。项目默认使用首次导入的视频文件名，点击顶部标题可改名。
2. **摆放小窗。** 点击四角预设或直接在预览画布中拖动小窗（拖动时自动显示中心磁吸线与安全区参考框，按住 <kbd>Alt</kbd> 临时关闭磁吸；方向键可微调，<kbd>Shift</kbd> + 方向键为 0.5% 精细步进）。可调整大小、人像取景、显示时段以及 **成片音轨**（选 **旁白** 替换音轨，或选 **原视频** 保留底片自带的配乐与音效，仅用上传的纯干声驱动口型）。
3. **生成并检查。** 进度条实时显示在预览上方，完成后自动切换到「成片」。支持调节预览音量、静音与全屏，<kbd>Space</kbd> 播放/暂停，<kbd>F</kbd> 切换全屏。确认无误后下载 MP4。
4. **管理项目。** 可从项目库重新打开任意项目继续调整或查看历史导出，也可在项目卡片右上角删除不再需要的项目及其导出记录。界面支持中英文切换，以及浅色、深色和跟随系统外观。

## 成片与本地文件

- 成片保留原视频时长。选 **旁白** 模式时使用旁白作为成片音轨（旁白提前结束则小窗消失、剩余画面静音）；选 **原视频** 模式时保留底片原音轨，仅用旁白干声驱动口型。预览音量仅影响本地试听。
- 素材、项目、成片、口型缓存与模型权重均保存在项目根目录的 `.local/` 中（已由 Git 忽略）。口型由 Core ML 驱动的 [Ampixa TalkingHead](https://github.com/Ampixa/talkinghead) 生成，FFmpeg 负责遮罩合成与编码。上游文档列出支持英语与尼泊尔语语音。
- 请确保你有权使用所导入的人像与旁白。导出文件的 MP4 元数据会标注 AI 生成讲解员。

## 许可证

CornerNarrator 采用 [MIT 许可证](LICENSE)。Ampixa TalkingHead 的[代码](https://github.com/Ampixa/talkinghead)与[模型权重](https://huggingface.co/ampixa/talkinghead)采用 Apache-2.0。
