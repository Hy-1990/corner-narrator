import { strings } from "./strings.js";
import { previewTransition } from "./preview-transition.js";

const originalFormats = {
  video: "MP4, MOV, WebM",
  voice: "WAV, MP3, M4A",
  portrait: "PNG, JPEG, WebP",
};
const ACCEPTED_EXT = {
  video: new Set([".mp4", ".mov", ".m4v", ".webm"]),
  voice: new Set([".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus"]),
  portrait: new Set([".jpg", ".jpeg", ".png", ".webp"]),
};

let language = localStorage.cornerLanguage || (navigator.language.startsWith("zh") ? "zh" : "en");
let theme = localStorage.cornerTheme || "system";
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const t = (key) => strings[key]?.[language === "zh" ? 1 : 0] || key;
const byId = (id) => document.getElementById(id);

const form = byId("render-form");
const fields = form.elements;
const source = byId("source-video");
const voice = byId("voice-preview");
const result = byId("rendered-video");
const frame = byId("frame");
const bubble = byId("bubble");
const portrait = new Image();
bubble.append(portrait);

const play = byId("play");
const seek = byId("seek");
const exportAudio = byId("export-audio");
const exportMute = byId("export-mute");
const exportVolume = byId("export-volume");
const monitor = byId("preview-monitor");
const stage = byId("stage");
const transitionPreview = previewTransition(stage);
const fullscreen = byId("fullscreen");
const fullscreenSiblings = [
  document.querySelector(".topbar"),
  document.querySelector(".workspace-heading"),
  document.querySelector(".inspector"),
  byId("history"),
];
const download = byId("download");
const renderButton = byId("render");
const coordHud = byId("coord-hud");
const coordInline = byId("coord-inline");
const guideCx = byId("guide-cx");
const guideCy = byId("guide-cy");
const trackVoice = byId("track-voice");
const trackBubble = byId("track-bubble");
const portraitSlotImg = byId("portrait-slot-img");

const urls = {};
const media = { video: source, voice, portrait };
const defaults = { size: 0.28, x: 0.90, y: 0.82, portrait_y: 0.33, offset: 0, from: 0, until: "", audio_mode: "narration" };
const settings = () => Object.fromEntries(
  Object.keys(defaults).map((name) => [name, name === "audio_mode" ? (fields[name].value || "narration") : Number(fields[name].value)]),
);
let previewMuted = false;
let previewVolumeLevel = 1;

let mode = "layout";
let rendering = false;
let drag;
let project;
let selectedExport;
let routeToken = 0;
let saveQueue = Promise.resolve();
let pending = 0;
let pollTimer;
let lastStatus = [];
let saveStateKey = "saved";
let startingRender = false;
let currentView;
let libraryData;
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");

const clock = (seconds) => {
  const whole = Math.floor(seconds || 0);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
};
const activeVideo = () => (mode === "layout" ? source : result);
const clamp = (value) => Math.max(0, Math.min(1, value));
const finiteDuration = (element) => (Number.isFinite(element.duration) ? element.duration : 0);

function updateRangeFill(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 1);
  const val = Number(input.value || 0);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--pct", clamp(pct / 100) * 100 + "%");
}

function applyAudioLevels() {
  const useBaseAudio = settings().audio_mode === "video";
  source.volume = previewVolumeLevel;
  voice.volume = previewVolumeLevel;
  result.volume = previewVolumeLevel;
  source.muted = previewMuted || (Boolean(urls.voice) && !useBaseAudio);
  voice.muted = previewMuted || useBaseAudio;
  result.muted = previewMuted;
}

function updateExportAudio() {
  applyAudioLevels();
  const volume = previewMuted ? 0 : Math.round(previewVolumeLevel * 100);
  const label = t(previewMuted ? "unmutePreview" : "mutePreview");
  exportVolume.value = volume;
  exportVolume.setAttribute("aria-valuetext", volume + "%");
  updateRangeFill(exportVolume);
  exportMute.setAttribute("aria-label", label);
  exportMute.title = label;
  exportAudio.classList.toggle("is-muted", previewMuted);
}

function updateTimelineOverlays() {
  const videoDur = finiteDuration(source);
  const voiceDur = finiteDuration(voice);
  if (mode !== "layout" || !videoDur) {
    trackVoice.hidden = true;
    trackBubble.hidden = true;
    return;
  }
  const { offset, from, until } = settings();
  if (voiceDur > 0) {
    const vStart = clamp(offset / videoDur);
    const vEnd = clamp((offset + voiceDur) / videoDur);
    trackVoice.hidden = vEnd <= vStart;
    trackVoice.style.left = vStart * 100 + "%";
    trackVoice.style.width = Math.max(0, vEnd - vStart) * 100 + "%";
  } else {
    trackVoice.hidden = true;
  }
  const bStart = clamp(Math.max(offset, from) / videoDur);
  const bEndRaw = Math.min(until || videoDur, videoDur, voiceDur ? offset + voiceDur : videoDur);
  const bEnd = clamp(bEndRaw / videoDur);
  trackBubble.hidden = !urls.portrait || bEnd <= bStart;
  trackBubble.style.left = bStart * 100 + "%";
  trackBubble.style.width = Math.max(0, bEnd - bStart) * 100 + "%";
}

function updateTransport() {
  const video = activeVideo();
  const duration = finiteDuration(video);
  seek.max = duration || 1;
  seek.value = video.currentTime;
  seek.disabled = play.disabled = !duration;
  seek.style.setProperty("--played", (duration ? (video.currentTime / duration) * 100 : 0) + "%");
  play.classList.toggle("is-playing", !video.paused);
  fullscreen.disabled = !duration && !expanded();
  updateFullscreenLabel();
  play.setAttribute("aria-label", video.paused ? t("play") : t("pause"));
  byId("clock").textContent = clock(video.currentTime) + " / " + clock(duration);
  exportAudio.hidden = !duration;
  updateTimelineOverlays();
}

function expanded() {
  return document.fullscreenElement === monitor || monitor.classList.contains("is-expanded");
}

function updateFullscreenLabel() {
  const label = t(expanded() ? "restore" : "maximize");
  fullscreen.setAttribute("aria-label", label);
  fullscreen.title = label + " (F)";
  monitor.classList.toggle("expanded-controls", expanded());
}

function setFallbackFullscreen(active) {
  monitor.classList.toggle("is-expanded", active);
  document.body.classList.toggle("preview-expanded", active);
  fullscreenSiblings.forEach((node) => { if (node) node.inert = active; });
  updateTransport();
}

async function exitPreviewFullscreen() {
  if (monitor.classList.contains("is-expanded")) setFallbackFullscreen(false);
  else if (document.fullscreenElement === monitor) await document.exitFullscreen();
}

async function toggleFullscreen() {
  if (fullscreen.disabled) return;
  if (expanded()) {
    await exitPreviewFullscreen();
    return;
  }
  try {
    if (!monitor.requestFullscreen) throw new Error("Fullscreen API unavailable");
    await monitor.requestFullscreen();
  } catch {
    setFallbackFullscreen(true);
  }
}

function chooseSegment(group, value) {
  const options = [...group.querySelectorAll("button[data-choice]")];
  const slot = options.findIndex((button) => button.dataset.choice === value);
  if (slot < 0) return;
  group.style.setProperty("--slot", slot);
  options.forEach((button, index) => {
    button.setAttribute("aria-pressed", String(index === slot));
  });
}

function updateCornerButtons(x, y) {
  const buttons = document.querySelectorAll("#corner-presets .corner-btn");
  buttons.forEach((btn) => {
    const [px, py] = btn.dataset.pos.split(",").map(Number);
    const active = Math.abs(x - px) < 0.03 && Math.abs(y - py) < 0.03;
    btn.setAttribute("aria-pressed", String(active));
  });
}

function updateLayout() {
  const { size, x, y, portrait_y, offset, from, until } = settings();
  const width = source.videoWidth || 1;
  const height = source.videoHeight || 1;
  const diameter = Math.min(width, height) * size;
  frame.style.setProperty("--ratio", width / height);
  bubble.style.setProperty("--diameter", (100 * diameter) / width + "%");
  bubble.style.left = (100 * x * (width - diameter)) / width + "%";
  bubble.style.top = (100 * y * (height - diameter)) / height + "%";
  portrait.style.objectPosition = "50% " + 100 * portrait_y + "%";

  byId("size-value").value = Math.round(size * 100) + "%";
  byId("framing-value").value = Math.round(portrait_y * 100) + "%";
  updateRangeFill(fields.size);
  updateRangeFill(fields.portrait_y);

  const pctX = Math.round(x * 100);
  const pctY = Math.round(y * 100);
  const pctD = Math.round(size * 100);
  coordInline.textContent = `${pctX}%, ${pctY}%`;
  coordHud.textContent = `X ${pctX}% · Y ${pctY}% · Ø ${pctD}%`;
  updateCornerButtons(x, y);

  const time = source.currentTime;
  const inRange =
    time >= Math.max(offset, from) &&
    (!until || time < until) &&
    (!finiteDuration(voice) || time < offset + voice.duration);
  bubble.hidden = !urls.portrait || (!source.paused && !inRange);
  bubble.style.opacity = inRange ? "1" : "0.42";
  updateTimelineOverlays();
}

function syncNarration() {
  applyAudioLevels();
  if (mode !== "layout" || !urls.voice || !finiteDuration(voice) || settings().audio_mode === "video") {
    voice.pause();
    return;
  }
  const time = source.currentTime - settings().offset;
  if (time < 0 || time >= voice.duration || source.paused || source.seeking) {
    voice.pause();
    return;
  }
  if (Math.abs(time - voice.currentTime) > 0.12) voice.currentTime = time;
  if (voice.paused) voice.play().catch(() => {});
}

function showMode(next, animate = false) {
  activeVideo().pause();
  voice.pause();
  chooseSegment(byId("preview-mode"), next);
  transitionPreview(() => {
    mode = next;
    frame.hidden = next !== "layout" || !source.videoWidth;
    byId("empty").hidden = next !== "layout" || Boolean(source.videoWidth);
    result.hidden = next !== "export";
    exportAudio.hidden = !finiteDuration(activeVideo());
    updateLayout();
    updateTransport();
    updateExportAudio();
  }, animate && next !== mode);
}

function showStatus(message, error = false) {
  lastStatus = [message, error];
  const status = byId("status");
  status.hidden = !message;
  status.textContent = message ? t(message) : "";
  status.classList.toggle("error", error);
}

function updateSlotCount() {
  const count = Object.keys(media).filter((kind) => project?.assets?.[kind]).length;
  byId("slot-progress").textContent = `${count} / 3`;
}

function ready() {
  updateSlotCount();
  renderButton.disabled =
    rendering ||
    startingRender ||
    pending > 0 ||
    !Object.keys(media).every((kind) => project?.assets?.[kind]);
}

function setAsset(kind, asset) {
  const element = media[kind];
  if (kind !== "portrait") element.pause();
  if (kind === "video") element.poster = asset?.poster || "";
  if (asset) element.src = asset.url;
  else {
    element.removeAttribute("src");
    if (kind !== "portrait") element.load();
  }
  urls[kind] = asset?.url;

  const row = document.querySelector(`.media-field[data-drop="${kind}"]`);
  row?.classList.toggle("has-file", Boolean(asset));
  const name = document.querySelector('[data-name="' + kind + '"]');
  name.textContent = asset?.name || originalFormats[kind];
  name.title = asset?.name || "";

  if (kind === "portrait") {
    const badgeIcon = document.querySelector("#portrait-thumb-badge .icon");
    if (asset?.url) {
      portraitSlotImg.src = asset.url;
      portraitSlotImg.hidden = false;
      if (badgeIcon) badgeIcon.style.display = "none";
    } else {
      portraitSlotImg.removeAttribute("src");
      portraitSlotImg.hidden = true;
      if (badgeIcon) badgeIcon.style.display = "";
    }
  }
  applyAudioLevels();
  updateSlotCount();
}

function setSaveState(key) {
  saveStateKey = key;
  byId("save-state").textContent = t(key);
}

function enqueue(task, failure = "saveError") {
  const origin = project;
  pending += 1;
  setSaveState("saving");
  ready();
  const job = saveQueue.then(task);
  saveQueue = job.catch(() => {});
  job
    .then(
      () => { if (project === origin) setSaveState("saved"); },
      (error) => {
        if (project !== origin) return;
        setSaveState("saveError");
        const key = failure === "saveError" ? failure : (error.message in strings ? error.message : failure);
        showStatus(key, true);
      },
    )
    .finally(() => {
      pending -= 1;
      if (pending && project === origin) setSaveState("saving");
      ready();
    });
  return job;
}

function saveChanges(payload) {
  if (!project) return;
  const id = project.id;
  enqueue(() =>
    api("/api/projects/" + id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  );
}

function uploadSourceFile(kind, file) {
  const origin = project;
  if (!file || !origin) return;
  const body = new FormData();
  body.set("file", file);
  showStatus("uploading");
  enqueue(async () => {
    const saved = await api("/api/projects/" + origin.id + "/assets/" + kind, { method: "POST", body });
    if (project !== origin) return;
    project.assets[kind] = saved.assets[kind];
    if (!byId("project-name").value) byId("project-name").value = saved.name;
    setAsset(kind, saved.assets[kind]);
    if (kind === "video") {
      frame.hidden = true;
      byId("empty").hidden = false;
      byId("format").hidden = true;
    }
    showStatus("");
    showMode("layout");
  }, "uploadError");
}

function inferKind(filename) {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = filename.slice(dot).toLowerCase();
  for (const [kind, set] of Object.entries(ACCEPTED_EXT)) {
    if (set.has(ext)) return kind;
  }
  return null;
}

Object.keys(media).forEach((kind) => {
  fields[kind].addEventListener("change", () => {
    const file = fields[kind].files[0];
    fields[kind].value = "";
    if (file) uploadSourceFile(kind, file);
  });

  const dropRow = document.querySelector(`.media-field[data-drop="${kind}"]`);
  if (!dropRow) return;
  ["dragenter", "dragover"].forEach((ev) => {
    dropRow.addEventListener(ev, (e) => {
      e.preventDefault();
      dropRow.classList.add("is-drop-target");
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    dropRow.addEventListener(ev, () => dropRow.classList.remove("is-drop-target"));
  });
  dropRow.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file) uploadSourceFile(kind, file);
  });
});

// Drag-and-drop directly onto the video stage (auto-detects video/voice/portrait)
["dragenter", "dragover"].forEach((ev) => {
  stage.addEventListener(ev, (e) => {
    if (!project) return;
    e.preventDefault();
    stage.classList.add("is-drop-target");
  });
});
["dragleave", "drop"].forEach((ev) => {
  stage.addEventListener(ev, () => stage.classList.remove("is-drop-target"));
});
stage.addEventListener("drop", (e) => {
  if (!project) return;
  e.preventDefault();
  const dropped = [...(e.dataTransfer?.files || [])];
  for (const file of dropped) {
    const kind = inferKind(file.name);
    if (kind) uploadSourceFile(kind, file);
  }
});

source.addEventListener("loadedmetadata", () => {
  byId("format").textContent = source.videoWidth + " × " + source.videoHeight;
  byId("format").hidden = false;
  if (project && mode === "layout") showMode("layout");
});
source.addEventListener("error", () => { if (urls.video) showStatus("previewError", true); });
voice.addEventListener("loadedmetadata", updateTimelineOverlays);

[source, result].forEach((video) => {
  ["loadedmetadata", "timeupdate", "play", "pause", "ended", "seeking", "seeked"].forEach((event) => {
    video.addEventListener(event, () => {
      if (activeVideo() !== video) return;
      updateTransport();
      if (video === source) {
        updateLayout();
        syncNarration();
      }
    });
  });
});

function togglePlayback() {
  const video = activeVideo();
  if (!finiteDuration(video)) return;
  if (video.paused) {
    if (video.ended) video.currentTime = 0;
    video.play().catch(() => showStatus("playError", true));
    if (video === source) syncNarration();
  } else {
    video.pause();
  }
}

byId("layout-mode").addEventListener("click", () => showMode("layout", true));
byId("output-mode").addEventListener("click", () => showMode("export", true));
byId("pick-video").addEventListener("click", () => fields.video.click());
play.addEventListener("click", togglePlayback);
seek.addEventListener("input", () => { activeVideo().currentTime = Number(seek.value); });
exportMute.addEventListener("click", () => {
  previewMuted = !previewMuted;
  updateExportAudio();
});
exportVolume.addEventListener("input", () => {
  const volume = Number(exportVolume.value) / 100;
  if (volume > 0) previewVolumeLevel = volume;
  previewMuted = volume === 0;
  updateExportAudio();
});

byId("audio-mode").addEventListener("click", (event) => {
  const option = event.target.closest("[data-choice]");
  if (!option || rendering) return;
  const next = option.dataset.choice;
  if (fields.audio_mode.value === next) return;
  fields.audio_mode.value = next;
  chooseSegment(byId("audio-mode"), next);
  applyAudioLevels();
  syncNarration();
  saveChanges({ settings: settings() });
});

form.addEventListener("input", (event) => {
  if (event.target.type === "file") return;
  updateLayout();
  syncNarration();
});
form.addEventListener("change", (event) => {
  if (event.target.name in defaults && event.target.checkValidity()) {
    saveChanges({ settings: settings() });
  }
});

byId("corner-presets").addEventListener("click", (event) => {
  const btn = event.target.closest(".corner-btn");
  if (!btn || rendering) return;
  const [x, y] = btn.dataset.pos.split(",").map(Number);
  position(x, y);
  saveChanges({ settings: settings() });
});

byId("reset").addEventListener("click", () => {
  Object.entries(defaults).forEach(([key, value]) => {
    if (key !== "audio_mode") fields[key].value = value;
  });
  applyAudioLevels();
  updateLayout();
  syncNarration();
  saveChanges({ settings: settings() });
});

function position(x, y) {
  fields.x.value = clamp(x).toFixed(4);
  fields.y.value = clamp(y).toFixed(4);
  updateLayout();
}

function snapAxis(value, disableSnap) {
  if (disableSnap) return { value, snappedCenter: false };
  const threshold = 0.025;
  if (Math.abs(value - 0.5) < threshold) return { value: 0.5, snappedCenter: true };
  if (Math.abs(value - 0.1) < 0.02) return { value: 0.1, snappedCenter: false };
  if (Math.abs(value - 0.9) < 0.02) return { value: 0.9, snappedCenter: false };
  if (Math.abs(value - 0.82) < 0.02) return { value: 0.82, snappedCenter: false };
  return { value, snappedCenter: false };
}

bubble.addEventListener("pointerdown", (event) => {
  if (rendering || event.button !== 0) return;
  source.pause();
  bubble.setPointerCapture(event.pointerId);
  frame.classList.add("is-dragging");
  coordHud.hidden = false;
  const { x, y } = settings();
  drag = { x, y, originX: event.clientX, originY: event.clientY };
});

bubble.addEventListener("pointermove", (event) => {
  if (!drag) return;
  const area = frame.getBoundingClientRect();
  const diameter = bubble.getBoundingClientRect().width;
  const denomX = Math.max(1, area.width - diameter);
  const denomY = Math.max(1, area.height - diameter);
  const rawX = clamp(drag.x + (event.clientX - drag.originX) / denomX);
  const rawY = clamp(drag.y + (event.clientY - drag.originY) / denomY);
  const sx = snapAxis(rawX, event.altKey);
  const sy = snapAxis(rawY, event.altKey);
  guideCx.classList.toggle("active", sx.snappedCenter);
  guideCy.classList.toggle("active", sy.snappedCenter);
  position(sx.value, sy.value);
});

bubble.addEventListener("lostpointercapture", () => {
  frame.classList.remove("is-dragging");
  coordHud.hidden = true;
  guideCx.classList.remove("active");
  guideCy.classList.remove("active");
  if (drag) saveChanges({ settings: settings() });
  drag = undefined;
});
bubble.tabIndex = 0;

bubble.addEventListener("keydown", (event) => {
  const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (rendering || !offsets[event.key]) return;
  event.preventDefault();
  const [dx, dy] = offsets[event.key];
  const step = event.shiftKey ? 0.005 : 0.02;
  const { x, y } = settings();
  position(x + dx * step, y + dy * step);
  saveChanges({ settings: settings() });
});

async function api(path, options) {
  const response = await fetch(path, { cache: "no-store", ...options });
  if (response.status === 413) throw new Error("tooLarge");
  if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("requestError");
  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.error || "requestError");
    if (data.recovery_path) err.recoveryPath = data.recovery_path;
    throw err;
  }
  return data;
}

function date(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function showProgress(item) {
  byId("render-progress").hidden = !item;
  if (!item) return;
  const stageEl = byId("render-stage");
  const label = t(item.stage);
  if (stageEl.textContent !== label) stageEl.textContent = label;
  const meter = byId("progress-meter");
  const fraction = item.fraction;
  if (Number.isFinite(fraction)) meter.value = Math.floor(100 * fraction);
  else meter.removeAttribute("value");
  const startedAt = Date.parse(item.created);
  byId("render-percent").value = Number.isFinite(fraction)
    ? meter.value + "%"
    : Number.isFinite(startedAt)
      ? clock(Math.max(0, (Date.now() - startedAt) / 1000))
      : "";
}

function openExport(item, preview = true) {
  selectedExport = item.id;
  if (result.getAttribute("src") !== item.video_url) {
    result.poster = item.poster_url || "";
    result.src = item.video_url;
  }
  byId("output-mode").disabled = false;
  download.href = item.video_url + "?download=1";
  download.hidden = false;
  if (preview) showMode("export", true);
}

function paintExports(exports, previous) {
  const active = exports.find((item) => item.status === "running");
  rendering = Boolean(active);
  ready();
  showProgress(active);
  if (!active && previous) {
    const finished = exports.find((item) => item.id === previous);
    if (finished?.status === "done") {
      showStatus("done");
      openExport(finished);
    } else if (finished?.status === "error") {
      showStatus(finished.error || "error", true);
    }
  }
  const last = exports.find((item) => item.status === "done");
  if (last && !selectedExport) openExport(last, false);
  byId("history").hidden = !exports.length;
  const container = byId("export-list");
  const signature = JSON.stringify([language, selectedExport, exports.map(({ id, status }) => [id, status])]);
  if (container.dataset.signature === signature) return;
  container.dataset.signature = signature;
  container.replaceChildren(
    ...exports.map((item) => {
      const row = element("div", "export-row");
      const formattedDate = date(item.created);
      const time = element("time", "", formattedDate);
      if (formattedDate) time.dateTime = item.created;
      row.append(time);
      if (item.status === "done") {
        const action = element("button", "", t("openExport"));
        action.type = "button";
        action.setAttribute("aria-pressed", item.id === selectedExport);
        action.addEventListener("click", () => {
          openExport(item);
          paintExports(exports);
          container.querySelector('[aria-pressed="true"]')?.focus();
        });
        row.append(action);
      } else {
        row.append(element("span", "", t(item.status)));
      }
      return row;
    }),
  );
}

function card(item, legacy = false) {
  const link = element("a", "project-card");
  link.href = legacy ? "#/exports/" + item.id : "#/projects/" + item.id;
  const cover = element("div", "project-cover");
  const exported = legacy ? item : item.exports.find((entry) => entry.status === "done");
  const mediaUrl = exported?.video_url || item.assets?.video?.url;
  const poster = exported?.poster_url || (!exported && item.assets?.video?.poster);

  if (poster) {
    const photo = document.createElement("img");
    photo.src = poster;
    photo.alt = "";
    photo.loading = "lazy";
    cover.append(photo);
  } else if (mediaUrl) {
    const clip = document.createElement("video");
    clip.src = mediaUrl + "#t=0.15";
    clip.preload = "metadata";
    clip.muted = true;
    clip.playsInline = true;
    clip.setAttribute("aria-hidden", "true");
    cover.append(clip);
  } else {
    const diagram = element("div", "empty-diagram on-dark");
    diagram.innerHTML = '<span class="empty-screen"></span><span class="empty-bubble"></span>';
    diagram.setAttribute("aria-hidden", "true");
    cover.append(diagram);
  }

  if (!exported && item.assets?.portrait) {
    const photo = document.createElement("img");
    photo.src = item.assets.portrait.url;
    photo.alt = "";
    photo.dataset.portrait = "";
    cover.append(photo);
  }

  const body = element("div", "project-card-body");
  body.append(element("strong", "project-card-title", legacy ? t("earlierExport") : item.name || t("untitled")));
  const meta = element("div", "project-card-meta");
  const running = !legacy && item.exports.some((entry) => entry.status === "running");
  const stateKey = running ? "running" : exported ? "completed" : "draft";
  if (!legacy) {
    const tag = element("span", "state-tag");
    tag.dataset.state = stateKey;
    tag.append(element("span", "state-dot"), document.createTextNode(t(stateKey)));
    meta.append(tag);
  }
  const timestamp = item.updated || item.created;
  const formattedDate = date(timestamp);
  if (formattedDate) {
    const time = element("time", "", formattedDate);
    time.dateTime = timestamp;
    meta.append(time);
  }
  body.append(meta);
  link.append(cover, body);
  if (!legacy && !running) {
    const del = document.createElement("button");
    del.type = "button";
    del.className = "card-delete";
    del.setAttribute("aria-label", t("deleteProject"));
    del.title = t("deleteProject");
    del.innerHTML = '<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.2 4.5V3.2c0-.4.3-.7.7-.7h2.2c.4 0 .7.3.7.7v1.3M5 4.5l.6 8.2c0 .5.4.8.9.8h3c.5 0 .9-.3.9-.8L11 4.5"/></svg>';
    del.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const projectTitle = item.name || t("untitled");
      if (!confirm(t("deleteConfirm").replace("{name}", projectTitle))) return;
      del.disabled = true;
      try {
        await api("/api/projects/" + item.id, { method: "DELETE" });
        await refreshLibrary(routeToken);
      } catch (err) {
        const key = err.recoveryPath ? "deleteRollbackError" : (err.message in strings ? err.message : "deleteError");
        setLibraryMessage(key, err.recoveryPath || "");
        del.disabled = false;
      }
    });
    link.append(del);
  }
  return link;
}

function paintLibrary(data) {
  libraryData = data;
  const count = data.projects.length;
  const countEl = byId("project-count");
  countEl.hidden = count === 0;
  if (count > 0) {
    countEl.textContent = count === 1 ? t("countOne") : `${count} ${t("countMany")}`;
  }
  byId("project-list").replaceChildren(...data.projects.map((item) => card(item)));
  byId("library-empty").hidden = Boolean(count);
  byId("legacy").hidden = !data.legacy.length;
  byId("legacy-list").replaceChildren(...data.legacy.map((item) => card(item, true)));
}

function setLibraryMessage(key, detail = "") {
  byId("library-message").hidden = !key;
  const text = key ? t(key) : "";
  byId("library-message").textContent = detail ? `${text} ${detail}` : text;
}

function paintNavigation() {
  const editing = currentView === "editor";
  const viewingLegacy = currentView === "legacy-view";
  const inSubView = editing || viewingLegacy;
  byId("crumb-sep").hidden = !inSubView;
  byId("crumb-home").hidden = !inSubView;
  byId("crumb-sep-2").hidden = !inSubView;
  const crumb = byId("breadcrumb-current");
  crumb.hidden = !inSubView;
  if (editing) crumb.textContent = byId("project-name").value.trim() || t("untitled");
  else if (viewingLegacy) crumb.textContent = t("earlierExport");
}

function applyPreferences() {
  const appearance = theme === "system" ? (systemTheme.matches ? "dark" : "light") : theme;
  document.documentElement.dataset.theme = appearance;
  document.querySelector('meta[name="theme-color"]').content = appearance === "dark" ? "#0f1012" : "#f6f6f3";
  document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  chooseSegment(byId("theme"), theme);
  chooseSegment(byId("language"), language);
  byId("project-name").placeholder = t("untitled");
  byId("project-name").setAttribute("aria-label", t("projectName"));
  document.querySelectorAll(".back-link").forEach((el) => el.setAttribute("aria-label", t("back")));
  bubble.setAttribute("aria-label", t("moveBubble"));
  bubble.title = t("moveBubble");
  portrait.alt = t("portraitAlt");
  document.querySelectorAll("[data-t]").forEach((node) => { node.textContent = t(node.dataset.t); });
  document.querySelectorAll("[data-label]").forEach((node) => { node.setAttribute("aria-label", t(node.dataset.label)); });
  document.querySelectorAll("[data-placeholder]").forEach((node) => { node.placeholder = t(node.dataset.placeholder); });
  if (!byId("library").hidden && libraryData) paintLibrary(libraryData);
  if (project) {
    setSaveState(saveStateKey);
    if (lastStatus.length) showStatus(...lastStatus);
    paintExports(project.exports);
  }
  updateTransport();
  updateExportAudio();
  paintNavigation();
}

function revealView(name) {
  const previous = currentView;
  currentView = name;
  for (const id of ["library", "editor", "legacy-view"]) byId(id).hidden = name !== id;
  paintNavigation();
  if (previous && previous !== name && !motionPreference.matches) {
    const panel = byId(name);
    panel.getAnimations().forEach((animation) => animation.cancel());
    panel.animate(
      [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }
}

async function route() {
  const token = ++routeToken;
  clearTimeout(pollTimer);
  if (expanded()) await exitPreviewFullscreen();
  if (token !== routeToken) return;
  source.pause();
  voice.pause();
  result.pause();
  const legacyVideo = byId("legacy-view").querySelector("video");
  legacyVideo.pause();
  legacyVideo.removeAttribute("src");
  legacyVideo.load();
  const path = location.hash.slice(1) || "/";
  project = undefined;
  selectedExport = undefined;
  try {
    await saveQueue;
    if (token !== routeToken) return;
    if (path.startsWith("/projects/")) {
      const id = path.split("/")[2];
      const saved = await api("/api/projects/" + id);
      if (token !== routeToken) return;
      project = saved;
      byId("project-name").value = saved.name;
      Object.entries(saved.settings).forEach(([key, value]) => {
        if (fields[key]) fields[key].value = key === "until" && !value ? "" : value;
      });
      chooseSegment(byId("audio-mode"), fields.audio_mode.value || "narration");
      Object.keys(media).forEach((kind) => setAsset(kind, saved.assets[kind]));
      byId("format").hidden = true;
      result.removeAttribute("src");
      result.removeAttribute("poster");
      result.load();
      byId("output-mode").disabled = true;
      download.hidden = true;
      showStatus("");
      setSaveState("saved");
      revealView("editor");
      showMode("layout");
      paintExports(saved.exports);
      if (saved.exports.some((item) => item.status === "running")) schedulePoll(saved);
      return;
    }
    if (path.startsWith("/exports/")) {
      const data = await api("/api/render/" + path.split("/")[2]);
      if (token !== routeToken) return;
      if (!data.video_url) throw new Error("loadError");
      legacyVideo.src = data.video_url;
      byId("legacy-download").href = data.video_url + "?download=1";
      revealView("legacy-view");
      return;
    }
    revealView("library");
    setLibraryMessage("loading");
    await refreshLibrary(token);
  } catch {
    if (token === routeToken) {
      revealView("library");
      setLibraryMessage("loadError");
    }
  }
}

async function refreshLibrary(token) {
  const data = await api("/api/projects");
  if (token !== routeToken) return;
  const signature = (list) =>
    JSON.stringify(list?.projects.map(({ id, name, updated, exports }) =>
      [id, name, updated, exports.map(({ id, status }) => [id, status])]));
  if (signature(libraryData) !== signature(data) || !libraryData || libraryData.legacy.length !== data.legacy.length) {
    paintLibrary(data);
  }
  setLibraryMessage("");
  if (data.projects.some((entry) => entry.exports.some((item) => item.status === "running"))) {
    pollTimer = setTimeout(
      () => refreshLibrary(token).catch(() => { if (token === routeToken) setLibraryMessage("requestError"); }),
      1500,
    );
  }
}

function schedulePoll(origin) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    if (project !== origin) return;
    const previous = origin.exports.find((item) => item.status === "running")?.id;
    try {
      const data = await api("/api/projects/" + origin.id);
      if (project !== origin) return;
      origin.exports = data.exports;
      paintExports(origin.exports, previous);
      if (rendering) schedulePoll(origin);
    } catch {
      if (project !== origin) return;
      showStatus("requestError", true);
      schedulePoll(origin);
    }
  }, 420);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!project || renderButton.disabled) return;
  const origin = project;
  startingRender = true;
  ready();
  activeVideo().pause();
  showStatus("preparingRequest");
  try {
    await api("/api/projects/" + origin.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: settings() }),
    });
    const data = await api("/api/projects/" + origin.id + "/render", { method: "POST" });
    if (project !== origin) return;
    origin.exports = data.exports;
    showStatus("");
    paintExports(origin.exports);
    schedulePoll(origin);
  } catch (error) {
    if (project === origin) showStatus(error.message, true);
  } finally {
    startingRender = false;
    ready();
  }
});

async function createProject() {
  const button = byId("new-project");
  if (button.disabled) return;
  button.disabled = true;
  try {
    const saved = await api("/api/projects", { method: "POST" });
    location.hash = "/projects/" + saved.id;
  } catch {
    setLibraryMessage("requestError");
  } finally {
    button.disabled = false;
  }
}

byId("new-project").addEventListener("click", createProject);
byId("project-name").addEventListener("input", paintNavigation);
byId("project-name").addEventListener("change", (event) => saveChanges({ name: event.target.value }));
byId("project-name").addEventListener("keydown", (event) => { if (event.key === "Enter") event.target.blur(); });
byId("language").addEventListener("click", (event) => {
  const option = event.target.closest("[data-choice]");
  if (!option) return;
  language = localStorage.cornerLanguage = option.dataset.choice;
  applyPreferences();
});
byId("theme").addEventListener("click", (event) => {
  const option = event.target.closest("[data-choice]");
  if (!option) return;
  theme = localStorage.cornerTheme = option.dataset.choice;
  applyPreferences();
});
fullscreen.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", updateTransport);
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && monitor.classList.contains("is-expanded")) {
    setFallbackFullscreen(false);
    return;
  }
  if (byId("editor").hidden || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (event.code === "Space" && !event.repeat) {
    event.preventDefault();
    togglePlayback();
    return;
  }
  if (event.key.toLowerCase() === "f" && !event.repeat) {
    event.preventDefault();
    toggleFullscreen();
  }
});
systemTheme.addEventListener("change", applyPreferences);
window.addEventListener("hashchange", route);
applyPreferences();
route();
