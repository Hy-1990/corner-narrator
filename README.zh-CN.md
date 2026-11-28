# CornerNarrator

输入原视频、旁白和一张正脸照，在 Apple Silicon Mac 本地生成右下角带圆形讲解小窗的 MP4。人物口型由 [Ampixa TalkingHead](https://github.com/Ampixa/talkinghead) 驱动，FFmpeg 负责合成。

[English](README.md)

## 启动

需要 Apple Silicon Mac、Git、uv 和 FFmpeg。

    brew install uv ffmpeg
    git clone https://github.com/Hy-1990/corner-narrator.git
    cd corner-narrator
    uv venv --python 3.12
    uv pip install -r requirements.txt
    .venv/bin/python app.py

打开 [localhost:8765](http://localhost:8765)。第一次渲染会下载 [Ampixa 官方模型](https://huggingface.co/ampixa/talkinghead)。源素材和成片留在本机。

1. 选择原视频、旁白音频和正脸照。
2. 拖动小窗调整位置，可修改大小、头像取景、旁白起点及小窗显隐时间。布局预览使用静态头像。
3. 点击渲染，在导出视图预览动态口型并下载 MP4。

成片以原视频长度为准，使用提供的旁白音轨。旁白先结束时，小窗随之消失，剩余画面静音。调整小窗位置或时间会复用已生成的口型视频。导出和缓存保存在本地 .local 目录。

请使用有权使用的头像和旁白。导出文件的 MP4 元数据会标注 AI 生成讲解员。

本项目采用 MIT 许可证。上游 Ampixa TalkingHead 的代码与权重采用 Apache-2.0。
