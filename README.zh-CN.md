# CornerNarrator

导入原视频、旁白和一张人像，生成带圆形讲解小窗的 MP4。讲解员的口型跟随旁白，整个合成过程在 Apple 芯片 Mac 上本地完成。

[快速开始](#快速开始) · [观看演示](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4) · [English](README.md)

[![CornerNarrator 编辑工作台和一段实际导出的竖屏视频，右下角是圆形讲解小窗](docs/media/demo-preview.jpg)](https://github.com/Hy-1990/corner-narrator/releases/download/v0.1.0/cornernarrator-demo.mp4)

演示成片由 CornerNarrator 实际导出，使用生成的头像和 [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) 合成的旁白。

## 快速开始

需要一台 **Apple 芯片 Mac**，以及 Homebrew 和 Git。下面的命令会安装 FFmpeg 和 uv，并为项目创建 Python 3.12 环境。

```sh
brew install uv ffmpeg
git clone https://github.com/Hy-1990/corner-narrator.git
cd corner-narrator
uv venv --python 3.12
uv pip install -r requirements.txt
.venv/bin/python app.py
```

打开 [127.0.0.1:8765](http://127.0.0.1:8765)，使用时保持终端运行。首次生成会下载 [Ampixa TalkingHead 模型权重](https://huggingface.co/ampixa/talkinghead)。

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
