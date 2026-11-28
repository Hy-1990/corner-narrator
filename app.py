import hashlib
import json
import math
import os
import platform
import shutil
import subprocess
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

from flask import Flask, abort, jsonify, request, send_file, url_for

ROOT = Path(__file__).resolve().parent
LOCAL = ROOT / ".local"
app = Flask(__name__, static_folder="static")
app.config.update(MAX_CONTENT_LENGTH=2 * 1024**3, TRUSTED_HOSTS=["localhost", "127.0.0.1"])
executor = ThreadPoolExecutor(max_workers=1)
jobs = {}

FORMATS = {
    "video": {".mp4", ".mov", ".m4v", ".webm"},
    "voice": {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus"},
    "portrait": {".jpg", ".jpeg", ".png", ".webp"},
}


def media_command(program, *args):
    if not shutil.which(program):
        raise ValueError("FFmpeg is required. Install it with brew install ffmpeg.")
    result = subprocess.run([program, *map(str, args)], capture_output=True, text=True)
    if result.returncode:
        raise ValueError("\n".join(result.stderr.strip().splitlines()[-4:]) or f"{program} failed.")
    return result.stdout


def ffmpeg(*args):
    media_command("ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *args)


def probe(path, stream, fields):
    raw = media_command(
        "ffprobe", "-v", "error", "-select_streams", stream,
        "-show_entries", fields, "-of", "json", path,
    )
    return json.loads(raw)


def duration(data):
    values = [data["streams"][0].get("duration"), data.get("format", {}).get("duration")]
    for value in values:
        if value not in (None, "N/A") and math.isfinite(float(value)) and float(value) > 0:
            return float(value)
    raise ValueError("This file needs a readable duration.")


def number(name, minimum, maximum, default=None):
    try:
        value = float(request.form.get(name, default))
    except (TypeError, ValueError):
        raise ValueError(f"Enter a number for {name}.") from None
    if not math.isfinite(value) or not minimum <= value <= maximum:
        raise ValueError(f"{name} must be between {minimum} and {maximum}.")
    return value


def avatar_cache(work, portrait, voice, portrait_y):
    weights = Path(os.environ.setdefault("AMPIXA_TH_CACHE", str(LOCAL / "weights")))
    verified_weights = weights / ".corner-narrator-df634326"
    if verified_weights.is_file():
        os.environ.setdefault("AMPIXA_TH_WEIGHTS", str(weights))
    os.environ.setdefault("HF_HOME", str(LOCAL / "huggingface"))
    import ampixa_talkinghead

    key = hashlib.sha256(f"ampixa-df634326-crop-v1-{portrait_y}".encode())
    for path in (portrait, voice):
        with path.open("rb") as incoming:
            key.update(hashlib.file_digest(incoming, "sha256").digest())
    cache = LOCAL / "avatars"
    cache.mkdir(exist_ok=True)
    avatar = cache / f"{key.hexdigest()}.mp4"
    if avatar.exists():
        return avatar

    square = work / "square.png"
    # Center horizontally and match the browser's vertical object position.
    ffmpeg(
        "-i", portrait, "-frames:v", 1,
        "-vf", f"crop='min(iw,ih)':'min(iw,ih)':'(iw-ow)/2':'(ih-oh)*{portrait_y}',scale=768:768",
        "-update", 1, square,
    )
    wav = work / "narration.wav"
    ffmpeg("-i", voice, "-vn", "-ac", 1, "-ar", 16000, wav)
    draft = work / "avatar.mp4"
    model = ampixa_talkinghead.Avatar(str(square), renderer="realtime")
    model.speak(str(wav), str(draft), head_motion=0.55)
    backend = getattr(model, "backend", None)
    if backend != "coreml":
        raise ValueError(f"TalkingHead reported {backend or 'an unknown backend'}. Use native arm64 Python on Apple Silicon.")
    if "AMPIXA_TH_WEIGHTS" not in os.environ:
        verified_weights.touch()
    os.replace(draft, avatar)
    return avatar


def render(work, files, settings, state):
    try:
        state.update(stage="Preparing inputs")
        if platform.system() != "Darwin" or platform.machine() != "arm64":
            raise ValueError("Rendering requires Apple Silicon and native arm64 Python.")
        video = probe(files["video"], "v:0", "stream=width,height,duration:stream_side_data=rotation:format=duration")
        voice = probe(files["voice"], "a:0", "stream=duration:format=duration")
        if not video.get("streams") or not voice.get("streams"):
            raise ValueError("Choose a video with a picture and a narration file with audio.")
        video_seconds, voice_seconds = duration(video), duration(voice)
        offset, visible_from, visible_until, size, x, y, portrait_y = settings
        end = min(visible_until or video_seconds, video_seconds, offset + voice_seconds)
        start = max(offset, visible_from)
        if start >= end - 0.01:
            raise ValueError("The bubble needs to overlap the narration and the video.")
        state.update(stage="Generating lip sync")
        avatar = avatar_cache(work, files["portrait"], files["voice"], portrait_y)

        state.update(stage="Compositing video")
        info = video["streams"][0]
        width, height = info["width"], info["height"]
        if any(abs(entry.get("rotation", 0)) % 180 == 90 for entry in info.get("side_data_list", [])):
            width, height = height, width
        width, height = width // 2 * 2, height // 2 * 2
        diameter = max(2, round(min(width, height) * size / 2) * 2)
        delay_ms = round(offset * 1000)
        graph = (
            f"[0:v]setpts=PTS-STARTPTS,crop='trunc(iw/2)*2':'trunc(ih/2)*2',setsar=1[base];"
            f"[1:v]scale={diameter}:{diameter},format=rgba,"
            "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':"
            "a='255*clip(W/2-hypot(X-(W-1)/2,Y-(H-1)/2),0,1)',"
            f"setpts=PTS-STARTPTS+{offset}/TB[bubble];"
            f"[base][bubble]overlay=x='(W-w)*{x}':y='(H-h)*{y}':"
            f"eof_action=pass:repeatlast=0:enable='gte(t,{start})*lt(t,{end})'[out];"
            f"[2:a]asetpts=PTS-STARTPTS,adelay={delay_ms}:all=1,apad[narration]"
        )
        ffmpeg(
            "-i", files["video"], "-i", avatar, "-i", files["voice"],
            "-filter_complex_threads", 2, "-filter_complex", graph, "-map", "[out]", "-map", "[narration]",
            "-t", f"{video_seconds:.6f}", "-c:v", "libx264", "-preset", "fast", "-crf", 18, "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-map_metadata", "-1",
            "-metadata", "comment=AI-generated presenter / CornerNarrator", work / "corner-narrator.mp4",
        )
        state.update(status="done", stage="Ready to download")
    except ImportError:
        traceback.print_exc()
        state.update(status="error", stage="Install the project dependencies with the command in the README.")
    except Exception as exc:
        traceback.print_exc()
        state.update(status="error", stage=str(exc) or "The video could not be rendered.")
    finally:
        for path in work.iterdir():
            if state["status"] != "done" or path.name != "corner-narrator.mp4":
                path.unlink(missing_ok=True)
        if state["status"] != "done":
            work.rmdir()


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.post("/api/render")
def submit():
    origin = request.headers.get("Origin")
    if origin and origin != request.host_url.rstrip("/"):
        abort(403)
    try:
        settings = (
            number("offset", 0, 7200, 0),
            number("from", 0, 7200, 0),
            number("until", 0, 7200, 0),
            number("size", 0.14, 0.48, 0.28),
            number("x", 0, 1, 0.90),
            number("y", 0, 1, 0.82),
            number("portrait_y", 0, 1, 0.33),
        )
        uploads = {}
        for kind, extensions in FORMATS.items():
            upload = request.files.get(kind)
            suffix = Path(upload.filename or "").suffix.lower() if upload else ""
            if suffix not in extensions:
                raise ValueError(f"Choose a supported {kind} file.")
            uploads[kind] = (upload, suffix)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400

    job = uuid4().hex
    work = LOCAL / "renders" / job
    work.mkdir(parents=True)
    files = {}
    try:
        for kind, (upload, suffix) in uploads.items():
            path = work / f"{kind}{suffix}"
            upload.save(path)
            files[kind] = path
    except Exception:
        shutil.rmtree(work)
        raise
    state = jobs[job] = {"status": "running", "stage": "Queued"}
    executor.submit(render, work, files, settings, state)
    return jsonify(status_url=url_for("status", job=job)), 202


@app.get("/api/render/<job>")
def status(job):
    if job not in jobs:
        abort(404)
    response = jobs[job].copy()
    if response["status"] == "done":
        response["video_url"] = url_for("output", job=job)
    return jsonify(response)


@app.get("/api/render/<job>/video")
def output(job):
    if jobs.get(job, {}).get("status") != "done":
        abort(404)
    return send_file(
        LOCAL / "renders" / job / "corner-narrator.mp4",
        mimetype="video/mp4", as_attachment=request.args.get("download") == "1",
        download_name="corner-narrator.mp4",
    )


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("CORNER_NARRATOR_PORT", "8765")))
