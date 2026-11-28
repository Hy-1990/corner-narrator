const byId = (id) => document.getElementById(id);
const form = byId("render-form");
const fields = form.elements;
const source = byId("source-video");
const voice = byId("voice-preview");
const result = byId("rendered-video");
const portrait = byId("portrait-preview");
const frame = byId("frame");
const bubble = byId("bubble");
const play = byId("play");
const seek = byId("seek");
const download = byId("download");
const renderButton = byId("render");
const urls = {};
const media = { video: source, voice, portrait };
const defaults = { size: .28, x: .90, y: .82, portrait_y: .33, offset: 0, from: 0, until: "" };
const settings = () => Object.fromEntries(Object.keys(defaults).map((name) => [name, Number(fields[name].value)]));
let mode = "layout";
let rendering = false;
let drag;

const clock = (seconds) => {
  const whole = Math.floor(seconds || 0);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
};
const activeVideo = () => mode === "layout" ? source : result;
const clamp = (value) => Math.max(0, Math.min(1, value));
const finiteDuration = (element) => Number.isFinite(element.duration) ? element.duration : 0;

function updateTransport() {
  const video = activeVideo();
  const duration = finiteDuration(video);
  seek.max = duration || 1;
  seek.value = video.currentTime;
  seek.disabled = play.disabled = !duration;
  play.firstElementChild.textContent = video.paused ? "▶" : "Ⅱ";
  play.setAttribute("aria-label", video.paused ? "Play preview" : "Pause preview");
  byId("clock").textContent = clock(video.currentTime) + " / " + clock(duration);
}

function updateLayout() {
  const { size, x, y, portrait_y, offset, from, until } = settings();
  const width = source.videoWidth || 1;
  const height = source.videoHeight || 1;
  const diameter = Math.min(width, height) * size;
  frame.style.setProperty("--ratio", width / height);
  bubble.style.setProperty("--diameter", 100 * diameter / width + "%");
  bubble.style.left = 100 * x * (width - diameter) / width + "%";
  bubble.style.top = 100 * y * (height - diameter) / height + "%";
  portrait.style.objectPosition = "50% " + 100 * portrait_y + "%";
  byId("size-value").value = Math.round(size * 100) + "%";
  const time = source.currentTime;
  const inRange = time >= Math.max(offset, from) &&
    (!until || time < until) && (!finiteDuration(voice) || time < offset + voice.duration);
  // Keep the portrait editable while paused, including before its scheduled entrance.
  bubble.hidden = !urls.portrait || (!source.paused && !inRange);
  bubble.style.opacity = inRange ? "1" : ".45";
}

function syncNarration() {
  if (mode !== "layout" || !urls.voice || !finiteDuration(voice)) return;
  const time = source.currentTime - settings().offset;
  if (time < 0 || time >= voice.duration || source.paused || source.seeking) {
    voice.pause();
    return;
  }
  if (Math.abs(time - voice.currentTime) > .12) voice.currentTime = time;
  if (voice.paused) voice.play().catch(() => {});
}

function showMode(next) {
  activeVideo().pause();
  voice.pause();
  mode = next;
  byId("layout-mode").setAttribute("aria-pressed", next === "layout");
  byId("output-mode").setAttribute("aria-pressed", next === "export");
  frame.hidden = next !== "layout" || !source.videoWidth;
  byId("empty").hidden = next !== "layout" || Boolean(source.videoWidth);
  result.hidden = next !== "export";
  updateLayout();
  updateTransport();
}

function showStatus(message, error = false) {
  const status = byId("status");
  status.hidden = !message;
  status.textContent = message;
  status.classList.toggle("error", error);
}

function ready() {
  renderButton.disabled = rendering || !Object.keys(media).every((kind) => fields[kind].files.length);
}

Object.entries(media).forEach(([kind, element]) => {
  fields[kind].addEventListener("change", () => {
    const file = fields[kind].files[0];
    if (!file) return;
    if (kind === "video" || kind === "voice") element.pause();
    if (urls[kind]) URL.revokeObjectURL(urls[kind]);
    element.src = urls[kind] = URL.createObjectURL(file);
    const name = document.querySelector('[data-name="' + kind + '"]');
    name.textContent = name.title = file.name;
    source.muted = Boolean(urls.voice);
    showStatus("");
    showMode("layout");
    ready();
  });
});

source.addEventListener("loadedmetadata", () => {
  byId("format").textContent = source.videoWidth + " × " + source.videoHeight;
  byId("format").hidden = false;
  if (mode === "layout") showMode("layout");
});
source.addEventListener("error", () => showStatus("This video cannot be previewed here. Try an H.264 MP4, or render it directly.", true));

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

byId("layout-mode").addEventListener("click", () => showMode("layout"));
byId("output-mode").addEventListener("click", () => showMode("export"));
byId("pick-video").addEventListener("click", () => fields.video.click());
play.addEventListener("click", () => {
  const video = activeVideo();
  if (video.paused) {
    if (video.ended) video.currentTime = 0;
    video.play().catch(() => showStatus("Preview could not be played.", true));
    if (video === source) syncNarration();
  } else {
    video.pause();
  }
});
seek.addEventListener("input", () => { activeVideo().currentTime = Number(seek.value); });
form.addEventListener("input", (event) => {
  if (event.target.type === "file") return;
  updateLayout();
  syncNarration();
});
byId("reset").addEventListener("click", () => {
  Object.entries(defaults).forEach(([key, value]) => { fields[key].value = value; });
  updateLayout();
  syncNarration();
});

function position(x, y) {
  fields.x.value = clamp(x).toFixed(4);
  fields.y.value = clamp(y).toFixed(4);
  updateLayout();
}

bubble.addEventListener("pointerdown", (event) => {
  if (rendering || event.button !== 0) return;
  source.pause();
  bubble.setPointerCapture(event.pointerId);
  const { x, y } = settings();
  drag = { x, y, originX: event.clientX, originY: event.clientY };
});
bubble.addEventListener("pointermove", (event) => {
  if (!drag) return;
  const area = frame.getBoundingClientRect();
  const diameter = bubble.getBoundingClientRect().width;
  position(drag.x + (event.clientX - drag.originX) / (area.width - diameter),
    drag.y + (event.clientY - drag.originY) / (area.height - diameter));
});
bubble.addEventListener("lostpointercapture", () => { drag = undefined; });
bubble.tabIndex = 0;
bubble.setAttribute("aria-label", "Presenter position. Use arrow keys to move the bubble.");
bubble.addEventListener("keydown", (event) => {
  const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (rendering || !offsets[event.key]) return;
  event.preventDefault();
  const [dx, dy] = offsets[event.key];
  const { x, y } = settings();
  position(x + dx * .02, y + dy * .02);
});

async function json(response) {
  if (response.status === 413) throw new Error("The selected files exceed the 2 GB total limit.");
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The local render server could not complete this request.");
  return data;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (rendering) return;
  const body = new FormData(form);
  if (!body.get("until")) body.set("until", "0");
  rendering = true;
  const locked = [...form.querySelectorAll("input, #reset")];
  locked.forEach((element) => { element.disabled = true; });
  ready();
  activeVideo().pause();
  showStatus("Reading source files…");
  try {
    const { status_url } = await json(await fetch("/api/render", { method: "POST", body }));
    while (true) {
      const state = await json(await fetch(status_url));
      if (state.status === "error") throw new Error(state.stage);
      showStatus(state.stage + (state.status === "running" ? "…" : ""));
      if (state.status === "done") {
        result.src = state.video_url;
        byId("output-mode").disabled = false;
        download.href = state.video_url + "?download=1";
        download.hidden = false;
        showMode("export");
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  } catch (error) {
    showStatus(error.message || "Video render failed.", true);
  } finally {
    rendering = false;
    locked.forEach((element) => { element.disabled = false; });
    ready();
  }
});
