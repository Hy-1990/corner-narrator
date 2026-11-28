# CornerNarrator

导入原视频、旁白和一张人像，生成带圆形讲解小窗的 MP4。讲解员的口型跟随旁白，整个合成过程在 Apple 芯片 Mac 上本地完成。

[快速开始](#快速开始) · [模型安装](#ampixa-talkinghead-模型安装) · [观看演示](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4) · [English](README.md)

[![CornerNarrator 编辑工作台和一段实际导出的竖屏视频，右下角是圆形讲解小窗](docs/media/demo-preview.jpg)](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4)

演示成片由 CornerNarrator 实际导出，使用生成的头像和 [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) 合成的旁白。

## 快速开始

需要一台 **Apple 芯片 Mac**，以及原生 arm64 Python 3.12、pip、Git 和 FFmpeg。缺少 FFmpeg 时，可以用 Homebrew 执行 `brew install ffmpeg`。用现有 Python 安装一次依赖，再启动工具。

```sh
git clone https://github.com/Hy-1990/corner-narrator.git
cd corner-narrator
python3.12 -m pip install --target .local/dependencies -r requirements.txt
PYTHONPATH="$PWD/.local/dependencies" python3.12 app.py
```

打开 [127.0.0.1:8765](http://127.0.0.1:8765)，使用时保持终端运行。依赖保存在项目的 `.local/dependencies/`。下次使用时，在项目目录执行最后一行即可。

## Ampixa TalkingHead 模型安装

上面的 pip 命令会安装[指定版本的 TalkingHead](https://github.com/Ampixa/talkinghead/tree/df63432690f1bd30f8d78ffd2f11cee625c591fc)。模型在同一个应用进程里加载，在 Apple 芯片上通过 Core ML 运行。第一次点「生成视频」时，会从 [Hugging Face](https://huggingface.co/ampixa/talkinghead) 下载所需权重到 `.local/weights/`。进度条会显示正在准备模型，之后生成可以直接使用已下载的权重。

<details>
<summary>提前下载模型权重</summary>

装好依赖后，在项目目录运行下面的命令。下载版本由已安装的模型包决定，原有目录结构会保留。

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

如果已经下载过权重，把 `AMPIXA_TH_WEIGHTS` 指向包含 `MANIFEST.json`、`common/`、`coreml/` 和 `web/` 的目录即可。

</details>

<details>
<summary>单独运行 TalkingHead</summary>

把 `face.png` 和 `voice.wav` 换成你自己的文件。模型会生成单独的口型视频 `avatar.mp4`。要叠成解说小窗，用 CornerNarrator 导入原视频、头像和旁白。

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

1. **导入素材。** 新建项目，放入原视频、录好的旁白，以及一张嘴唇自然闭合的正脸照。项目默认使用首次导入的视频文件名，点击顶部名称即可改名。
2. **摆放小窗。** 选一个角落或直接拖动小窗，调整大小、头像取景和显示时段。「布局」里用静态头像定位。
3. **生成并检查。** 生成进度显示在预览上方，完成后自动打开「成片」。可以调音量、静音或全屏。空格播放或暂停，<kbd>F</kbd> 切换全屏。检查完后下载 MP4。
4. **回来继续做。** 从项目库重新打开项目，可继续编辑或查看历史导出。界面支持中英文，以及日间、夜间和跟随系统。

## 成片与本地文件

- 成片保留原视频长度，使用你提供的旁白音轨。旁白提前结束时，小窗随之消失，剩余画面静音。预览音量只影响播放。
- 素材、项目、成片和模型缓存保存在仓库下的 `.local/` 目录，Git 会忽略该目录。口型由使用 Core ML 的 [Ampixa TalkingHead](https://github.com/Ampixa/talkinghead) 驱动，FFmpeg 负责合成。上游列出的语音语言为英语和尼泊尔语。
- 请使用有权使用的头像和旁白。导出文件的 MP4 元数据会标注 AI 生成讲解员。

## 许可证

CornerNarrator 采用 [MIT 许可证](LICENSE)。Ampixa TalkingHead 的[代码](https://github.com/Ampixa/talkinghead)与[模型权重](https://huggingface.co/ampixa/talkinghead)采用 Apache-2.0。
