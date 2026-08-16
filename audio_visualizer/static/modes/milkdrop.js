const BUTTERCHURN_SCRIPT = "/static/vendor/butterchurn.min.js";
const PRESETS_SCRIPT = "/static/vendor/butterchurnPresetsMD1.min.js";
const FFT_SIZE = 1024;
const PRESET_SECONDS_MIN = 28;
const PRESET_SECONDS_SPREAD = 24;
const PCM_BLEND = 0.22;
const INTENSITY = 0.62;

let libsPromise = null;

function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(script);
  });
}

function loadMilkdropLibraries() {
  if (!libsPromise) {
    libsPromise = loadScript(BUTTERCHURN_SCRIPT, "butterchurn")
      .then(() => loadScript(PRESETS_SCRIPT, "butterchurnPresetsMD1"));
  }
  return libsPromise;
}

function presetsApi() {
  const api = window.butterchurnPresetsMD1;
  return api?.default ?? api;
}

function butterchurnApi() {
  const api = window.butterchurn;
  return api?.default ?? api;
}

function chooseIndex(length, current = -1) {
  if (length <= 1) return 0;
  let next = Math.floor(Math.random() * length);
  if (next === current) next = (next + 1) % length;
  return next;
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function sampleWaveform(waveform, index) {
  if (!waveform?.length) return 0;
  const last = waveform.length - 1;
  const position = (index / (FFT_SIZE - 1)) * last;
  const i0 = Math.floor(position);
  const i1 = Math.min(last, i0 + 1);
  const frac = position - i0;
  return (waveform[i0] || 0) * (1 - frac) + (waveform[i1] || 0) * frac;
}

function softLimit(sample, drive = 1) {
  const driven = sample * drive;
  const ceiling = Math.tanh(drive);
  return ceiling > 0 ? Math.tanh(driven) / ceiling : 0;
}

const CLEAN_FRAME_EQS = [
  "a.rot=0;",
  "a.cx=0.5;",
  "a.cy=0.5;",
  "a.dx=0;",
  "a.dy=0;",
  "a.sx=1;",
  "a.sy=1;",
  "a.warp*=0.35;",
  "a.zoomexp=1;",
  "a.mv_a=0;",
  "a.wave_a=0;",
  "a.bmotionvectorson=0;",
  "a.decay=Math.min(a.decay,0.935);",
].join("");

const CLEAN_PIXEL_EQS = [
  "a.zoom=1+0.12*(a.zoom-1);",
  "a.rot=0;",
  "a.cx=0.5;",
  "a.cy=0.5;",
].join("");

function tamePreset(preset) {
  const copy = JSON.parse(JSON.stringify(preset));
  const base = copy.baseVals || {};
  const zoom = typeof base.zoom === "number" ? base.zoom : 1;

  copy.baseVals = {
    ...base,
    rot: 0,
    cx: 0.5,
    cy: 0.5,
    dx: 0,
    dy: 0,
    sx: 1,
    sy: 1,
    zoom: Math.min(1.008, Math.max(0.992, zoom)),
    warp: Math.min(base.warp ?? 0.01, 0.018),
    decay: Math.min(base.decay ?? 0.96, 0.935),
    darken_center: 1,
    wave_brighten: 0,
    wave_a: 0,
    wave_dots: 0,
    echo_zoom: 1,
    echo_alpha: 0,
    bmotionvectorson: 0,
    mv_a: 0,
    mv_l: 0,
    mv_x: 1,
    mv_y: 1,
  };
  copy.frame_eqs_str = `${copy.frame_eqs_str || ""}${CLEAN_FRAME_EQS}`;
  copy.pixel_eqs_str = `${copy.pixel_eqs_str || ""}${CLEAN_PIXEL_EQS}`;

  for (const shape of copy.shapes || []) {
    if (!shape.baseVals) shape.baseVals = {};
    shape.baseVals.enabled = 0;
    shape.frame_eqs_str = "";
    shape.init_eqs_str = "";
    delete shape.init_eqs;
    delete shape.frame_eqs;
  }

  for (const wave of copy.waves || []) {
    if (!wave.baseVals) wave.baseVals = {};
    wave.baseVals.enabled = 0;
    wave.frame_eqs_str = "";
    wave.point_eqs_str = "";
    wave.init_eqs_str = "";
    delete wave.init_eqs;
    delete wave.frame_eqs;
    delete wave.point_eqs;
  }

  delete copy.init_eqs;
  delete copy.frame_eqs;
  delete copy.pixel_eqs;
  return copy;
}

export function createMilkdropSystem(canvas, { onPresetChange } = {}) {
  const timeByteArray = new Uint8Array(FFT_SIZE);
  const timeByteArrayL = new Uint8Array(FFT_SIZE);
  const timeByteArrayR = new Uint8Array(FFT_SIZE);
  const blendedPcm = new Float32Array(FFT_SIZE);

  let visualizer = null;
  let presets = {};
  let presetNames = [];
  let presetIndex = -1;
  let presetName = "";
  let width = 1;
  let height = 1;
  let loadPromise = null;
  let nextPresetAt = 0;
  let error = null;
  let previousChecksum = 0;
  let audioDebug = {
    source: "none",
    range: 0,
    rms: 0,
    changed: 0,
    checksum: 0,
  };

  function notifyPreset() {
    onPresetChange?.(presetName);
  }

  function scheduleNextPreset(time) {
    nextPresetAt = time + PRESET_SECONDS_MIN + Math.random() * PRESET_SECONDS_SPREAD;
  }

  function loadPreset(index, blendTime = 3.5) {
    if (!visualizer || !presetNames.length) return;
    presetIndex = ((index % presetNames.length) + presetNames.length) % presetNames.length;
    presetName = presetNames[presetIndex];
    visualizer.loadPreset(presets[presetName], blendTime);
    notifyPreset();
  }

  function ensureLoaded(time = 0) {
    if (visualizer || error) return loadPromise;
    if (!loadPromise) {
      loadPromise = loadMilkdropLibraries()
        .then(() => {
          const butterchurn = butterchurnApi();
          if (!butterchurn?.createVisualizer) {
            throw new Error("Butterchurn visualizer is unavailable");
          }
          const api = presetsApi();
          if (!api?.getPresets) {
            throw new Error("Butterchurn preset pack is unavailable");
          }

          visualizer = butterchurn.createVisualizer(null, canvas, {
            width,
            height,
            meshWidth: 24,
            meshHeight: 18,
            textureRatio: 1,
          });
          const rawPresets = api.getPresets();
          presets = {};
          for (const [name, preset] of Object.entries(rawPresets)) {
            presets[name] = tamePreset(preset);
          }
          presetNames = Object.keys(presets).sort();
          if (!presetNames.length) throw new Error("No MilkDrop presets loaded");
          loadPreset(chooseIndex(presetNames.length), 0);
          scheduleNextPreset(time);
        })
        .catch((err) => {
          error = err;
          console.error(err);
        });
    }
    return loadPromise;
  }

  function fillAudio(audio) {
    const pcm = audio.pcm;
    const hasPcm = pcm?.length >= FFT_SIZE;
    const waveform = audio.waveform || [];
    const level = audio.macroLevel ?? audio.level ?? 0;
    const drive = INTENSITY * (0.72 + level * 0.42 + (audio.transient || 0) * 0.18);
    let minSample = 1;
    let maxSample = -1;
    let sumSq = 0;
    let checksum = 0;

    for (let i = 0; i < FFT_SIZE; i += 1) {
      const raw = hasPcm ? pcm[i] : sampleWaveform(waveform, i);
      blendedPcm[i] = blendedPcm[i] * PCM_BLEND + raw * (1 - PCM_BLEND);
      const sample = softLimit(blendedPcm[i], drive);
      const byte = clampByte(128 + sample * 127);
      minSample = Math.min(minSample, sample);
      maxSample = Math.max(maxSample, sample);
      sumSq += sample * sample;
      checksum = (checksum + byte * ((i % 37) + 1)) % 1000000;
      timeByteArray[i] = byte;
      timeByteArrayL[i] = byte;
      timeByteArrayR[i] = byte;
    }

    audioDebug = {
      source: hasPcm ? "pcm" : waveform.length ? "waveform" : "silent",
      range: Number((maxSample - minSample).toFixed(4)),
      rms: Number(Math.sqrt(sumSq / FFT_SIZE).toFixed(4)),
      changed: previousChecksum ? Math.abs(checksum - previousChecksum) : 0,
      checksum,
    };
    previousChecksum = checksum;
  }

  function render(audio, time) {
    ensureLoaded(time);
    if (!visualizer) return;

    fillAudio(audio);
    if (time >= nextPresetAt && (audio.macroLevel || audio.level || 0) > 0.05) {
      loadPreset(chooseIndex(presetNames.length, presetIndex), 4.2);
      scheduleNextPreset(time);
    }

    visualizer.render({
      audioLevels: { timeByteArray, timeByteArrayL, timeByteArrayR },
      elapsedTime: time,
    });
  }

  function setSize(w, h) {
    width = Math.max(1, Math.floor(w));
    height = Math.max(1, Math.floor(h));
    visualizer?.setRendererSize(width, height);
  }

  function nextPreset(direction = 1) {
    ensureLoaded();
    if (!presetNames.length) return;
    loadPreset(presetIndex + direction, 2.4);
    scheduleNextPreset(performance.now() * 0.001);
  }

  function randomPreset() {
    ensureLoaded();
    if (!presetNames.length) return;
    loadPreset(chooseIndex(presetNames.length, presetIndex), 2.4);
    scheduleNextPreset(performance.now() * 0.001);
  }

  return {
    setSize,
    render,
    nextPreset,
    randomPreset,
    get presetName() { return presetName; },
    get ready() { return Boolean(visualizer); },
    get error() { return error; },
    get audioDebug() { return audioDebug; },
  };
}
