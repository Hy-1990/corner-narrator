import errno
import hashlib
import json
import math
import os
import platform
import shutil
import subprocess
import sys
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryFile
from threading import RLock
from unittest.mock import patch
from uuid import uuid4

from flask import Flask, abort, jsonify, request, send_file, url_for

ROOT = Path(__file__).resolve().parent
LOCAL = ROOT / ".local"
app = Flask(__name__, static_folder="static")
app.config.update(MAX_CONTENT_LENGTH=2 * 1024**3, TRUSTED_HOSTS=["localhost", "127.0.0.1"])
executor = ThreadPoolExecutor(max_workers=1)
jobs = {}
project_lock = RLock()
SETTINGS = {
    "offset": (0, 7200, 0),
    "from": (0, 7200, 0),
    "until": (0, 7200, 0),
    "size": (0.14, 0.48, 0.28),
    "x": (0, 1, 0.90),
    "y": (0, 1, 0.82),
    "portrait_y": (0, 1, 0.33),
}
AUDIO_MODES = {"narration", "video"}

FORMATS = {
    "video": {".mp4", ".mov", ".m4v", ".webm"},
    "voice": {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus"},
    "portrait": {".jpg", ".jpeg", ".png", ".webp"},
}


def default_audio_index(path):
    streams = probe(path, "a", "stream=index:stream_disposition=default").get("streams") or []
    if not streams:
        raise ValueError("no_video_audio")
    return next((i for i, stream in enumerate(streams) if stream.get("disposition", {}).get("default")), 0)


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
    raise ValueError("invalid_duration")


def number(values, name, minimum, maximum, default):
    try:
        value = float(values.get(name, default))
    except (TypeError, ValueError):
        raise ValueError(f"Enter a number for {name}.") from None
    if not math.isfinite(value) or not minimum <= value <= maximum:
        raise ValueError(f"{name} must be between {minimum} and {maximum}.")
    return value


def parse_audio_mode(values):
    mode = str(values.get("audio_mode", "narration") or "narration").strip().lower()
    if mode not in AUDIO_MODES:
        raise ValueError("audio_mode must be narration or video.")
    return mode


def default_settings():
    base = {name: bounds[2] for name, bounds in SETTINGS.items()}
    base["audio_mode"] = "narration"
    return base


def avatar_cache(work, portrait, voice, portrait_y, seconds, state):
    weights = Path(os.environ.setdefault("AMPIXA_TH_CACHE", str(LOCAL / "weights")))
    verified_weights = weights / ".corner-narrator-df634326"
    if verified_weights.is_file():
        os.environ.setdefault("AMPIXA_TH_WEIGHTS", str(weights))
    os.environ.setdefault("HF_HOME", str(LOCAL / "huggingface"))
    from ampixa_talkinghead import avatar as engine

    key = hashlib.sha256(f"ampixa-df634326-crop-v1-{portrait_y}".encode())
    for path in (portrait, voice):
        with path.open("rb") as incoming:
            key.update(hashlib.file_digest(incoming, "sha256").digest())
    cache = LOCAL / "avatars"
    cache.mkdir(parents=True, exist_ok=True)
    avatar = cache / f"{key.hexdigest()}.mp4"
    if avatar.exists():
        return avatar

    square = work / "square.png"
    # Center horizontally, match the browser's vertical object position, and flatten alpha cleanly.
    ffmpeg(
        "-f", "lavfi", "-i", "color=c=0x1e1f22:s=768x768:d=1",
        "-i", portrait,
        "-filter_complex",
        f"[1:v]crop='min(iw,ih)':'min(iw,ih)':'(iw-ow)/2':'(ih-oh)*{portrait_y}',scale=768:768,format=rgba[fg];"
        "[0:v][fg]overlay=shortest=1,format=rgb24",
        "-frames:v", 1, "-update", 1, square,
    )
    wav = work / "narration.wav"
    ffmpeg("-i", voice, "-vn", "-ac", 1, "-ar", 16000, wav)
    draft = work / "avatar.mp4"
    state.update(stage="model", fraction=None)
    model = engine.Avatar(str(square), renderer="realtime")
    frames = max(1, math.ceil(seconds * engine.FPS))
    state.update(stage="motion", fraction=None)

    class ReportingCompositor(engine.Compositor):
        count = 0

        def composite(self, *args, **kwargs):
            super().composite(*args, **kwargs)
            self.count += 1
            if self.count == 1 or self.count % 5 == 0:
                state.update(stage="frames", fraction=min(self.count / frames, 0.99))

    # The pinned model has no progress callback. Keep the adapter scoped to the single render worker.
    with patch.object(engine, "Compositor", ReportingCompositor):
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
        state.update(stage="prepare", fraction=None)
        if platform.system() != "Darwin" or platform.machine() != "arm64":
            raise ValueError("apple_silicon")
        video = probe(files["video"], "v:0", "stream=width,height,duration:stream_side_data=rotation:format=duration")
        voice = probe(files["voice"], "a:0", "stream=duration:format=duration")
        portrait_info = probe(files["portrait"], "v:0", "stream=width,height")
        if not video.get("streams") or not voice.get("streams"):
            raise ValueError("invalid_media")
        if not portrait_info.get("streams"):
            raise ValueError("invalid_portrait")
        video_seconds, voice_seconds = duration(video), duration(voice)
        offset, visible_from, visible_until, size, x, y, portrait_y, audio_mode = settings
        base_audio_index = default_audio_index(files["video"]) if audio_mode == "video" else 0
        end = min(visible_until or video_seconds, video_seconds, offset + voice_seconds)
        start = max(offset, visible_from)
        if start >= end - 0.01:
            raise ValueError("overlap")
        avatar = avatar_cache(work, files["portrait"], files["voice"], portrait_y, voice_seconds, state)

        state.update(stage="composite", fraction=0)
        info = video["streams"][0]
        width, height = info["width"], info["height"]
        if any(abs(entry.get("rotation", 0)) % 180 == 90 for entry in info.get("side_data_list", [])):
            width, height = height, width
        width, height = width // 2 * 2, height // 2 * 2
        diameter = max(2, round(min(width, height) * size / 2) * 2)
        delay_ms = round(offset * 1000)

        # Generate a single-frame static anti-aliased circular alpha mask once instead of running geq per video frame.
        mask = work / "mask.png"
        ffmpeg(
            "-f", "lavfi", "-i", f"color=c=black:s={diameter}x{diameter}:d=1",
            "-vf", "format=gray,geq=lum='255*clip(W/2-hypot(X-(W-1)/2,Y-(H-1)/2),0,1)'",
            "-frames:v", 1, "-update", 1, mask,
        )

        video_graph = (
            f"[0:v]setpts=PTS-STARTPTS,crop='trunc(iw/2)*2':'trunc(ih/2)*2',setsar=1[base];"
            f"[1:v]scale={diameter}:{diameter},format=rgba[av];"
            f"[2:v]format=gray[mk];"
            f"[av][mk]alphamerge,setpts=PTS-STARTPTS+{offset}/TB[bubble];"
            f"[base][bubble]overlay=x='(W-w)*{x}':y='(H-h)*{y}':"
            f"eof_action=pass:repeatlast=0:enable='gte(t,{start})*lt(t,{end})'[out]"
        )

        if audio_mode == "video":
            encode(
                state, video_seconds,
                "-i", files["video"], "-i", avatar, "-loop", 1, "-i", mask,
                "-filter_complex_threads", 2, "-filter_complex", video_graph,
                "-map", "[out]", "-map", f"0:a:{base_audio_index}",
                "-t", f"{video_seconds:.6f}", "-c:v", "libx264", "-preset", "fast", "-crf", 18, "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-map_metadata", "-1",
                "-metadata", "comment=AI-generated presenter / CornerNarrator", work / "export-partial.mp4",
            )
        else:
            full_graph = (
                f"{video_graph};"
                f"[3:a]asetpts=PTS-STARTPTS,adelay={delay_ms}:all=1,apad[narration]"
            )
            encode(
                state, video_seconds,
                "-i", files["video"], "-i", avatar, "-loop", 1, "-i", mask, "-i", files["voice"],
                "-filter_complex_threads", 2, "-filter_complex", full_graph,
                "-map", "[out]", "-map", "[narration]",
                "-t", f"{video_seconds:.6f}", "-c:v", "libx264", "-preset", "fast", "-crf", 18, "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-map_metadata", "-1",
                "-metadata", "comment=AI-generated presenter / CornerNarrator", work / "export-partial.mp4",
            )

        still(work / "export-partial.mp4", work / "poster.jpg", video_seconds)
        (work / "export-partial.mp4").replace(work / "corner-narrator.mp4")
        state.update(status="done", stage="done", fraction=1)
    except ImportError:
        traceback.print_exc()
        state.update(status="error", stage="error", error="dependencies")
    except Exception as exc:
        traceback.print_exc()
        state.update(status="error", stage="error", error=str(exc))
    finally:
        if state["status"] == "error":
            (work / "error.json").write_text(json.dumps(state))
        keep = {"corner-narrator.mp4", "poster.jpg"} if state["status"] == "done" else {"error.json"}
        for path in work.iterdir():
            if path.name not in keep:
                path.unlink(missing_ok=True)


def still(path, poster, seconds=None):
    try:
        if seconds is None:
            seconds = duration(probe(path, "v:0", "stream=duration:format=duration"))
        ffmpeg("-ss", min(0.7, seconds / 3), "-i", path, "-frames:v", 1, "-vf",
               "scale='min(iw,480)':-2", "-update", 1, poster)
    except (ValueError, IndexError, KeyError):
        poster.unlink(missing_ok=True)


def encode(state, seconds, *args):
    """Read FFmpeg output time while sending diagnostics to a separate file."""
    command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
               "-progress", "pipe:1", *map(str, args)]
    with TemporaryFile() as diagnostics:
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=diagnostics, text=True) as process:
            for line in process.stdout:
                key, _, value = line.strip().partition("=")
                if key == "out_time_us" and value.lstrip("-").isdigit():
                    state["fraction"] = max(0, min(0.99, int(value) / (seconds * 1_000_000)))
            if process.wait():
                diagnostics.seek(0)
                raise ValueError(diagnostics.read().decode(errors="replace").strip() or "FFmpeg export failed.")


def render_settings(values):
    nums = [number(values, key, *bounds) for key, bounds in SETTINGS.items()]
    return (*nums, parse_audio_mode(values))


def settings_dict(parsed):
    keys = [*SETTINGS.keys(), "audio_mode"]
    return dict(zip(keys, parsed))


def start_render(job, work, files, settings):
    state = jobs[job] = {"status": "running", "stage": "queued", "fraction": None}
    executor.submit(render, work, files, settings, state)


def is_valid_id(value):
    return isinstance(value, str) and len(value) == 32 and all(ch in "0123456789abcdef" for ch in value)


def safe_id(value):
    if not is_valid_id(value):
        abort(404)
    return value


def render_state(job):
    path = LOCAL / "renders" / safe_id(job) / "corner-narrator.mp4"
    state = jobs.get(job)
    if path.is_file():
        return dict(status="done", stage="done", fraction=1, video_url=url_for("output", job=job),
                    poster_url=url_for("output_poster", job=job))
    if state is not None:
        return state.copy()
    failure = path.with_name("error.json")
    if failure.is_file():
        try:
            data = json.loads(failure.read_text())
            if isinstance(data, dict):
                return data
        except (OSError, json.JSONDecodeError):
            pass
        return {"status": "error", "stage": "error"}
    return {"status": "interrupted", "stage": "interrupted"}


def project_dir(project_id):
    return LOCAL / "projects" / safe_id(project_id)


def normalize_project(entry):
    if not isinstance(entry, dict):
        raise ValueError("Project payload must be an object.")
    if not is_valid_id(entry.get("id")):
        raise ValueError("Invalid project id.")
    assets = entry.get("assets")
    if not isinstance(assets, dict) or any(
        not isinstance(asset, dict) or not isinstance(asset.get("name"), str) or not isinstance(asset.get("file"), str)
        for asset in assets.values()
    ):
        raise ValueError("Invalid project assets.")
    exports = entry.get("exports")
    if not isinstance(exports, list) or any(
        not isinstance(item, dict) or not is_valid_id(item.get("id"))
        for item in exports
    ):
        raise ValueError("Invalid project exports.")
    raw_settings = entry.get("settings")
    merged = default_settings()
    if isinstance(raw_settings, dict):
        merged.update(raw_settings)
    if merged.get("audio_mode") not in AUDIO_MODES:
        merged["audio_mode"] = "narration"
    entry["settings"] = merged
    if not isinstance(entry.get("name"), str):
        entry["name"] = ""
    if not isinstance(entry.get("updated"), str):
        entry["updated"] = ""
    return entry


def load_project(project_id):
    path = project_dir(project_id) / "project.json"
    if not path.is_file():
        abort(404)
    return normalize_project(json.loads(path.read_text()))


def now():
    return datetime.now(timezone.utc).isoformat()


def save_project(project):
    path = project_dir(project["id"]) / "project.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(project, ensure_ascii=False))
    temporary.replace(path)


def project_view(project):
    video_asset = project["assets"].get("video")
    project["assets"] = {
        kind: {"name": asset["name"], "url": url_for("project_asset", project_id=project["id"], kind=kind,
                                                    v=asset["file"])}
        for kind, asset in project["assets"].items()
    }
    video = project["assets"].get("video")
    poster = project_dir(project["id"]) / "poster.jpg"
    if video and poster.is_file():
        video["poster"] = url_for("project_poster", project_id=project["id"], v=video_asset["file"])
    project["exports"] = [dict(item, **render_state(item["id"])) for item in project["exports"]]
    return project


@app.before_request
def guard_local_mutations():
    if request.method in {"POST", "PATCH", "DELETE"}:
        origin = request.headers.get("Origin")
        if origin and origin != request.host_url.rstrip("/"):
            abort(403)


def check_removable(path):
    if not os.access(path.parent, os.W_OK | os.X_OK):
        raise PermissionError(errno.EACCES, "Directory is not writable", str(path.parent))
    if path.is_dir():
        for root, _, _ in os.walk(path):
            if not os.access(root, os.W_OK | os.X_OK):
                raise PermissionError(errno.EACCES, "Directory is not writable", root)


@app.get("/api/projects")
def list_projects():
    with project_lock:
        views = []
        known = set()
        for path in (LOCAL / "projects").glob("*/project.json"):
            try:
                entry = normalize_project(json.loads(path.read_text()))
                export_ids = [item["id"] for item in entry["exports"]]
                view = project_view(entry)
                views.append(view)
                known.update(export_ids)
            except Exception:
                traceback.print_exc()
        views.sort(key=lambda project: project.get("updated", ""), reverse=True)
        legacy = sorted(
            (path for path in (LOCAL / "renders").glob("*/corner-narrator.mp4")
             if path.parent.name not in known),
            key=lambda path: path.stat().st_mtime, reverse=True,
        )
        return jsonify(projects=views,
                       legacy=[dict(id=path.parent.name, created=datetime.fromtimestamp(
                           path.stat().st_mtime, timezone.utc).isoformat(), **render_state(path.parent.name))
                               for path in legacy])


@app.post("/api/projects")
def create_project():
    project = dict(id=uuid4().hex, name="", updated=now(), assets={}, exports=[], settings=default_settings())
    with project_lock:
        save_project(project)
    return jsonify(project_view(project)), 201


@app.get("/api/projects/<project_id>")
def get_project(project_id):
    with project_lock:
        return jsonify(project_view(load_project(project_id)))


@app.patch("/api/projects/<project_id>")
def update_project(project_id):
    payload = request.get_json() or {}
    with project_lock:
        project = load_project(project_id)
        if "name" in payload:
            project["name"] = str(payload["name"]).strip()[:100]
        if "settings" in payload:
            try:
                project["settings"] = settings_dict(render_settings(payload["settings"]))
            except (ValueError, TypeError) as exc:
                return jsonify(error=str(exc)), 400
        project["updated"] = now()
        save_project(project)
    return jsonify(ok=True)


@app.delete("/api/projects/<project_id>")
def delete_project(project_id):
    with project_lock:
        project = load_project(project_id)
        if any(render_state(item["id"])["status"] == "running" for item in project["exports"]):
            return jsonify(error="already_rendering"), 409
        targets = []
        folder = project_dir(project_id)
        if folder.exists():
            targets.append(("project", folder))
        seen_renders = set()
        for item in project["exports"]:
            render_id = safe_id(item["id"])
            if render_id in seen_renders:
                continue
            seen_renders.add(render_id)
            render_folder = LOCAL / "renders" / render_id
            if render_folder.exists():
                targets.append((f"render-{render_id}", render_folder))
        trash_root = LOCAL / ".trash"
        trash_dir = trash_root / f"{project_id}-{uuid4().hex}"
        moved = []
        try:
            for _, src in targets:
                check_removable(src)
            trash_dir.mkdir(parents=True, exist_ok=True)
            for label, src in targets:
                dst = trash_dir / label
                src.rename(dst)
                moved.append((src, dst))
        except OSError:
            traceback.print_exc()
            for src, dst in reversed(moved):
                try:
                    if dst.exists() and not src.exists():
                        dst.rename(src)
                except OSError:
                    traceback.print_exc()
            unrestored = trash_dir.exists() and any(trash_dir.iterdir())
            if unrestored:
                return jsonify(error="deleteError", recovery_path=str(trash_dir)), 500
            if trash_dir.exists():
                try:
                    trash_dir.rmdir()
                    if trash_root.exists() and not any(trash_root.iterdir()):
                        trash_root.rmdir()
                except OSError:
                    pass
            return jsonify(error="deleteError"), 500
        for item in project["exports"]:
            jobs.pop(item["id"], None)
        try:
            shutil.rmtree(trash_dir)
            if trash_root.exists() and not any(trash_root.iterdir()):
                trash_root.rmdir()
        except OSError:
            traceback.print_exc()
    return jsonify(ok=True)


@app.post("/api/projects/<project_id>/assets/<kind>")
def upload_asset(project_id, kind):
    if kind not in FORMATS:
        abort(404)
    upload = request.files.get("file")
    suffix = Path(upload.filename or "").suffix.lower() if upload else ""
    if suffix not in FORMATS[kind]:
        return jsonify(error="unsupported_file"), 400
    folder = project_dir(project_id)
    with project_lock:
        project = load_project(project_id)
        previous = project["assets"].get(kind)
        filename = f"{kind}-{uuid4().hex}{suffix}"
        try:
            upload.save(folder / filename)
            project["assets"][kind] = {"name": Path(upload.filename).name, "file": filename}
            if kind == "video" and not project["name"]:
                project["name"] = Path(upload.filename).stem[:100]
            project["updated"] = now()
            save_project(project)
        except Exception:
            (folder / filename).unlink(missing_ok=True)
            raise
        if previous:
            (folder / previous["file"]).unlink(missing_ok=True)
        if kind == "video":
            (folder / "poster.jpg").unlink(missing_ok=True)
            still(folder / filename, folder / "poster.jpg")
        return jsonify(project_view(project))


@app.get("/api/projects/<project_id>/poster")
def project_poster(project_id):
    path = project_dir(project_id) / "poster.jpg"
    if not path.is_file():
        abort(404)
    return send_file(path, max_age=0)


@app.get("/api/projects/<project_id>/assets/<kind>")
def project_asset(project_id, kind):
    with project_lock:
        asset = load_project(project_id)["assets"].get(kind)
        if not asset:
            abort(404)
        return send_file(project_dir(project_id) / asset["file"], max_age=0)


@app.post("/api/projects/<project_id>/render")
def render_project(project_id):
    with project_lock:
        project = load_project(project_id)
        if set(project["assets"]) != set(FORMATS):
            return jsonify(error="missing_sources"), 400
        if any(render_state(item["id"])["status"] == "running" for item in project["exports"]):
            return jsonify(error="already_rendering"), 409
        job = uuid4().hex
        work = LOCAL / "renders" / job
        work.mkdir(parents=True)
        files = {}
        try:
            for kind, asset in project["assets"].items():
                path = project_dir(project_id) / asset["file"]
                files[kind] = work / f"{kind}{path.suffix}"
                os.link(path, files[kind])
            project["exports"].insert(0, {"id": job, "created": now()})
            project["updated"] = now()
            save_project(project)
        except Exception:
            shutil.rmtree(work)
            raise
        start_render(job, work, files, render_settings(project["settings"]))
        return jsonify(project_view(project)), 202


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.post("/api/render")
def submit():
    try:
        settings = render_settings(request.form)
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
    start_render(job, work, files, settings)
    return jsonify(status_url=url_for("status", job=job)), 202


@app.get("/api/render/<job>")
def status(job):
    state = render_state(job)
    if state["status"] == "interrupted":
        abort(404)
    return jsonify(state)


@app.get("/api/render/<job>/poster")
def output_poster(job):
    folder = LOCAL / "renders" / safe_id(job)
    video = folder / "corner-narrator.mp4"
    if not video.is_file():
        abort(404)
    path = folder / "poster.jpg"
    with project_lock:
        if not path.is_file():
            still(video, path)
        if not path.is_file():
            abort(404)
        return send_file(path)


@app.get("/api/render/<job>/video")
def output(job):
    if render_state(job)["status"] != "done":
        abort(404)
    return send_file(
        LOCAL / "renders" / job / "corner-narrator.mp4",
        mimetype="video/mp4", as_attachment=request.args.get("download") == "1",
        download_name="corner-narrator.mp4",
    )


if __name__ == "__main__":
    port = int(os.environ.get("CORNER_NARRATOR_PORT", "8765"))
    try:
        app.run(host="127.0.0.1", port=port)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            print(
                f"Port {port} is already in use. Run with another port, e.g. CORNER_NARRATOR_PORT={port + 1} python app.py",
                file=sys.stderr,
            )
            sys.exit(1)
        raise
