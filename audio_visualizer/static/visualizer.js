const scopeCanvas = document.querySelector("#gl");
const scopeCtx = scopeCanvas.getContext("2d", { alpha: false });
const phosphorCanvas = document.createElement("canvas");
const phosphorCtx = phosphorCanvas.getContext("2d", { alpha: false });
scopeCanvas.tabIndex = 0;

const gainInput = document.querySelector("#gain");
const modeSelect = document.querySelector("#modeSelect");
const intensityInput = document.querySelector("#intensity");
const persistenceInput = document.querySelector("#persistence");
const focusInput = document.querySelector("#focus");
const colorTempInput = document.querySelector("#colorTemp");
const deviceSelect = document.querySelector("#deviceSelect");
const deviceSetting = document.querySelector("#deviceSetting");
const IS_IOS_APP =
  location.protocol === "retroscope:" ||
  new URLSearchParams(location.search).has("ios") ||
  Boolean(globalThis.__RETROSCOPE_IOS__);
// pywebview.api is often missing until `pywebviewready`; also accept ?desktop=1 from the shell.
let IS_MAC_DESKTOP =
  new URLSearchParams(location.search).has("desktop") ||
  Boolean(globalThis.__RETROSCOPE_DESKTOP__) ||
  typeof window.pywebview !== "undefined";
const IS_CARPLAY = new URLSearchParams(location.search).has("carplay");
window.addEventListener("pywebviewready", () => {
  IS_MAC_DESKTOP = true;
});

const stateLabel = document.querySelector("#state");
const levelLabel = document.querySelector("#level");
const modeLabel = document.querySelector("#mode");
const vizModeLabel = document.querySelector("#vizMode");
const journeyLabel = document.querySelector("#journeyLabel");
const trackReadout = document.querySelector("#trackReadout");
const trackText = document.querySelector("#trackText");
const trackPopup = document.querySelector("#trackPopup");
const trackPopupText = document.querySelector("#trackPopupText");
const playerToggle = document.querySelector("#playerToggle");
const playerPrev = document.querySelector("#playerPrev");
const playerNext = document.querySelector("#playerNext");
const playerQueue = document.querySelector("#playerQueue");
const playerShuffle = document.querySelector("#playerShuffle");
const settingsButton = document.querySelector("#settingsButton");
const settingsClose = document.querySelector("#settingsClose");
const desktopSettingsToggle = document.querySelector("#desktopSettingsToggle");
const libraryToggle = document.querySelector("#libraryToggle");
const libraryButton = document.querySelector("#libraryButton");
const musicLibrary = document.querySelector("#musicLibrary");
const libraryClose = document.querySelector("#libraryClose");
const libraryBack = document.querySelector("#libraryBack");
const librarySearch = document.querySelector("#librarySearch");
const libraryQueue = document.querySelector("#libraryQueue");
const queueBadge = document.querySelector("#queueBadge");
const libraryMeta = document.querySelector("#libraryMeta");
const libraryTitle = document.querySelector("#libraryTitle");
const playlistRail = document.querySelector("#playlistRail");
const nowPlayingBar = document.querySelector("#nowPlayingBar");
const nowPlayingTitle = document.querySelector("#nowPlayingTitle");
const nowPlayingMarqueeInner = document.querySelector("#nowPlayingMarquee");
const nowPlayingTitleDuplicate = document.querySelector(".now-playing-title-duplicate");
const nowPlayingRemaining = document.querySelector("#nowPlayingRemaining");
const nowPlayingProgress = document.querySelector("#nowPlayingProgress");
const nowPlayingProgressFill = document.querySelector("#nowPlayingProgressFill");
const trackSearch = document.querySelector("#trackSearch");
const trackList = document.querySelector("#trackList");
const topControls = document.querySelector("#topControls");
const topControlsTitle = document.querySelector("#topControlsTitle");
const topControlsArtist = document.querySelector("#topControlsArtist");
const topControlsClose = document.querySelector("#topControlsClose");
const topControlsProgress = document.querySelector("#topControlsProgress");
const topControlsProgressFill = document.querySelector("#topControlsProgressFill");
const topControlsToggle = document.querySelector("#topControlsToggle");
const topControlsPrev = document.querySelector("#topControlsPrev");
const topControlsNext = document.querySelector("#topControlsNext");
const topControlsSettings = document.querySelector("#topControlsSettings");
const topControlsQueue = document.querySelector("#topControlsQueue");
const topControlsLibrary = document.querySelector("#topControlsLibrary");
const topControlsMic = document.querySelector("#topControlsMic");
const microphoneButton = document.querySelector("#microphoneButton");
const PLAYLIST_STORAGE_KEY = "retroscopePlaylistId";
const SHUFFLE_STORAGE_KEY = "retroscopeShuffle";
const PHOSPHOR_STORAGE_KEY = "oscilloscopeColorTemp";
const RECENT_TRACKS_KEY = "retroscopeRecentTracks";
const LAST_TRACK_KEY = "retroscopeLastTrackId";
const UP_NEXT_KEY = "retroscopeUpNextQueue";
const CHROME_IDLE_MS = 4200;
// Semantic axis into the active spectrum palette (Chroma/VFD/Plasma).
// layer = one solid-ish color per trace (ribbons by depth, weave by strand);
// other modes keep energy/position semantics so the same ramp stays cohesive.
const MODE_COLOR_BY = {
  scope: "amplitude",
  ribbons: "layer",
  lissajous: "stereo",
  weave: "layer",
};

const MODES = [
  { id: "lissajous", name: "Lissajous XY" },
  { id: "scope", name: "1:1 Scope" },
  { id: "weave", name: "Harmonic Weave" },
  { id: "ribbons", name: "Spectral Ribbons" },
];

const TAU = Math.PI * 2;
const SAMPLE_COUNT = 1024;
const MODE_STORAGE_KEY = "oscilloscopeMode";
const DEVICE_STORAGE_KEY = "visualizerDeviceIndex";
const LOOPBACK_DEVICE_HINTS = [
  "blackhole",
  "loopback",
  "soundflower",
  "vb-audio",
  "virtual cable",
  "stereo mix",
  "what u hear",
];

let width = 0;
let height = 0;
let dpr = 1;
let latest = null;
let lastFrameMs = 0;
let animationFrameRequest = null;
let events = null;
let visibilitySync = Promise.resolve();
let uiHidden = false;
let serverDemo = false;
let currentDeviceIndex = null;
let autoScale = 0.35;
let lissajousScale = 0.2;
let sweepOffset = 0;
let frames = 0;
let modeIndex = loadModeIndex();
let analogIntensity = 0.85;
let analogPersistence = 0.58;
let analogFocus = 0.68;
let phosphorPaletteId = "green";
let lastTrackDisplay = "";
let activeTrackKey = "";
let trackPopupTimer = null;
let macMediaControl = false;
let macMediaScrubbing = false;
let spotifyMac = false;
let spotifyAuthed = false;
let spotifyUser = "";
let spotifyRedirectUri = "https://127.0.0.1:8765/spotify/callback";
let spotifyAuthPending = false;
let spotifyAuthPollTimer = null;
let spotifySearchTimer = null;
let restoreDevicePending = true;
let iosAutoGain = 1;
let iosPreviousRms = 0;
let iosBeatPulse = 0;
let iosLastBeatTime = 0;
let iosBpm = 0;
const iosBeatIntervals = [];
let mobileTracks = [];
let mobilePlaylists = [];
let mobilePlaylistID = null;
let mobileTrackID = null;
let mobilePlaying = false;
let mobileShuffle = false;
let mobileCatalogReady = false;
let mobileCatalogExpiresAt = "";
let mobileCatalogError = "";
let mobileCatalogSource = "bundled";
let mobileLibraryView = "playlists";
let mobilePlaybackCurrent = 0;
let mobilePlaybackDuration = 0;
let mobileScrubbing = false;
let macQueueAdvanceFor = null;
let chromeIdleTimer = null;
let spectrumPulse = 0;
let upNextQueue = loadUpNextQueue();
const upNextTrackCache = new Map();
let resumeAttempted = false;

const SPIRO_PROFILE = {
  elegance: 0.82,
  responsiveness: 0.72,
  densityRotation: 0.9,
  pointCount: 640,
};

const SPIRO_INITIAL = Object.freeze({
  drive: {
    energy: 0,
    bass: 0,
    mid: 0,
    high: 0,
    kick: 0,
    density: 0,
    spark: 0,
    tempoConfidence: 0,
    tempoNorm: 0,
    beatStep: 0,
  },
  previousRaw: {
    bass: 0,
    mid: 0,
    high: 0,
  },
  previousBeatPhase: 0,
  phase: 0,
  phaseVelocity: 0,
  rotation: 0,
  rotationVelocity: 0,
  outerRadius: 46,
  innerRadius: 14,
  penOffset: 9,
  closureTurns: 9,
  scaleBloom: 0,
  glowLift: 0,
  debug: null,
});

let spiroState = makeInitialSpiroState();

const LORENZ_TRAIL_CAPACITY = 2400;
const LORENZ_STEP_SIZE = 0.0045;

let lorenzState = makeInitialLorenzState();
const FLOW_PARTICLE_COUNT = IS_IOS_APP ? 54 : 72;
const FLOW_TRAIL_STEPS = IS_IOS_APP ? 3 : 4;

let flowState = makeInitialFlowState();
const SPECTRAL_HISTORY_LENGTH = IS_IOS_APP ? 24 : 44;
const SPECTRAL_BINS = 96;
const RIBBON_FALLBACK_BPM = 120;
const RIBBON_STEPS_PER_BEAT = 8;
const RIBBON_TEMPO_SAMPLE_LIMIT = 48;
const RIBBON_TEMPO_LOCK_COUNT = 18;

let artState = makeInitialArtState();

const displayWaveform = new Float32Array(SAMPLE_COUNT);
const displayLeft = new Float32Array(SAMPLE_COUNT);
const displayRight = new Float32Array(SAMPLE_COUNT);
const displayBass = new Float32Array(SAMPLE_COUNT);
const displayTreble = new Float32Array(SAMPLE_COUNT);
const lissajousX = new Float32Array(SAMPLE_COUNT);
const lissajousY = new Float32Array(SAMPLE_COUNT);

let bassFilter = 0;
let trebleFilter = 0;

function loadModeIndex() {
  const saved = localStorage.getItem(MODE_STORAGE_KEY);
  const savedIndex = MODES.findIndex((mode) => mode.id === saved);
  if (savedIndex >= 0) return savedIndex;
  if (saved === "flow" || saved === "spirograph" || saved === "lorenz") return 2;

  // Migrate the former numeric order: Lissajous, Spirograph, Scope, Lorenz.
  const legacyIndex = Number(saved);
  if (legacyIndex === 2) return 1;
  if (legacyIndex === 1 || legacyIndex === 3) return 2;
  return 0;
}

function saveModeIndex(index) {
  localStorage.setItem(MODE_STORAGE_KEY, MODES[index]?.id || MODES[0].id);
  saveVisualSettings();
}

function currentMode() {
  return MODES[modeIndex];
}

function modeIndexForId(id) {
  if (id === "bandxy") {
    id = "lissajous";
  }
  if (
    id === "spirograph" ||
    id === "lorenz" ||
    id === "flow" ||
    id === "cymatics" ||
    id === "harmonicOrbit" ||
    id === "hydrogenWave" ||
    id === "ferrofluid" ||
    id === "phaseTunnel"
  ) {
    id = "weave";
  }
  if (id === "analyzer") {
    id = "ribbons";
  }
  const index = MODES.findIndex((mode) => mode.id === id);
  return index >= 0 ? index : 0;
}

function cycleMode(direction = 1) {
  modeIndex = (modeIndex + direction + MODES.length) % MODES.length;
  saveModeIndex(modeIndex);
  resetArtState();
  clearPhosphor();
  updateModeLabel();
  document.body.dataset.vizMode = currentMode().id;
  triggerHaptic("medium");
}

function updateModeLabel() {
  if (vizModeLabel) {
    vizModeLabel.textContent = currentMode().name;
  }
  if (modeSelect && modeSelect.value !== currentMode().id) {
    modeSelect.value = currentMode().id;
  }
}

function clearPhosphor() {
  phosphorCtx.fillStyle = "#020403";
  phosphorCtx.fillRect(0, 0, width, height);
}

function resize() {
  width = Math.floor(window.innerWidth);
  height = Math.floor(window.innerHeight);
  dpr = Math.min(window.devicePixelRatio || 1, 2);

  scopeCanvas.style.width = `${width}px`;
  scopeCanvas.style.height = `${height}px`;
  scopeCanvas.width = Math.max(1, Math.floor(width * dpr));
  scopeCanvas.height = Math.max(1, Math.floor(height * dpr));
  scopeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  phosphorCanvas.width = scopeCanvas.width;
  phosphorCanvas.height = scopeCanvas.height;
  phosphorCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPhosphor();
}

function smoothValue(current, target, rise, fall, dt) {
  const speed = target > current ? rise : fall;
  const t = 1 - Math.exp(-speed * dt);
  return current + (target - current) * t;
}

function impulseEnvelope(current, target, decay, dt) {
  return Math.max(target, current * Math.exp(-decay * dt));
}

function smoothArray(current, source, rise, fall, dt) {
  for (let i = 0; i < current.length; i += 1) {
    const target = source[i] || 0;
    current[i] = smoothValue(current[i], target, rise, fall, dt);
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function makeInitialSpiroState() {
  return {
    drive: { ...SPIRO_INITIAL.drive },
    previousRaw: { ...SPIRO_INITIAL.previousRaw },
    previousBeatPhase: SPIRO_INITIAL.previousBeatPhase,
    phase: SPIRO_INITIAL.phase,
    phaseVelocity: SPIRO_INITIAL.phaseVelocity,
    rotation: SPIRO_INITIAL.rotation,
    rotationVelocity: SPIRO_INITIAL.rotationVelocity,
    outerRadius: SPIRO_INITIAL.outerRadius,
    innerRadius: SPIRO_INITIAL.innerRadius,
    penOffset: SPIRO_INITIAL.penOffset,
    closureTurns: SPIRO_INITIAL.closureTurns,
    scaleBloom: SPIRO_INITIAL.scaleBloom,
    glowLift: SPIRO_INITIAL.glowLift,
    debug: SPIRO_INITIAL.debug,
  };
}

function resetSpirographState() {
  spiroState = makeInitialSpiroState();
}

function makeInitialLorenzState() {
  return {
    drive: {
      energy: 0,
      bass: 0,
      mid: 0,
      high: 0,
      kick: 0,
      stereo: 0,
      tempo: 0.08,
    },
    x: 0.1,
    y: 0,
    z: 0,
    trailX: new Float32Array(LORENZ_TRAIL_CAPACITY),
    trailY: new Float32Array(LORENZ_TRAIL_CAPACITY),
    trailZ: new Float32Array(LORENZ_TRAIL_CAPACITY),
    orderedX: new Float32Array(LORENZ_TRAIL_CAPACITY),
    orderedY: new Float32Array(LORENZ_TRAIL_CAPACITY),
    orderedZ: new Float32Array(LORENZ_TRAIL_CAPACITY),
    projectedX: new Float32Array(LORENZ_TRAIL_CAPACITY),
    projectedY: new Float32Array(LORENZ_TRAIL_CAPACITY),
    projectedDepth: new Float32Array(LORENZ_TRAIL_CAPACITY),
    trailIndex: 0,
    trailCount: 0,
    stepAccumulator: 0,
    beatLatched: false,
    beatDirection: 1,
    previousBass: 0,
    rotation: 0,
    pitch: 0.24,
    roll: 0,
    sigma: 10,
    rho: 28,
    beta: 8 / 3,
    debug: null,
  };
}

function resetLorenzState() {
  lorenzState = makeInitialLorenzState();
}

function makeFlowParticle(index) {
  const angle = (index / FLOW_PARTICLE_COUNT) * TAU + Math.random() * 0.45;
  const radius = 0.08 + Math.random() * 0.86;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
    previousX: 0,
    previousY: 0,
    age: Math.random() * 8,
    life: 5 + Math.random() * 9,
    seed: Math.random() * 1000,
  };
}

function makeInitialFlowState() {
  return {
    particles: Array.from({ length: FLOW_PARTICLE_COUNT }, (_, index) => makeFlowParticle(index)),
    drive: {
      energy: 0,
      bass: 0,
      mid: 0,
      high: 0,
      kick: 0,
      stereo: 0,
    },
    previousBass: 0,
    beatLatched: false,
    phase: 0,
    topology: 0,
    topologyFrom: 0,
    topologyTo: 1,
    topologyMix: 0,
    topologyAge: 0,
    topologyDuration: 9,
    transitionCount: 0,
    debug: null,
  };
}

function resetFlowState() {
  flowState = makeInitialFlowState();
}

function makeInitialArtState() {
  return {
    drive: {
      energy: 0,
      bass: 0,
      mid: 0,
      high: 0,
      kick: 0,
      stereo: 0,
    },
    previousBass: 0,
    phase: 0,
    ribbonHistory: [],
    ribbonCaptureAge: 0,
    ribbonTempoSamples: [],
    ribbonBpm: 0,
    debug: null,
  };
}

function resetArtState() {
  artState = makeInitialArtState();
}

function setActiveTrackKey(trackKey, { tempo = 0 } = {}) {
  if (IS_IOS_APP) return;
  const nextKey = String(trackKey || "").trim();
  if (!nextKey) return;
  const trackChanged = nextKey !== activeTrackKey;
  if (trackChanged) {
    activeTrackKey = nextKey;
    artState.ribbonHistory = [];
    artState.ribbonCaptureAge = 0;
    artState.ribbonTempoSamples = [];
    artState.ribbonBpm = tempo > 0 ? Math.round(tempo) : 0;
  } else if (tempo > 0) {
    artState.ribbonBpm = Math.round(tempo);
  }
}

const PHOSPHOR_PALETTES = {
  green: {
    beam: [200, 255, 214],
    glow: [92, 255, 148],
    glass: [65, 255, 130],
    label: "rgba(137, 255, 185, 0.72)",
  },
  amber: {
    beam: [255, 224, 162],
    glow: [255, 173, 80],
    glass: [255, 180, 80],
    label: "rgba(255, 202, 130, 0.76)",
  },
  blue: {
    beam: [220, 246, 255],
    glow: [120, 210, 255],
    glass: [95, 190, 255],
    label: "rgba(170, 225, 255, 0.76)",
  },
  aged: {
    beam: [188, 238, 170],
    glow: [118, 220, 105],
    glass: [110, 205, 95],
    label: "rgba(180, 232, 160, 0.72)",
  },
  orange: {
    beam: [255, 210, 150],
    glow: [255, 140, 55],
    glass: [255, 155, 70],
    label: "rgba(255, 175, 95, 0.76)",
  },
  white: {
    beam: [248, 252, 255],
    glow: [210, 228, 255],
    glass: [195, 215, 245],
    label: "rgba(220, 235, 255, 0.78)",
  },
  purple: {
    beam: [235, 200, 255],
    glow: [180, 110, 255],
    glass: [165, 95, 240],
    label: "rgba(200, 155, 255, 0.76)",
  },
  chroma: {
    beam: [180, 255, 240],
    glow: [255, 90, 200],
    glass: [100, 220, 255],
    label: "rgba(180, 240, 255, 0.78)",
    spectrum: true,
    colorBy: "progress",
    stops: [
      [70, 255, 210],
      [90, 190, 255],
      [170, 110, 255],
      [255, 70, 190],
      [255, 140, 70],
      [255, 230, 90],
    ],
  },
  vfd: {
    beam: [180, 255, 245],
    glow: [70, 230, 210],
    glass: [55, 200, 190],
    label: "rgba(140, 245, 230, 0.78)",
    spectrum: true,
    colorBy: "progress",
    stops: [
      [40, 120, 130],
      [50, 200, 195],
      [90, 245, 220],
      [140, 255, 200],
      [190, 255, 170],
    ],
  },
  plasma: {
    beam: [255, 190, 160],
    glow: [255, 90, 140],
    glass: [200, 70, 160],
    label: "rgba(255, 150, 180, 0.78)",
    spectrum: true,
    colorBy: "progress",
    stops: [
      [120, 30, 70],
      [220, 55, 90],
      [255, 95, 140],
      [255, 140, 170],
      [210, 120, 220],
      [150, 90, 255],
    ],
  },
  reactive: {
    beam: [210, 255, 140],
    glow: [160, 255, 70],
    glass: [90, 200, 60],
    label: "rgba(180, 255, 120, 0.78)",
    spectrum: true,
    colorBy: "amplitude",
    stops: [
      [20, 70, 40],
      [40, 150, 70],
      [120, 230, 70],
      [220, 245, 60],
      [255, 190, 40],
      [255, 110, 40],
    ],
  },
};

function phosphorPalette() {
  return PHOSPHOR_PALETTES[phosphorPaletteId] || PHOSPHOR_PALETTES.green;
}

function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function spectrumBeamColor(progress, shift = 0) {
  const palette = phosphorPalette();
  const stops = palette.stops;
  if (!palette.spectrum || !stops?.length) return palette.beam;
  const t = ((progress + shift) % 1 + 1) % 1;
  const scaled = t * (stops.length - 1);
  const index = Math.floor(scaled);
  const frac = scaled - index;
  return mixRgb(stops[index], stops[Math.min(index + 1, stops.length - 1)], frac);
}

function phosphorTintRgb(scale = 0.035) {
  const [r, g, b] = phosphorPalette().glow;
  return [
    Math.round(2 + r * scale),
    Math.round(4 + g * scale),
    Math.round(3 + b * scale),
  ];
}

function phosphorCrtFill(ctx, alpha = 1) {
  const [r, g, b] = phosphorTintRgb();
  ctx.fillStyle = alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, width, height);
}

function syncPhosphorHud() {
  document.body.dataset.phosphor = phosphorPaletteId;
}

function setPhosphorPalette(paletteId, { persist = true } = {}) {
  if (!PHOSPHOR_PALETTES[paletteId]) return;
  phosphorPaletteId = paletteId;
  if (colorTempInput) colorTempInput.value = paletteId;
  if (persist) {
    try {
      localStorage.setItem(PHOSPHOR_STORAGE_KEY, paletteId);
    } catch {
      /* ignore */
    }
  }
  syncPhosphorHud();
}

function currentVisualSettings() {
  return {
    mode: currentMode().id,
    intensity: analogIntensity,
    persistence: analogPersistence,
    focus: analogFocus,
    colorTemp: phosphorPaletteId,
  };
}

async function saveVisualSettings() {
  if (IS_IOS_APP) return;
  try {
    await fetch("/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visual: currentVisualSettings() }),
    });
  } catch {
    // Visual settings are also mirrored locally; persistence can retry later.
  }
}

function applyVisualSettings(settings) {
  if (!settings || typeof settings !== "object") return;

  if (typeof settings.mode === "string") {
    modeIndex = modeIndexForId(settings.mode);
    localStorage.setItem(MODE_STORAGE_KEY, currentMode().id);
    updateModeLabel();
    document.body.dataset.vizMode = currentMode().id;
    resetArtState();
    clearPhosphor();
  }

  if (typeof settings.intensity === "number" && intensityInput) {
    analogIntensity = clamp(settings.intensity, 0.2, 1.4);
    intensityInput.value = String(analogIntensity);
    localStorage.setItem("oscilloscopeIntensity", String(analogIntensity));
  }

  if (typeof settings.persistence === "number" && persistenceInput) {
    analogPersistence = clamp(settings.persistence, 0, 1);
    persistenceInput.value = String(analogPersistence);
    localStorage.setItem("oscilloscopePersistence", String(analogPersistence));
  }

  if (typeof settings.focus === "number" && focusInput) {
    analogFocus = clamp(settings.focus, 0, 1);
    focusInput.value = String(analogFocus);
    localStorage.setItem("oscilloscopeFocus", String(analogFocus));
  }

  if (typeof settings.colorTemp === "string" && colorTempInput && PHOSPHOR_PALETTES[settings.colorTemp]) {
    setPhosphorPalette(settings.colorTemp);
  }
}

function resampleChannel(source, count) {
  const output = new Float32Array(count);
  if (!source?.length) return output;

  const last = source.length - 1;
  for (let i = 0; i < count; i += 1) {
    const t = i / Math.max(1, count - 1);
    const position = t * last;
    const i0 = Math.floor(position);
    const i1 = Math.min(last, i0 + 1);
    const frac = position - i0;
    output[i] = (source[i0] || 0) * (1 - frac) + (source[i1] || 0) * frac;
  }
  return output;
}

function iosSpectrum(samples, sampleRate = 48_000) {
  const size = 1024;
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  const source = resampleChannel(samples, size);

  for (let i = 0; i < size; i += 1) {
    real[i] = source[i] * (0.5 - 0.5 * Math.cos((TAU * i) / (size - 1)));
  }

  for (let i = 1, j = 0; i < size; i += 1) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imaginary[i], imaginary[j]] = [imaginary[j], imaginary[i]];
    }
  }

  for (let length = 2; length <= size; length <<= 1) {
    const angle = -TAU / length;
    const baseReal = Math.cos(angle);
    const baseImaginary = Math.sin(angle);
    for (let start = 0; start < size; start += length) {
      let twiddleReal = 1;
      let twiddleImaginary = 0;
      for (let offset = 0; offset < length / 2; offset += 1) {
        const even = start + offset;
        const odd = even + length / 2;
        const oddReal = real[odd] * twiddleReal - imaginary[odd] * twiddleImaginary;
        const oddImaginary = real[odd] * twiddleImaginary + imaginary[odd] * twiddleReal;
        real[odd] = real[even] - oddReal;
        imaginary[odd] = imaginary[even] - oddImaginary;
        real[even] += oddReal;
        imaginary[even] += oddImaginary;
        const nextReal = twiddleReal * baseReal - twiddleImaginary * baseImaginary;
        twiddleImaginary = twiddleReal * baseImaginary + twiddleImaginary * baseReal;
        twiddleReal = nextReal;
      }
    }
  }

  const output = new Array(96).fill(0);
  const nyquist = sampleRate * 0.5;
  for (let band = 0; band < output.length; band += 1) {
    const t0 = band / output.length;
    const t1 = (band + 1) / output.length;
    const lowHz = 35 * Math.pow(16_000 / 35, t0);
    const highHz = 35 * Math.pow(16_000 / 35, t1);
    const firstBin = Math.max(1, Math.floor((lowHz / nyquist) * (size / 2)));
    const lastBin = Math.min(size / 2 - 1, Math.ceil((highHz / nyquist) * (size / 2)));
    let magnitude = 0;
    for (let bin = firstBin; bin <= lastBin; bin += 1) {
      magnitude = Math.max(magnitude, Math.hypot(real[bin], imaginary[bin]) / (size * 0.5));
    }
    output[band] = clamp(Math.pow(magnitude * 5.5, 0.58), 0, 1);
  }
  return output;
}

function conditionIosPayload(payload) {
  const rawPeak = Math.max(0.0001, payload.peak || 0);
  const directStream = payload.source === "stream";
  const desiredGain = directStream ? 1 : rawPeak > 0.002 ? clamp(0.68 / rawPeak, 1, 18) : 1;
  const gainRate = desiredGain < iosAutoGain ? 0.28 : 0.055;
  iosAutoGain = directStream ? 1 : iosAutoGain + (desiredGain - iosAutoGain) * gainRate;

  const userGain = Math.max(0.25, Math.min(3, Number(gainInput?.value) || 1));
  const totalGain = iosAutoGain * userGain;
  payload.pcm = (payload.pcm || []).map((sample) => clamp(sample * totalGain, -1, 1));
  payload.pcmRight = (payload.pcmRight || payload.pcm || []).map((sample) =>
    clamp(sample * totalGain, -1, 1),
  );
  payload.waveform = (payload.waveform || []).map((sample) => clamp(sample * totalGain, -1, 1));
  payload.rms = Math.min(1, (payload.rms || 0) * totalGain);
  payload.peak = Math.min(1, rawPeak * totalGain);
  payload.active = payload.peak > 0.018;
  payload.spectrum = iosSpectrum(payload.pcm, payload.sampleRate || 48_000);

  const now = performance.now() * 0.001;
  const transient = clamp((payload.rms - iosPreviousRms) * 7.5, 0, 1);
  const bass = spectrumBandMean(payload.spectrum, 0, 16);
  const isBeat = transient > 0.07 && bass > 0.1 && now - iosLastBeatTime > 0.24;
  if (isBeat) {
    if (iosLastBeatTime > 0) {
      const interval = now - iosLastBeatTime;
      if (interval > 0.28 && interval < 1.25) {
        iosBeatIntervals.push(interval);
        if (iosBeatIntervals.length > 8) iosBeatIntervals.shift();
        const sorted = [...iosBeatIntervals].sort((a, b) => a - b);
        iosBpm = 60 / sorted[Math.floor(sorted.length / 2)];
      }
    }
    iosLastBeatTime = now;
    iosBeatPulse = 1;
  } else {
    iosBeatPulse *= 0.8;
  }
  iosPreviousRms = payload.rms;
  const beatDuration = iosBpm > 0 ? 60 / iosBpm : 0;
  payload.metrics = {
    beatPulse: iosBeatPulse,
    transient,
    beatPhase: beatDuration > 0 ? ((now - iosLastBeatTime) / beatDuration) % 1 : 0,
    bpm: iosBpm,
    bpmConfidence: clamp(iosBeatIntervals.length / 6, 0, 1),
    rhythm: clamp(iosBeatPulse * 0.7 + bass * 0.3, 0, 1),
    onsetRate: clamp(transient * 0.75 + iosBeatPulse * 0.25, 0, 1),
    tonality: 0,
  };
  return payload;
}

function onePoleLowpass(sample, state, cutoffHz, sampleRate = 44_100) {
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  const next = state + alpha * (sample - state);
  return next;
}

function syncDemoUiState() {
  const usesTap = latest?.source === "tap";
  if (deviceSetting) {
    deviceSetting.hidden = serverDemo || usesTap;
  }
}

function focusVisualizerSurface() {
  scopeCanvas?.focus({ preventScroll: true });
}

function syncDeviceSelect() {
  if (!deviceSelect || deviceSelect.disabled) return;
  if (currentDeviceIndex !== null && currentDeviceIndex !== undefined) {
    deviceSelect.value = String(currentDeviceIndex);
  }
}

function restoreSavedDevice() {
  if (!restoreDevicePending || !deviceSelect || deviceSelect.disabled || serverDemo) return;

  const savedIndex = Number(localStorage.getItem(DEVICE_STORAGE_KEY));
  if (!Number.isFinite(savedIndex)) {
    restoreDevicePending = false;
    return;
  }

  const savedOption = Array.from(deviceSelect.options).find(
    (option) => option.value === String(savedIndex),
  );
  if (!savedOption) {
    localStorage.removeItem(DEVICE_STORAGE_KEY);
    restoreDevicePending = false;
    return;
  }

  const savedName = savedOption.textContent?.toLowerCase() || "";
  const isLoopbackDevice = LOOPBACK_DEVICE_HINTS.some((hint) => savedName.includes(hint));
  if (!isLoopbackDevice) {
    localStorage.removeItem(DEVICE_STORAGE_KEY);
    restoreDevicePending = false;
    syncDeviceSelect();
    return;
  }

  if (currentDeviceIndex === savedIndex) {
    restoreDevicePending = false;
    syncDeviceSelect();
    return;
  }

  restoreDevicePending = false;
  switchDevice(savedIndex);
}

async function postSettings(payload) {
  if (IS_IOS_APP) return;
  try {
    const response = await fetch("/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return;
    latest = await response.json();
  } catch {
    // Settings can wait for the next event stream tick if the server is busy.
  }
}

async function switchDevice(index) {
  try {
    const response = await fetch("/device", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index }),
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || "Could not switch device");
    }
    latest = payload;
    currentDeviceIndex = payload.deviceIndex ?? index;
    localStorage.setItem(DEVICE_STORAGE_KEY, String(currentDeviceIndex));
    syncDeviceSelect();
  } catch (error) {
    stateLabel.textContent = "Input error";
    modeLabel.textContent = error.message;
  }
}

async function loadDevices() {
  if (!deviceSelect) return;
  if (IS_IOS_APP) {
    deviceSetting.hidden = true;
    return;
  }
  try {
    const response = await fetch("/devices");
    const payload = await response.json();
    const devices = payload.devices || [];
    deviceSelect.innerHTML = "";
    if (!devices.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = payload.error || "No inputs found";
      deviceSelect.append(option);
      deviceSelect.disabled = true;
      return;
    }
    for (const device of devices) {
      const option = document.createElement("option");
      option.value = String(device.index);
      option.textContent = device.name;
      deviceSelect.append(option);
    }
    syncDeviceSelect();
  } catch {
    deviceSelect.innerHTML = "<option value=\"\">Unavailable</option>";
    deviceSelect.disabled = true;
  }
}

async function loadInitialState() {
  try {
    const response = await fetch("/settings");
    const payload = await response.json();
    serverDemo = Boolean(payload.demo);
    currentDeviceIndex = payload.deviceIndex ?? currentDeviceIndex;
    macMediaControl = Boolean(payload.mediaControl);
    spotifyMac = Boolean(payload.spotifyEnabled);
    spotifyAuthed = Boolean(payload.spotifyAuthenticated);
    spotifyUser = String(payload.spotifyUser || "");
    if (typeof payload.gain === "number" && gainInput) {
      gainInput.value = String(payload.gain);
    }
    applyVisualSettings(payload.settings?.visual);
    syncDeviceSelect();
  } catch {
    // The next event stream update will repopulate the view state.
  }
  syncDemoUiState();
  if (macMediaControl) {
    setupMacMediaPlayer();
  }
  if (spotifyMac) {
    handleSpotifyLaunchParams();
  }
}

async function toggleFullscreenMode() {
  try {
    if (window.pywebview?.api?.toggle_fullscreen) {
      await window.pywebview.api.toggle_fullscreen();
      return;
    }
  } catch {
    // Fall back to browser fullscreen when the desktop bridge is unavailable.
  }

  if (!document.fullscreenElement) {
    await document.documentElement.requestFullscreen?.();
  } else {
    await document.exitFullscreen?.();
  }
}

function isShortcutTarget(target) {
  return (
    !(target instanceof HTMLInputElement) ||
    target.type === "range"
  ) && !(target instanceof HTMLTextAreaElement);
}

function isHandledShortcutKey(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  const keys = ["f", "F", "h", "H", "m", "M", "s", "S", "Escape", "+", "=", "-", "_"];
  if (macMediaControl) keys.push(" ", "ArrowLeft", "ArrowRight");
  return keys.includes(event.key);
}

function updateTrackReadout(display) {
  const cleanDisplay = (display || "").trim();
  if (cleanDisplay === lastTrackDisplay) return;
  const shouldNotify = Boolean(cleanDisplay);
  lastTrackDisplay = cleanDisplay;
  setActiveTrackKey(cleanDisplay);
  if (!trackReadout || !trackText) return;

  if (!cleanDisplay) {
    trackReadout.hidden = true;
    trackText.textContent = "No metadata";
    return;
  }

  trackText.textContent = cleanDisplay;
  trackReadout.hidden = false;
  if (shouldNotify && (!IS_IOS_APP || uiHidden)) {
    showTrackPopup(cleanDisplay);
  }
}

function showTrackPopup(display) {
  if (!trackPopup || !trackPopupText) return;
  trackPopup.hidden = false;
  trackPopupText.textContent = display;
  trackPopup.classList.add("is-visible");

  if (trackPopupTimer !== null) {
    window.clearTimeout(trackPopupTimer);
  }
  trackPopupTimer = window.setTimeout(() => {
    trackPopup.classList.remove("is-visible");
    trackPopupTimer = null;
  }, 5200);
}

function applySpotifyPlaybackState(payload, { notify = false } = {}) {
  if (!payload) return;
  const previousTrackID = mobileTrackID;
  mobilePlaying = Boolean(payload.playing);
  const toggleLabel = payload.loading ? "…" : mobilePlaying ? "❚❚" : "▶";
  if (playerToggle) playerToggle.textContent = toggleLabel;

  const display = (payload.display || payload.title || "").trim();
  if (display) {
    if (display !== lastTrackDisplay) {
      lastTrackDisplay = display;
      updateNowPlayingDisplay(display, { keepRaw: true });
      if (uiHidden || (notify && !macMediaControl)) showTrackPopup(display);
    }
  } else if (!payload.loading) {
    const fallback = spotifyMac && !spotifyAuthed ? "Connect Spotify" : "Choose a track";
    if (fallback !== lastTrackDisplay) {
      lastTrackDisplay = fallback;
      updateNowPlayingDisplay(fallback, { keepRaw: true });
    }
    if (!macMediaScrubbing) updateNowPlayingRemaining(0, 0);
  }

  if (!macMediaScrubbing) {
    const position = Number(payload.position) || 0;
    const duration = Number(payload.duration) || 0;
    // Avoid resetting a healthy progress bar when Spotify briefly returns empty state.
    if (duration > 0 || !mobilePlaybackDuration) {
      updateNowPlayingRemaining(position, duration);
    }
  }
  const tempo = Number(payload.tempo) || 0;
  if (payload.track_id) {
    mobileTrackID = payload.track_id;
    setActiveTrackKey(payload.track_id, { tempo });
    if (mobileTrackID !== previousTrackID) macQueueAdvanceFor = null;
  } else if (display) {
    setActiveTrackKey(display, { tempo });
  }
}

async function fetchSpotifyStatus() {
  const response = await fetch("/spotify/status");
  if (!response.ok) throw new Error("Spotify status unavailable");
  return response.json();
}

function stopSpotifyAuthPoll() {
  if (spotifyAuthPollTimer != null) {
    window.clearInterval(spotifyAuthPollTimer);
    spotifyAuthPollTimer = null;
  }
}

function startSpotifyAuthPoll() {
  stopSpotifyAuthPoll();
  let attempts = 0;
  spotifyAuthPollTimer = window.setInterval(() => {
    attempts += 1;
    if (attempts > 90 || spotifyAuthed) {
      stopSpotifyAuthPoll();
      return;
    }
    void fetchSpotifyStatus()
      .then((status) => {
        if (status.redirect_uri) spotifyRedirectUri = String(status.redirect_uri);
        if (status.authenticated) {
          spotifyAuthPending = false;
          stopSpotifyAuthPoll();
          void loadSpotifyPlaylists();
        }
      })
      .catch(() => {});
  }, 2000);
}

async function openSpotifyAuthUrl(authUrl) {
  if (window.pywebview?.api?.open_external_url) {
    try {
      const opened = await window.pywebview.api.open_external_url(authUrl);
      if (opened) return true;
    } catch {
      /* fall through */
    }
  }
  try {
    const response = await fetch("/spotify/auth/open-browser", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ auth_url: authUrl }),
    });
    const payload = await response.json();
    if (response.ok && payload.opened) return true;
  } catch {
    /* fall through */
  }
  const popup = window.open(authUrl, "_blank", "noopener,noreferrer");
  return Boolean(popup);
}

async function completeSpotifyFromRedirectUrl(redirectUrl) {
  const response = await fetch("/spotify/auth/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ redirect_url: redirectUrl }),
  });
  const payload = await response.json();
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error || "Could not finish Spotify login");
  }
  spotifyAuthPending = false;
  stopSpotifyAuthPoll();
  mobileCatalogError = "";
  await loadSpotifyPlaylists();
}

async function connectSpotify() {
  try {
    const response = await fetch("/spotify/auth/start");
    const payload = await response.json();
    if (!response.ok || !payload.auth_url) {
      throw new Error(payload.error || "Could not start Spotify login");
    }
    if (payload.redirect_uri) spotifyRedirectUri = String(payload.redirect_uri);
    const opened = await openSpotifyAuthUrl(payload.auth_url);
    spotifyAuthPending = true;
    mobileCatalogError = opened
      ? "Browser opened. After Spotify finishes, paste the address-bar URL below (the page may look broken — that’s OK)."
      : "Could not open browser. Copy the login link from status, or try Connect again.";
    renderMobileTracks(trackSearch?.value || "");
    startSpotifyAuthPoll();
  } catch (error) {
    spotifyAuthPending = false;
    mobileCatalogError = error?.message || "Could not start Spotify login";
    renderMobileTracks(trackSearch?.value || "");
  }
}

function renderSpotifyConnectPanel(target) {
  if (!target) return;
  const panel = document.createElement("div");
  panel.className = "spotify-connect-panel";
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Connect Spotify");

  const title = document.createElement("strong");
  title.className = "spotify-connect-title";
  title.textContent = "Connect Spotify";

  const copy = document.createElement("p");
  copy.className = "spotify-connect-copy";
  copy.textContent =
    mobileCatalogError ||
    "Link your account to browse playlists and liked songs.";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "spotify-connect-button";
  button.textContent = spotifyAuthPending ? "Open Login Again" : "Connect Spotify";
  button.addEventListener("click", () => {
    void connectSpotify();
  });

  const pasteLabel = document.createElement("label");
  pasteLabel.className = "spotify-connect-paste-label";
  pasteLabel.textContent = "Paste callback URL from browser";

  const pasteRow = document.createElement("div");
  pasteRow.className = "spotify-connect-paste-row";

  const pasteInput = document.createElement("input");
  pasteInput.type = "url";
  pasteInput.className = "spotify-connect-paste-input";
  pasteInput.placeholder = `${spotifyRedirectUri}?code=…`;
  pasteInput.autocomplete = "off";
  pasteInput.spellcheck = false;

  const pasteButton = document.createElement("button");
  pasteButton.type = "button";
  pasteButton.className = "spotify-connect-button spotify-connect-paste-button";
  pasteButton.textContent = "Finish";
  const submitPaste = () => {
    const value = pasteInput.value.trim();
    if (!value) {
      mobileCatalogError = "Paste the full https://127.0.0.1… URL from your browser address bar.";
      renderMobileTracks(trackSearch?.value || "");
      return;
    }
    pasteButton.disabled = true;
    void completeSpotifyFromRedirectUrl(value)
      .catch((error) => {
        mobileCatalogError = error?.message || "Could not finish Spotify login";
        renderMobileTracks(trackSearch?.value || "");
      })
      .finally(() => {
        pasteButton.disabled = false;
      });
  };
  pasteButton.addEventListener("click", submitPaste);
  pasteInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submitPaste();
    }
  });
  pasteRow.append(pasteInput, pasteButton);

  const hint = document.createElement("p");
  hint.className = "spotify-connect-hint";
  hint.innerHTML = `Spotify Dashboard Redirect URI (https is fine):<br><code>${escapeHTML(
    spotifyRedirectUri,
  )}</code><br>1) Connect → login in browser<br>2) When the page fails to load, copy the full address bar URL<br>3) Paste it above and hit Finish`;

  panel.append(title, copy, button, pasteLabel, pasteRow, hint);
  target.append(panel);
}

async function loadSpotifyPlaylists() {
  mobileCatalogReady = false;
  mobileCatalogError = "";
  mobileCatalogSource = "spotify";
  renderMobileTracks(trackSearch?.value || "");
  try {
    const status = await fetchSpotifyStatus();
    spotifyAuthed = Boolean(status.authenticated);
    spotifyUser = String(status.display_name || "");
    if (status.redirect_uri) spotifyRedirectUri = String(status.redirect_uri);
    if (spotifyAuthed) {
      spotifyAuthPending = false;
      stopSpotifyAuthPoll();
    }
    if (!spotifyAuthed) {
      mobileCatalogReady = true;
      if (!spotifyAuthPending) {
        mobileCatalogError = status.message || "Connect Spotify to load your library";
      }
      mobilePlaylists = [];
      mobileTracks = [];
      renderMobileTracks(trackSearch?.value || "");
      return;
    }
    const response = await fetch("/spotify/playlists");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Could not load playlists");
    mobilePlaylists = Array.isArray(payload.playlists) ? payload.playlists : [];
    mobileCatalogReady = true;
    resolvePlaylistSelection();
    renderMobileTracks(trackSearch?.value || "");
  } catch (error) {
    mobileCatalogReady = true;
    mobileCatalogError = error?.message || "Spotify library unavailable";
    renderMobileTracks(trackSearch?.value || "");
  }
}

async function loadSpotifyPlaylistTracks(playlistID) {
  if (!playlistID || !spotifyAuthed) return;
  mobileCatalogReady = false;
  renderMobileTracks(trackSearch?.value || "");
  try {
    const response = await fetch(`/spotify/playlists/${encodeURIComponent(playlistID)}/tracks`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Could not load tracks");
    const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
    mobileTracks = mobileTracks.filter((track) => track.playlist !== playlistID).concat(tracks);
    mobileCatalogReady = true;
    renderMobileTracks(trackSearch?.value || "");
  } catch (error) {
    mobileCatalogReady = true;
    mobileCatalogError = error?.message || "Could not load playlist tracks";
    renderMobileTracks(trackSearch?.value || "");
  }
}

async function searchSpotifyLibrary(query) {
  const needle = String(query || "").trim();
  if (!needle || !spotifyAuthed) return;
  try {
    const response = await fetch(`/spotify/search?q=${encodeURIComponent(needle)}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Search failed");
    mobileTracks = Array.isArray(payload.tracks) ? payload.tracks : [];
    if (Array.isArray(payload.playlists) && payload.playlists.length) {
      const existing = new Map(mobilePlaylists.map((playlist) => [playlist.id, playlist]));
      payload.playlists.forEach((playlist) => existing.set(playlist.id, playlist));
      mobilePlaylists = [...existing.values()];
    }
    mobileCatalogReady = true;
    renderMobileTracks(needle);
  } catch (error) {
    mobileCatalogError = error?.message || "Search failed";
    renderMobileTracks(needle);
  }
}

async function playSpotifyTrack(track) {
  if (!track) return;
  mobileTrackID = track.id;
  setActiveTrackKey(track.id);
  rememberRecentTrack(track);
  mobilePlaying = false;
  updateNowPlayingDisplay(`Loading · ${track.title}`, { keepRaw: true });
  updateNowPlayingRemaining(0, 0);
  if (playerToggle) playerToggle.textContent = "…";
  renderPlaylistRail();
  renderMobileTracks(trackSearch?.value || "");
  setLibraryOpen(false);
  try {
    const response = await fetch("/spotify/play", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: track.id, uri: track.uri }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Playback failed");
    applySpotifyPlaybackState(payload);
  } catch (error) {
    updateNowPlayingDisplay(`Error · ${error?.message || "Playback failed"}`, { keepRaw: true });
    if (playerToggle) playerToggle.textContent = "▶";
  }
}

function handleSpotifyLaunchParams() {
  const params = new URLSearchParams(window.location.search);
  const result = params.get("spotify");
  if (result) {
    params.delete("spotify");
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}`;
    window.history.replaceState({}, "", next);
    if (result === "connected") {
      spotifyAuthPending = false;
      stopSpotifyAuthPoll();
      void loadSpotifyPlaylists();
    } else if (result === "error") {
      spotifyAuthPending = false;
      mobileCatalogError =
        "Spotify login failed. Check the Redirect URI uses http://127.0.0.1 (not https), then try Connect again.";
      renderMobileTracks(trackSearch?.value || "");
    }
  }
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "spotify-auth") {
      if (event.data.ok) {
        spotifyAuthPending = false;
        stopSpotifyAuthPoll();
        void loadSpotifyPlaylists();
      } else {
        spotifyAuthPending = false;
        mobileCatalogError =
          "Spotify login failed. Check the Redirect URI uses http://127.0.0.1 (not https), then try Connect again.";
        renderMobileTracks(trackSearch?.value || "");
      }
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && spotifyMac && spotifyAuthPending && !spotifyAuthed) {
      void loadSpotifyPlaylists();
    }
  });
}

async function postMediaControl(action, extra = {}) {
  try {
    const response = await fetch("/media/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    if (!response.ok) return null;
    const payload = await response.json();
    applyMacTrackPayload(payload);
    return payload;
  } catch {
    return null;
  }
}

function applyMacTrackPayload(payload) {
  if (!macMediaControl || !payload) return;
  applySpotifyPlaybackState(payload);
}

async function refreshTrackMetadata() {
  try {
    const response = await fetch("/track");
    if (!response.ok) return;
    const payload = await response.json();
    if (macMediaControl) {
      applyMacTrackPayload(payload);
      return;
    }
    updateTrackReadout(payload.display || "");
  } catch {
    if (!macMediaControl) {
      updateTrackReadout("");
    }
  }
}

function setupMacMediaPlayer() {
  if (document.body.dataset.macMediaReady === "1") return;
  document.body.dataset.macMediaReady = "1";
  document.body.classList.add("mac-media");
  document.querySelector("#macMediaHint")?.removeAttribute("hidden");
  if (trackReadout) trackReadout.hidden = true;

  playerShuffle?.setAttribute("hidden", "");
  playerQueue?.removeAttribute("hidden");
  microphoneButton?.setAttribute("hidden", "");
  libraryToggle?.removeAttribute("disabled");
  libraryToggle?.removeAttribute("aria-disabled");

  const openLibrary = () => {
    setLibraryOpen(true);
    if (spotifyMac && !spotifyAuthed) {
      setLibraryView("playlists");
      renderMobileTracks(trackSearch?.value || "");
    }
  };

  libraryToggle?.addEventListener("click", () => {
    const opening = !document.body.classList.contains("library-open");
    setLibraryOpen(opening);
    if (opening && spotifyMac && !spotifyAuthed) {
      setLibraryView("playlists");
      renderMobileTracks(trackSearch?.value || "");
    }
  });
  libraryButton?.addEventListener("click", openLibrary);
  libraryClose?.addEventListener("click", () => setLibraryOpen(false));
  libraryBack?.addEventListener("click", () => setLibraryView("playlists"));
  libraryQueue?.addEventListener("click", () => {
    setLibraryOpen(true);
    setLibraryView("queue");
  });
  playerQueue?.addEventListener("click", () => {
    setLibraryOpen(true);
    setLibraryView("queue");
  });
  librarySearch?.addEventListener("click", () => {
    if (trackSearch) trackSearch.value = "";
    setLibraryView("search");
    requestAnimationFrame(() => trackSearch?.focus());
  });
  trackSearch?.addEventListener("input", () => {
    const query = trackSearch.value || "";
    if (spotifyMac && spotifyAuthed && mobileLibraryView === "search") {
      window.clearTimeout(spotifySearchTimer);
      spotifySearchTimer = window.setTimeout(() => {
        void searchSpotifyLibrary(query);
      }, 280);
      return;
    }
    renderMobileTracks(query);
  });

  playerToggle?.addEventListener("click", () => {
    if (spotifyMac && !spotifyAuthed) {
      openLibrary();
      return;
    }
    if (spotifyMac && !mobileTrackID && !mobilePlaying) {
      openLibrary();
      return;
    }
    void postMediaControl("toggle");
  });
  playerPrev?.addEventListener("click", () => {
    if (spotifyMac && spotifyAuthed) {
      skipMobileTrack(-1);
      return;
    }
    void postMediaControl("previous");
  });
  playerNext?.addEventListener("click", () => {
    if (spotifyMac && spotifyAuthed) {
      skipMobileTrack(1);
      return;
    }
    void postMediaControl("next");
  });
  settingsButton?.addEventListener("click", () => {
    setSettingsOpen(!document.body.classList.contains("settings-open"));
  });

  let scrubTime = 0;
  const beginScrub = (event) => {
    if (!(mobilePlaybackDuration > 0)) return;
    event.preventDefault();
    macMediaScrubbing = true;
    nowPlayingProgress?.classList.add("is-scrubbing");
    nowPlayingProgress?.setPointerCapture?.(event.pointerId);
    scrubTime = seekFromClientX(event.clientX) || 0;
    updateNowPlayingRemaining(scrubTime, mobilePlaybackDuration, { fromScrub: true });
  };
  const moveScrub = (event) => {
    if (!macMediaScrubbing) return;
    scrubTime = seekFromClientX(event.clientX) || scrubTime;
    updateNowPlayingRemaining(scrubTime, mobilePlaybackDuration, { fromScrub: true });
  };
  const endScrub = (event) => {
    if (!macMediaScrubbing) return;
    macMediaScrubbing = false;
    nowPlayingProgress?.classList.remove("is-scrubbing");
    if (event?.pointerId != null) {
      try {
        nowPlayingProgress?.releasePointerCapture?.(event.pointerId);
      } catch {
        /* ignore */
      }
    }
    void postMediaControl("seek", { position: scrubTime });
  };
  nowPlayingProgress?.addEventListener("pointerdown", beginScrub);
  nowPlayingProgress?.addEventListener("pointermove", moveScrub);
  nowPlayingProgress?.addEventListener("pointerup", endScrub);
  nowPlayingProgress?.addEventListener("pointercancel", endScrub);

  if (spotifyMac) {
    void loadSpotifyPlaylists();
  }

  void refreshTrackMetadata();
  window.setInterval(() => {
    if (macMediaScrubbing || document.hidden) return;
    void refreshTrackMetadata();
  }, 1500);

  // Keep the progress bar moving smoothly between metadata polls.
  window.setInterval(() => {
    if (macMediaScrubbing || !mobilePlaying || !(mobilePlaybackDuration > 0)) return;
    updateNowPlayingRemaining(
      Math.min(mobilePlaybackDuration, mobilePlaybackCurrent + 0.25),
      mobilePlaybackDuration,
    );
    maybeAdvanceMacQueue();
  }, 250);
  updateQueueBadge();
}

function postPlayerMessage(payload) {
  globalThis.webkit?.messageHandlers?.retroscopePlayer?.postMessage(payload);
}

function setTopControlsOpen(open) {
  if (!IS_IOS_APP || !topControls) return;
  const next = Boolean(open);
  document.body.classList.toggle("top-controls-open", next);
  topControls.setAttribute("aria-hidden", String(!next));
  if (next) {
    setUiHidden(false);
    setLibraryOpen(false);
    document.body.classList.remove("settings-open");
    settingsButton?.setAttribute("aria-expanded", "false");
    window.clearTimeout(chromeIdleTimer);
    updateTopControlsDisplay();
  }
}

function updateTopControlsDisplay() {
  if (!topControlsTitle) return;
  const raw = nowPlayingTitle?.textContent || "Choose a track";
  if (raw.startsWith("Loading ·") || raw.startsWith("Error ·") || raw === "Microphone input") {
    topControlsTitle.textContent = raw;
    if (topControlsArtist) topControlsArtist.textContent = "";
    return;
  }
  const { artist, name } = splitTrackTitle(raw.includes(" · ") ? raw.replace(" · ", " - ") : raw);
  topControlsTitle.textContent = name || raw;
  if (topControlsArtist) topControlsArtist.textContent = artist || "";
  if (topControlsToggle) {
    topControlsToggle.textContent = mobilePlaying ? "❚❚" : "▶";
  }
}

function setUiHidden(hidden) {
  uiHidden = Boolean(hidden);
  document.body.classList.toggle("ui-hidden", uiHidden);
  if (uiHidden) {
    document.body.classList.remove("settings-open");
    settingsButton?.setAttribute("aria-expanded", "false");
    setLibraryOpen(false);
    setTopControlsOpen(false);
    window.clearTimeout(chromeIdleTimer);
  }
}

function bumpChromeIdle() {
  if (!IS_IOS_APP) return;
  if (uiHidden) setUiHidden(false);
  window.clearTimeout(chromeIdleTimer);
  if (
    !mobilePlaying ||
    document.body.classList.contains("library-open") ||
    document.body.classList.contains("settings-open") ||
    document.body.classList.contains("top-controls-open") ||
    mobileScrubbing
  ) {
    return;
  }
  chromeIdleTimer = window.setTimeout(() => {
    if (
      mobilePlaying &&
      !document.body.classList.contains("library-open") &&
      !document.body.classList.contains("settings-open") &&
      !document.body.classList.contains("top-controls-open")
    ) {
      setUiHidden(true);
    }
  }, CHROME_IDLE_MS);
}

function triggerHaptic(style = "light") {
  if (!IS_IOS_APP) return;
  postPlayerMessage({ action: "haptic", style });
}

function loadUpNextQueue() {
  try {
    const legacy = localStorage.getItem("retroscopePlayNextQueue");
    const raw = JSON.parse(localStorage.getItem(UP_NEXT_KEY) || legacy || "[]");
    return Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function saveUpNextQueue() {
  try {
    localStorage.setItem(UP_NEXT_KEY, JSON.stringify(upNextQueue.slice(0, 50)));
    localStorage.removeItem("retroscopePlayNextQueue");
  } catch {
    /* ignore */
  }
  updateQueueBadge();
}

function updateQueueBadge() {
  if (!queueBadge) return;
  const count = upNextQueue.length;
  queueBadge.hidden = count === 0;
  queueBadge.textContent = String(count);
  libraryQueue?.classList.toggle("has-queue", count > 0);
  playerQueue?.classList.toggle("has-queue", count > 0);
  playerQueue?.setAttribute(
    "aria-label",
    count > 0 ? `Open up next queue, ${count} track${count === 1 ? "" : "s"}` : "Open up next queue",
  );
}

function queueAddLast(track) {
  if (!track?.id) return;
  upNextTrackCache.set(track.id, track);
  upNextQueue = upNextQueue.filter((id) => id !== track.id);
  upNextQueue.push(track.id);
  saveUpNextQueue();
  triggerHaptic("light");
  const { name } = splitTrackTitle(track.title);
  flashQueueHint(`Queued · ${name}`);
  if (document.body.classList.contains("library-open") && mobileLibraryView !== "queue") {
    renderMobileTracks(trackSearch?.value?.trim() || "");
  }
}

function removeFromUpNext(trackId) {
  upNextQueue = upNextQueue.filter((id) => id !== trackId);
  upNextTrackCache.delete(trackId);
  saveUpNextQueue();
  if (mobileLibraryView === "queue") renderMobileTracks();
}

function clearUpNextQueue() {
  upNextQueue = [];
  upNextTrackCache.clear();
  saveUpNextQueue();
  if (mobileLibraryView === "queue") renderMobileTracks();
}

function flashQueueHint(message) {
  let hint = document.querySelector("#queueHint");
  if (!hint) {
    hint = document.createElement("div");
    hint.id = "queueHint";
    hint.className = "mode-hint";
    document.body.append(hint);
  }
  hint.textContent = message;
  hint.classList.add("is-visible");
  window.clearTimeout(flashQueueHint.timer);
  flashQueueHint.timer = window.setTimeout(() => hint.classList.remove("is-visible"), 900);
}

function resolveUpNextTracks() {
  return upNextQueue
    .map((id) => mobileTracks.find((track) => track.id === id) || upNextTrackCache.get(id))
    .filter(Boolean);
}

function rememberRecentTrack(track) {
  if (!track?.id) return;
  try {
    localStorage.setItem(LAST_TRACK_KEY, track.id);
    const recent = JSON.parse(localStorage.getItem(RECENT_TRACKS_KEY) || "[]");
    const next = [track.id, ...(Array.isArray(recent) ? recent : [])].filter(
      (id, index, all) => typeof id === "string" && all.indexOf(id) === index,
    );
    localStorage.setItem(RECENT_TRACKS_KEY, JSON.stringify(next.slice(0, 24)));
  } catch {
    /* ignore */
  }
}

function setSettingsOpen(open) {
  const next = Boolean(open);
  document.body.classList.toggle("settings-open", next);
  settingsButton?.setAttribute("aria-expanded", String(next));
  desktopSettingsToggle?.setAttribute("aria-expanded", String(next));
  if (next) {
    setUiHidden(false);
    setLibraryOpen(false);
    setTopControlsOpen(false);
  }
}

function setLibraryOpen(open) {
  document.body.classList.toggle("library-open", open);
  libraryToggle?.setAttribute("aria-expanded", String(open));
  if (open) {
    setTopControlsOpen(false);
    setUiHidden(false);
    document.body.classList.remove("settings-open");
    settingsButton?.setAttribute("aria-expanded", "false");
    const currentTrack = mobileTracks.find((track) => track.id === mobileTrackID);
    const currentPlaylistID = currentTrack?.playlist || (currentTrack ? "Unsorted" : null);
    if (
      currentPlaylistID &&
      mobilePlaylists.some((playlist) => playlist.id === currentPlaylistID)
    ) {
      mobilePlaylistID = currentPlaylistID;
      if (trackSearch) trackSearch.value = "";
      setLibraryView("tracks");
      requestAnimationFrame(() => {
        trackList?.querySelector(".track-item.is-current")?.scrollIntoView({
          block: "center",
        });
      });
    } else {
      setLibraryView("playlists");
    }
  } else {
    trackSearch?.blur();
  }
}

function setLibraryView(view) {
  if (view === "tracks" || view === "search" || view === "queue") {
    mobileLibraryView = view;
  } else {
    mobileLibraryView = "playlists";
  }
  if (musicLibrary) musicLibrary.dataset.view = mobileLibraryView;
  if (libraryBack) {
    libraryBack.hidden = !(
      mobileLibraryView === "tracks" ||
      mobileLibraryView === "search" ||
      mobileLibraryView === "queue"
    );
  }
  if (librarySearch) librarySearch.hidden = mobileLibraryView !== "playlists";
  if (libraryQueue) libraryQueue.hidden = mobileLibraryView === "queue";
  if (trackSearch) {
    trackSearch.hidden = mobileLibraryView === "queue";
    if (mobileLibraryView === "playlists") trackSearch.value = "";
    trackSearch.placeholder =
      mobileLibraryView === "search" ? "Search artists and titles…" : "Search this playlist…";
  }
  renderMobileTracks(trackSearch?.value || "");
}

function formatTrackSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  return `${(bytes / 1_048_576).toFixed(bytes > 10_485_760 ? 0 : 1)} MB`;
}

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatNowPlayingLine(title) {
  const raw = String(title || "").trim();
  if (!raw || raw === "Choose a track" || raw === "Microphone input") return raw || "Choose a track";
  if (raw.startsWith("Loading ·") || raw.startsWith("Error ·")) return raw;
  const { artist, name } = splitTrackTitle(raw);
  return artist ? `${name} · ${artist}` : name;
}

function syncNowPlayingMarquee() {
  if (!nowPlayingTitle || !nowPlayingMarqueeInner) return;
  const marquee = nowPlayingMarqueeInner.parentElement;
  if (!marquee) return;

  nowPlayingMarqueeInner.classList.remove("is-scroll");
  nowPlayingMarqueeInner.classList.add("is-measuring");
  nowPlayingMarqueeInner.style.removeProperty("--marquee-duration");

  const measure = () => {
    const overflows = nowPlayingMarqueeInner.scrollWidth > marquee.clientWidth + 2;
    nowPlayingMarqueeInner.classList.remove("is-measuring");
    nowPlayingMarqueeInner.classList.toggle("is-scroll", overflows);
    if (!overflows) return;

    const travel = nowPlayingMarqueeInner.scrollWidth / 2 + 24;
    const duration = clamp(travel / 28, 8, 24);
    nowPlayingMarqueeInner.style.setProperty("--marquee-duration", `${duration.toFixed(1)}s`);
  };

  requestAnimationFrame(() => {
    requestAnimationFrame(measure);
  });
}

function updateNowPlayingDisplay(title, { keepRaw = false } = {}) {
  if (!nowPlayingTitle || !nowPlayingMarqueeInner) return;
  const line = keepRaw ? String(title || "Choose a track") : formatNowPlayingLine(title);
  nowPlayingTitle.textContent = line;
  if (nowPlayingTitleDuplicate) nowPlayingTitleDuplicate.textContent = line;
  syncNowPlayingMarquee();
  updateTopControlsDisplay();
}

function formatClock(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function updateNowPlayingRemaining(currentTime, duration, { fromScrub = false } = {}) {
  if (!fromScrub && !mobileScrubbing) {
    mobilePlaybackCurrent = Number(currentTime) || 0;
    mobilePlaybackDuration = Number(duration) || 0;
  }
  const current = fromScrub || mobileScrubbing ? currentTime : mobilePlaybackCurrent;
  const total = fromScrub || mobileScrubbing ? duration : mobilePlaybackDuration;
  const ratio = total > 0 ? clamp(current / total, 0, 1) : 0;

  if (nowPlayingProgressFill) {
    nowPlayingProgressFill.style.width = `${(ratio * 100).toFixed(2)}%`;
  }
  if (topControlsProgressFill) {
    topControlsProgressFill.style.width = `${(ratio * 100).toFixed(2)}%`;
  }
  if (nowPlayingProgress) {
    nowPlayingProgress.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
  }
  if (topControlsProgress) {
    topControlsProgress.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
  }
  if (!nowPlayingRemaining) return;
  if (!(total > 0) || !Number.isFinite(total) || !Number.isFinite(current)) {
    nowPlayingRemaining.textContent = "--:--";
    return;
  }
  nowPlayingRemaining.textContent = `-${formatClock(Math.max(0, total - current))}`;
}

function seekFromClientX(clientX, bar = nowPlayingProgress) {
  if (!(mobilePlaybackDuration > 0) || !bar) return;
  const rect = bar.getBoundingClientRect();
  const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
  const time = ratio * mobilePlaybackDuration;
  updateNowPlayingRemaining(time, mobilePlaybackDuration, { fromScrub: true });
  return time;
}

function activeColorBy() {
  const palette = phosphorPalette();
  if (!palette.spectrum) return null;
  if (phosphorPaletteId === "reactive") return "amplitude";
  return MODE_COLOR_BY[currentMode().id] || palette.colorBy || "progress";
}

function pulseTintColor(rgb) {
  if (spectrumPulse <= 0.001) return rgb;
  const amount = spectrumPulse * 0.42;
  const shift = spectrumPulse * 28;
  return [
    clamp(Math.round(rgb[0] + (255 - rgb[0]) * amount + shift * 0.35), 0, 255),
    clamp(Math.round(rgb[1] + (255 - rgb[1]) * amount * 0.55 - shift * 0.1), 0, 255),
    clamp(Math.round(rgb[2] + (255 - rgb[2]) * amount * 0.75 + shift * 0.45), 0, 255),
  ];
}

function pulseSaturateColor(rgb) {
  if (spectrumPulse <= 0.001) return rgb;
  // Push each channel away from the color's luminance instead of toward white.
  // This keeps percussion hits vivid without washing out the ribbon palette.
  const luminance = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  const chromaBoost = 1 + spectrumPulse * 1.35;
  const brightnessBoost = 1 + spectrumPulse * 0.05;
  return rgb.map((channel) =>
    clamp(Math.round((luminance + (channel - luminance) * chromaBoost) * brightnessBoost), 0, 255),
  );
}

function boostLineSaturation(rgb, amount = 0.2) {
  const luminance = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  const boost = 1 + amount;
  return rgb.map((channel) =>
    clamp(Math.round(luminance + (channel - luminance) * boost), 0, 255),
  );
}

function splitTrackTitle(title) {
  const match = String(title || "").match(/^(.*?)\s+[-–—]\s+(.+)$/);
  if (!match) return { artist: "", name: title || "Untitled" };
  return { artist: match[1].trim(), name: match[2].trim() };
}

function formatCatalogExpiry(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function currentPlaylist() {
  return mobilePlaylists.find((playlist) => playlist.id === mobilePlaylistID) || null;
}

function tracksForCurrentPlaylist() {
  if (!mobilePlaylistID) return mobileTracks;
  return mobileTracks.filter((track) => (track.playlist || "Unsorted") === mobilePlaylistID);
}

function selectPlaylist(playlistID) {
  if (!playlistID) return;
  mobilePlaylistID = playlistID;
  try {
    localStorage.setItem(PLAYLIST_STORAGE_KEY, playlistID);
  } catch {
    /* ignore quota / private mode */
  }
  if (trackSearch) trackSearch.value = "";
  if (spotifyMac && spotifyAuthed) {
    void loadSpotifyPlaylistTracks(playlistID);
  }
  setLibraryView("tracks");
}

function resolvePlaylistSelection() {
  if (!mobilePlaylists.length) {
    mobilePlaylistID = null;
    return;
  }
  const saved = (() => {
    try {
      return localStorage.getItem(PLAYLIST_STORAGE_KEY);
    } catch {
      return null;
    }
  })();
  if (saved && mobilePlaylists.some((playlist) => playlist.id === saved)) {
    mobilePlaylistID = saved;
  } else {
    const playing = mobileTracks.find((track) => track.id === mobileTrackID);
    if (playing?.playlist && mobilePlaylists.some((playlist) => playlist.id === playing.playlist)) {
      mobilePlaylistID = playing.playlist;
    } else {
      mobilePlaylistID = mobilePlaylists[0].id;
    }
  }
  ensurePlaylistHasTracks();
}

function ensurePlaylistHasTracks() {
  if (tracksForCurrentPlaylist().length > 0) return;
  const fallback = mobilePlaylists.find((playlist) =>
    mobileTracks.some((track) => (track.playlist || "Unsorted") === playlist.id),
  );
  if (fallback) {
    mobilePlaylistID = fallback.id;
  }
}

function applyMobileCatalog(catalog) {
  mobileCatalogReady = true;
  mobileCatalogError = "";
  mobileCatalogExpiresAt = catalog?.expiresAt || "";
  mobileCatalogSource = catalog?.source || "bundled";
  mobileTracks = Array.isArray(catalog?.tracks) ? catalog.tracks : [];
  if (Array.isArray(catalog?.playlists) && catalog.playlists.length) {
    mobilePlaylists = catalog.playlists;
  } else {
    const counts = new Map();
    for (const track of mobileTracks) {
      const name = track.playlist || "Unsorted";
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    mobilePlaylists = [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: "base" }))
      .map(([name, trackCount]) => ({ id: name, name, trackCount }));
  }
  resolvePlaylistSelection();
  renderMobileTracks(trackSearch?.value || "");
}

async function loadMobileCatalog() {
  try {
    const response = await fetch("retroscope://app/catalog.json");
    if (!response.ok) {
      throw new Error("Music library is unavailable.");
    }
    applyMobileCatalog(await response.json());
  } catch (error) {
    mobileCatalogReady = true;
    mobileCatalogError = error?.message || "Music catalog is missing";
    mobileTracks = [];
    mobilePlaylists = [];
    mobilePlaylistID = null;
    if (nowPlayingTitle) updateNowPlayingDisplay(mobileCatalogError, { keepRaw: true });
    renderMobileTracks(trackSearch?.value || "");
  } finally {
    postPlayerMessage({ action: "ready" });
    postPlayerMessage({ action: "appReady" });
  }
}

function updateLibraryMeta() {
  if (libraryTitle) {
    libraryTitle.textContent =
      mobileLibraryView === "playlists"
        ? "Playlists"
        : mobileLibraryView === "search"
          ? "Search Library"
          : mobileLibraryView === "queue"
            ? "Up Next"
            : currentPlaylist()?.name || "Tracks";
  }
  if (!libraryMeta) return;
  if (mobileCatalogError) {
    libraryMeta.textContent = mobileCatalogError;
    return;
  }
  if (!mobileCatalogReady) {
    libraryMeta.textContent = "Loading catalog…";
    return;
  }
  if (mobileLibraryView === "queue") {
    const count = upNextQueue.length;
    libraryMeta.textContent =
      count === 0 ? "Queue empty · continues with playlist" : `${count} in queue`;
    return;
  }
  const expiry = formatCatalogExpiry(mobileCatalogExpiresAt);
  const sourceLabel =
    mobileCatalogSource === "spotify"
      ? spotifyUser ? `spotify · ${spotifyUser}` : "spotify"
      : mobileCatalogSource === "live"
      ? "live library"
      : mobileCatalogSource === "cached"
        ? "cached library"
        : expiry
          ? `links expire ${expiry}`
          : "";
  if (mobileLibraryView === "playlists") {
    const folderLabel = `${mobilePlaylists.length} playlist${mobilePlaylists.length === 1 ? "" : "s"} · ${mobileTracks.length} tracks`;
    libraryMeta.textContent = sourceLabel ? `${folderLabel} · ${sourceLabel}` : folderLabel;
    return;
  }
  const count =
    mobileLibraryView === "search" ? mobileTracks.length : tracksForCurrentPlaylist().length;
  const countLabel = `${count} track${count === 1 ? "" : "s"}`;
  libraryMeta.textContent = sourceLabel ? `${countLabel} · ${sourceLabel}` : countLabel;
}

function playMobileTrack(track) {
  if (!track) return;
  if (spotifyMac && spotifyAuthed) {
    void playSpotifyTrack(track);
    return;
  }
  mobileTrackID = track.id;
  rememberRecentTrack(track);
  if (track.playlist && track.playlist !== mobilePlaylistID) {
    mobilePlaylistID = track.playlist;
    try {
      localStorage.setItem(PLAYLIST_STORAGE_KEY, track.playlist);
    } catch {
      /* ignore */
    }
  }
  mobilePlaying = false;
  updateNowPlayingDisplay(`Loading · ${track.title}`, { keepRaw: true });
  updateNowPlayingRemaining(0, 0);
  if (playerToggle) playerToggle.textContent = "…";
  renderPlaylistRail();
  renderMobileTracks(trackSearch?.value || "");
  setLibraryOpen(false);
  bumpChromeIdle();
  postPlayerMessage({ action: "play", id: track.id });
}

function skipMobileTrack(delta) {
  if (spotifyMac && spotifyAuthed) {
    if (delta > 0 && upNextQueue.length) {
      while (upNextQueue.length) {
        const nextId = upNextQueue.shift();
        saveUpNextQueue();
        const queued = mobileTracks.find((track) => track.id === nextId) || upNextTrackCache.get(nextId);
        if (queued) {
          void playSpotifyTrack(queued);
          return;
        }
      }
    }
    void postMediaControl(delta > 0 ? "next" : "previous");
    return;
  }
  triggerHaptic("light");
  if (delta > 0 && upNextQueue.length) {
    while (upNextQueue.length) {
      const nextId = upNextQueue.shift();
      saveUpNextQueue();
      const queued = mobileTracks.find((track) => track.id === nextId);
      if (queued) {
        playMobileTrack(queued);
        return;
      }
    }
  }
  const playlistTracks = tracksForCurrentPlaylist();
  if (!playlistTracks.length) {
    setLibraryOpen(true);
    return;
  }
  const currentIndex = playlistTracks.findIndex((track) => track.id === mobileTrackID);
  let nextIndex;
  if (mobileShuffle && delta > 0 && playlistTracks.length > 1) {
    if (currentIndex < 0) {
      nextIndex = Math.floor(Math.random() * playlistTracks.length);
    } else {
      const offset = 1 + Math.floor(Math.random() * (playlistTracks.length - 1));
      nextIndex = (currentIndex + offset) % playlistTracks.length;
    }
  } else {
    nextIndex =
      currentIndex < 0
        ? delta > 0
          ? 0
          : playlistTracks.length - 1
        : (currentIndex + delta + playlistTracks.length) % playlistTracks.length;
  }
  playMobileTrack(playlistTracks[nextIndex]);
}

function maybeAdvanceMacQueue() {
  if (
    !spotifyMac ||
    !spotifyAuthed ||
    !mobilePlaying ||
    !mobileTrackID ||
    macQueueAdvanceFor === mobileTrackID ||
    !(mobilePlaybackDuration > 0) ||
    mobilePlaybackDuration - mobilePlaybackCurrent > 0.45
  ) {
    return;
  }

  while (upNextQueue.length) {
    const nextId = upNextQueue.shift();
    saveUpNextQueue();
    const queued = mobileTracks.find((track) => track.id === nextId) || upNextTrackCache.get(nextId);
    if (queued) {
      macQueueAdvanceFor = mobileTrackID;
      void playSpotifyTrack(queued);
      return;
    }
  }
}

function maybeResumeLastTrack() {
  if (resumeAttempted || !IS_IOS_APP || !mobileCatalogReady || mobileCatalogError) return;
  resumeAttempted = true;
  let lastId = "";
  try {
    lastId = localStorage.getItem(LAST_TRACK_KEY) || "";
  } catch {
    lastId = "";
  }
  if (!lastId) return;
  const track = mobileTracks.find((item) => item.id === lastId);
  if (track) playMobileTrack(track);
}

function renderPlaylistRail() {
  if (!playlistRail) return;
  playlistRail.replaceChildren();
  if (spotifyMac && !spotifyAuthed) {
    renderSpotifyConnectPanel(playlistRail);
    return;
  }
  if (!mobileCatalogReady && !mobileCatalogError && spotifyMac) {
    const loading = document.createElement("div");
    loading.className = "track-empty";
    loading.textContent = "Loading Spotify library…";
    playlistRail.append(loading);
    return;
  }
  if (!mobilePlaylists.length && mobileCatalogReady) {
    const empty = document.createElement("div");
    empty.className = "track-empty";
    empty.textContent = mobileCatalogError || "No playlists found";
    playlistRail.append(empty);
    return;
  }
  mobilePlaylists.forEach((playlist) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "playlist-folder";
    button.setAttribute("role", "listitem");
    const icon = document.createElement("span");
    icon.className = "playlist-folder-icon";
    icon.textContent = "▱";
    const label = document.createElement("span");
    label.className = "playlist-folder-label";
    label.textContent = playlist.name;
    const count = document.createElement("span");
    count.className = "playlist-folder-count";
    count.textContent = `${playlist.trackCount ?? 0} tracks`;
    const chevron = document.createElement("span");
    chevron.className = "playlist-folder-chevron";
    chevron.textContent = "›";
    button.append(icon, label, count, chevron);
    button.addEventListener("click", () => selectPlaylist(playlist.id));
    playlistRail.append(button);
  });
}

function renderQueueView() {
  if (!trackList) return;
  trackList.replaceChildren();
  updateLibraryMeta();

  const now = mobileTracks.find((track) => track.id === mobileTrackID);
  if (now) {
    const section = document.createElement("div");
    section.className = "queue-section-label";
    section.textContent = "Now playing";
    trackList.append(section);
    trackList.append(buildTrackRow(now, { indexLabel: "▶", staticRow: true }));
  }

  const queued = resolveUpNextTracks();
  const header = document.createElement("div");
  header.className = "queue-toolbar";
  const label = document.createElement("div");
  label.className = "queue-section-label";
  label.textContent = "Next up";
  header.append(label);
  if (queued.length) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "queue-clear";
    clear.textContent = "Clear";
    clear.addEventListener("click", () => {
      clearUpNextQueue();
      triggerHaptic("light");
    });
    header.append(clear);
  }
  trackList.append(header);

  if (!queued.length) {
    const empty = document.createElement("div");
    empty.className = "track-empty";
    empty.textContent = spotifyMac
      ? "Nothing queued · use + beside a track"
      : "Nothing queued · swipe a track left to queue";
    trackList.append(empty);
    return;
  }

  queued.forEach((track, index) => {
    trackList.append(
      buildTrackRow(track, {
        indexLabel: String(index + 1).padStart(2, "0"),
        queueMode: true,
      }),
    );
  });
}

function attachTrackSwipe(row, track, mode = "play") {
  const surface = row.querySelector(".track-swipe-content");
  const bg = row.querySelector(".track-swipe-bg");
  if (!surface) return;

  let startX = 0;
  let startY = 0;
  let offsetX = 0;
  let tracking = false;
  let swiping = false;
  const reveal = mode === "remove" ? 88 : 72;
  const commit = mode === "remove" ? 56 : 48;

  const reset = (animate = true) => {
    surface.style.transition = animate ? "transform 0.18s ease" : "none";
    surface.style.transform = "";
    bg?.classList.remove("is-active");
    row.classList.remove("is-swiping");
    offsetX = 0;
    swiping = false;
    tracking = false;
  };

  surface.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    tracking = true;
    swiping = false;
    startX = event.clientX;
    startY = event.clientY;
    offsetX = 0;
    surface.style.transition = "none";
    surface.setPointerCapture?.(event.pointerId);
  });

  surface.addEventListener("pointermove", (event) => {
    if (!tracking) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!swiping) {
      if (Math.abs(dy) > Math.abs(dx) + 8 && Math.abs(dy) > 12) {
        tracking = false;
        return;
      }
      if (Math.abs(dx) < 10) return;
      swiping = true;
      row.classList.add("is-swiping");
    }
    offsetX = clamp(dx, -reveal, 0);
    surface.style.transform = `translateX(${offsetX}px)`;
    bg?.classList.toggle("is-active", offsetX <= -commit * 0.55);
  });

  surface.addEventListener("pointerup", (event) => {
    if (!tracking) return;
    tracking = false;
    try {
      surface.releasePointerCapture?.(event.pointerId);
    } catch {
      /* ignore */
    }

    if (swiping && offsetX <= -commit) {
      reset(true);
      if (mode === "remove") {
        removeFromUpNext(track.id);
        triggerHaptic("light");
      } else {
        queueAddLast(track);
      }
      return;
    }

    reset(true);
    if (!swiping && Math.hypot(event.clientX - startX, event.clientY - startY) <= 12) {
      playMobileTrack(track);
    }
  });

  surface.addEventListener("pointercancel", () => reset(true));
}

function buildTrackRow(track, options = {}) {
  const { artist, name } = splitTrackTitle(track.title);
  const isCurrent = track.id === mobileTrackID;
  const isQueued = upNextQueue.includes(track.id);

  const status = options.queueMode
    ? ""
    : isCurrent
      ? mobilePlaying
        ? "PLAYING"
        : "CURRENT"
      : isQueued
        ? "IN QUEUE"
        : formatTrackSize(track.size);

  const statusClass =
    !options.queueMode && (isCurrent || isQueued) ? " track-status" : "";

  const button = document.createElement("button");
  button.type = "button";
  button.className = `track-item${isCurrent ? " is-current" : ""}${isCurrent && mobilePlaying ? " is-playing" : ""}${isQueued && !options.queueMode ? " is-queued" : ""}`;
  button.setAttribute("role", "listitem");
  if (isCurrent) button.setAttribute("aria-current", "true");

  button.innerHTML = `
    <span class="track-index">${escapeHTML(options.indexLabel || "")}</span>
    <span class="track-copy">
      <span class="track-name">${escapeHTML(name)}</span>
      ${artist ? `<span class="track-artist">${escapeHTML(artist)}</span>` : ""}
    </span>
    <span class="track-size${statusClass}">${escapeHTML(status || "")}</span>
  `;

  if (options.staticRow) {
    button.addEventListener("click", () => playMobileTrack(track));
    return button;
  }

  const row = document.createElement("div");
  row.className = "track-swipe-row";

  const bgLabel = options.queueMode ? "Remove" : "Queue";
  const bgClass = options.queueMode ? "track-swipe-bg-remove" : "track-swipe-bg-queue";
  const bg = document.createElement("div");
  bg.className = `track-swipe-bg ${bgClass}`;
  bg.textContent = bgLabel;

  button.classList.add("track-swipe-content");
  row.append(bg, button);
  if (spotifyMac) {
    const queueAction = document.createElement("button");
    queueAction.type = "button";
    queueAction.className = "track-queue-action";
    queueAction.textContent = options.queueMode ? "×" : isQueued ? "✓" : "+";
    queueAction.setAttribute(
      "aria-label",
      options.queueMode
        ? `Remove ${name} from queue`
        : isQueued
          ? `${name} is queued`
          : `Add ${name} to queue`,
    );
    queueAction.disabled = isQueued && !options.queueMode;
    queueAction.addEventListener("click", (event) => {
      event.stopPropagation();
      if (options.queueMode) {
        removeFromUpNext(track.id);
      } else {
        queueAddLast(track);
      }
    });
    row.append(queueAction);
  }
  attachTrackSwipe(row, track, options.queueMode ? "remove" : "play");
  return row;
}

function renderMobileTracks(query = "") {
  if (!trackList) return;
  updateLibraryMeta();
  updateQueueBadge();
  renderPlaylistRail();

  if (mobileLibraryView === "playlists") {
    trackList.replaceChildren();
    return;
  }

  if (mobileLibraryView === "queue") {
    renderQueueView();
    return;
  }

  const playlistTracks =
    mobileLibraryView === "search" ? mobileTracks : tracksForCurrentPlaylist();
  const needle = query.trim().toLocaleLowerCase();
  const filtered =
    mobileLibraryView === "search" && !needle
      ? []
      : playlistTracks.filter((track) => {
          const { artist, name } = splitTrackTitle(track.title);
          return [track.artist, track.name, artist, name, track.title, track.playlist].some((value) =>
            String(value || "")
              .toLocaleLowerCase()
              .includes(needle),
          );
        });
  trackList.replaceChildren();

  if (!mobileCatalogReady && !mobileCatalogError) {
    const loading = document.createElement("div");
    loading.className = "track-empty";
    loading.textContent = spotifyMac ? "Loading Spotify library…" : "Loading library from Cloudflare…";
    trackList.append(loading);
    return;
  }

  if (spotifyMac && !spotifyAuthed) {
    renderSpotifyConnectPanel(trackList);
    return;
  }

  if (mobileLibraryView === "search" && needle) {
    const artistHits = mobilePlaylists.filter((playlist) =>
      playlist.name.toLocaleLowerCase().includes(needle),
    );
    artistHits.slice(0, 8).forEach((playlist) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "search-artist-hit";
      button.innerHTML = `<strong>${escapeHTML(playlist.name)}</strong><span>${playlist.trackCount || 0} tracks ›</span>`;
      button.addEventListener("click", () => selectPlaylist(playlist.id));
      trackList.append(button);
    });
  }

  if (filtered.length) {
    const fragment = document.createDocumentFragment();
    filtered.forEach((track) => {
      const trackNumber = String(
        Math.max(1, playlistTracks.findIndex((item) => item.id === track.id) + 1),
      ).padStart(2, "0");
      fragment.append(buildTrackRow(track, { indexLabel: trackNumber }));
    });
    trackList.append(fragment);
  }

  if (!filtered.length && !(mobileLibraryView === "search" && needle && trackList.children.length)) {
    const empty = document.createElement("div");
    empty.className = "track-empty";
    empty.textContent = mobileCatalogError
      ? mobileCatalogError
      : mobileLibraryView === "search" && !needle
        ? "Search by artist or title"
      : playlistTracks.length
        ? mobileLibraryView === "search"
          ? "No matching artists or titles"
          : "No matching tracks"
        : mobileTracks.length
          ? "This playlist is empty"
          : "Catalog is empty — regenerate on Mac, then rebuild";
    trackList.append(empty);
  }
}

function setupMobilePlayer() {
  if (!IS_IOS_APP) return;
  try {
    mobileShuffle = localStorage.getItem(SHUFFLE_STORAGE_KEY) === "true";
  } catch {
    mobileShuffle = false;
  }
  playerShuffle?.classList.toggle("is-active", mobileShuffle);
  playerShuffle?.setAttribute("aria-pressed", String(mobileShuffle));

  const touchChrome = () => bumpChromeIdle();
  const toggleLibrary = () => {
    touchChrome();
    setLibraryOpen(!document.body.classList.contains("library-open"));
  };
  libraryToggle?.addEventListener("click", toggleLibrary);
  libraryButton?.addEventListener("click", toggleLibrary);
  libraryClose?.addEventListener("click", () => setLibraryOpen(false));
  libraryBack?.addEventListener("click", () => setLibraryView("playlists"));
  libraryQueue?.addEventListener("click", () => {
    setLibraryOpen(true);
    setLibraryView("queue");
  });
  librarySearch?.addEventListener("click", () => {
    if (trackSearch) trackSearch.value = "";
    setLibraryView("search");
    requestAnimationFrame(() => trackSearch?.focus());
  });
  settingsButton?.addEventListener("click", () => {
    touchChrome();
    setSettingsOpen(!document.body.classList.contains("settings-open"));
  });
  settingsClose?.addEventListener("click", () => setSettingsOpen(false));
  trackSearch?.addEventListener("input", () => renderMobileTracks(trackSearch.value));
  playerToggle?.addEventListener("click", () => {
    touchChrome();
    if (!mobileTrackID) {
      setLibraryOpen(true);
      return;
    }
    postPlayerMessage({ action: "toggle" });
  });
  playerPrev?.addEventListener("click", () => {
    touchChrome();
    skipMobileTrack(-1);
  });
  playerNext?.addEventListener("click", () => {
    touchChrome();
    skipMobileTrack(1);
  });
  playerShuffle?.addEventListener("click", () => {
    touchChrome();
    mobileShuffle = !mobileShuffle;
    playerShuffle.classList.toggle("is-active", mobileShuffle);
    playerShuffle.setAttribute("aria-pressed", String(mobileShuffle));
    try {
      localStorage.setItem(SHUFFLE_STORAGE_KEY, String(mobileShuffle));
    } catch {
      /* ignore quota / private mode */
    }
  });
  microphoneButton?.addEventListener("click", () => {
    mobileTrackID = null;
    mobilePlaying = false;
    updateNowPlayingDisplay("Microphone input", { keepRaw: true });
    updateNowPlayingRemaining(0, 0);
    if (playerToggle) playerToggle.textContent = "▶";
    setLibraryOpen(false);
    renderMobileTracks(trackSearch?.value || "");
    postPlayerMessage({ action: "microphone" });
  });

  let scrubTime = 0;
  const beginScrub = (event) => {
    if (!(mobilePlaybackDuration > 0)) return;
    mobileScrubbing = true;
    nowPlayingProgress?.classList.add("is-scrubbing");
    nowPlayingProgress?.setPointerCapture?.(event.pointerId);
    scrubTime = seekFromClientX(event.clientX) || 0;
    touchChrome();
  };
  const moveScrub = (event) => {
    if (!mobileScrubbing) return;
    scrubTime = seekFromClientX(event.clientX) || scrubTime;
  };
  const endScrub = (event) => {
    if (!mobileScrubbing) return;
    mobileScrubbing = false;
    nowPlayingProgress?.classList.remove("is-scrubbing");
    if (event?.pointerId != null) {
      try {
        nowPlayingProgress?.releasePointerCapture?.(event.pointerId);
      } catch {
        /* ignore */
      }
    }
    postPlayerMessage({ action: "seek", time: scrubTime });
    mobilePlaybackCurrent = scrubTime;
    bumpChromeIdle();
  };
  nowPlayingProgress?.addEventListener("pointerdown", beginScrub);
  nowPlayingProgress?.addEventListener("pointermove", moveScrub);
  nowPlayingProgress?.addEventListener("pointerup", endScrub);
  nowPlayingProgress?.addEventListener("pointercancel", endScrub);

  topControlsClose?.addEventListener("click", () => setTopControlsOpen(false));
  topControlsToggle?.addEventListener("click", () => {
    touchChrome();
    if (!mobileTrackID) {
      setTopControlsOpen(false);
      setLibraryOpen(true);
      return;
    }
    postPlayerMessage({ action: "toggle" });
  });
  topControlsPrev?.addEventListener("click", () => {
    touchChrome();
    skipMobileTrack(-1);
  });
  topControlsNext?.addEventListener("click", () => {
    touchChrome();
    skipMobileTrack(1);
  });
  topControlsSettings?.addEventListener("click", () => {
    setTopControlsOpen(false);
    setSettingsOpen(true);
  });
  topControlsQueue?.addEventListener("click", () => {
    setTopControlsOpen(false);
    setLibraryOpen(true);
    setLibraryView("queue");
  });
  topControlsLibrary?.addEventListener("click", () => {
    setTopControlsOpen(false);
    setLibraryOpen(true);
  });
  topControlsMic?.addEventListener("click", () => {
    microphoneButton?.click();
    setTopControlsOpen(false);
  });

  const beginTopScrub = (event) => {
    if (!(mobilePlaybackDuration > 0)) return;
    mobileScrubbing = true;
    topControlsProgress?.classList.add("is-scrubbing");
    topControlsProgress?.setPointerCapture?.(event.pointerId);
    scrubTime = seekFromClientX(event.clientX, topControlsProgress) || 0;
    touchChrome();
  };
  const moveTopScrub = (event) => {
    if (!mobileScrubbing) return;
    scrubTime = seekFromClientX(event.clientX, topControlsProgress) || scrubTime;
  };
  const endTopScrub = (event) => {
    if (!mobileScrubbing) return;
    mobileScrubbing = false;
    topControlsProgress?.classList.remove("is-scrubbing");
    if (event?.pointerId != null) {
      try {
        topControlsProgress?.releasePointerCapture?.(event.pointerId);
      } catch {
        /* ignore */
      }
    }
    postPlayerMessage({ action: "seek", time: scrubTime });
    mobilePlaybackCurrent = scrubTime;
    bumpChromeIdle();
  };
  topControlsProgress?.addEventListener("pointerdown", beginTopScrub);
  topControlsProgress?.addEventListener("pointermove", moveTopScrub);
  topControlsProgress?.addEventListener("pointerup", endTopScrub);
  topControlsProgress?.addEventListener("pointercancel", endTopScrub);

  document.querySelector("#mobilePlayer")?.addEventListener("pointerdown", touchChrome);

  globalThis.__retroscopeSetCatalog = (catalog) => {
    applyMobileCatalog(catalog);
    maybeResumeLastTrack();
  };
  globalThis.__retroscopeCatalogError = (message) => {
    mobileCatalogReady = true;
    mobileCatalogError = message || "Music catalog is missing";
    mobileTracks = [];
    mobilePlaylists = [];
    mobilePlaylistID = null;
    if (nowPlayingTitle) updateNowPlayingDisplay(mobileCatalogError, { keepRaw: true });
    updateNowPlayingRemaining(0, 0);
    renderMobileTracks(trackSearch?.value || "");
  };
  globalThis.__retroscopePlaybackState = (state) => {
    mobilePlaying = Boolean(state?.playing);
    const toggleLabel = state?.loading ? "…" : mobilePlaying ? "❚❚" : "▶";
    if (playerToggle) playerToggle.textContent = toggleLabel;
    if (topControlsToggle) topControlsToggle.textContent = toggleLabel;
    if (state?.error) {
      updateNowPlayingDisplay(`Error · ${state.error}`, { keepRaw: true });
      updateNowPlayingRemaining(0, 0);
    } else if (state?.loading) {
      updateNowPlayingDisplay(`Loading · ${state?.title || "Track"}`, { keepRaw: true });
      updateNowPlayingRemaining(0, 0);
    } else {
      updateNowPlayingDisplay(state?.title || "Choose a track");
    }
    if (state?.title) updateTrackReadout(state.title);
    if (document.body.classList.contains("library-open")) {
      renderMobileTracks(trackSearch?.value || "");
    }
    if (mobilePlaying && !uiHidden) bumpChromeIdle();
    else window.clearTimeout(chromeIdleTimer);
  };
  globalThis.__retroscopePlaybackProgress = (progress) => {
    if (mobileScrubbing) return;
    updateNowPlayingRemaining(Number(progress?.currentTime) || 0, Number(progress?.duration) || 0);
  };
  globalThis.__retroscopePlaybackEnded = () => skipMobileTrack(1);
  globalThis.__retroscopeRemoteSkip = (delta) => skipMobileTrack(Number(delta) || 0);
  globalThis.__retroscopeAppForeground = () => {
    syncNowPlayingMarquee();
    updateTopControlsDisplay();
    if (mobilePlaying) bumpChromeIdle();
  };

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) globalThis.__retroscopeAppForeground?.();
  });

  updateQueueBadge();
  renderMobileTracks();
  window.addEventListener("resize", () => {
    syncNowPlayingMarquee();
  });
  if (typeof ResizeObserver !== "undefined" && nowPlayingMarqueeInner?.parentElement) {
    const marqueeObserver = new ResizeObserver(() => syncNowPlayingMarquee());
    marqueeObserver.observe(nowPlayingMarqueeInner.parentElement);
  }
  void loadMobileCatalog().then(() => maybeResumeLastTrack());
}

function setupControls() {
  const savedGain = localStorage.getItem("visualizerGain");
  if (savedGain && gainInput) {
    gainInput.value = savedGain;
    postSettings({ gain: Number(savedGain) });
  }

  const savedIntensity = localStorage.getItem("oscilloscopeIntensity");
  if (savedIntensity && intensityInput) {
    const intensity = Number(savedIntensity);
    if (Number.isFinite(intensity)) {
      intensityInput.value = String(intensity);
      analogIntensity = intensity;
    }
  }

  const savedPersistence = localStorage.getItem("oscilloscopePersistence");
  if (savedPersistence && persistenceInput) {
    const persistence = Number(savedPersistence);
    if (Number.isFinite(persistence)) {
      persistenceInput.value = String(persistence);
      analogPersistence = persistence;
    }
  }

  const savedFocus = localStorage.getItem("oscilloscopeFocus");
  if (savedFocus && focusInput) {
    const focus = Number(savedFocus);
    if (Number.isFinite(focus)) {
      analogFocus = clamp(focus, 0, 1);
      focusInput.value = String(analogFocus);
    }
  }

  const savedColor = localStorage.getItem(PHOSPHOR_STORAGE_KEY);
  if (savedColor && PHOSPHOR_PALETTES[savedColor]) {
    setPhosphorPalette(savedColor, { persist: false });
  } else {
    syncPhosphorHud();
  }
  localStorage.removeItem("oscilloscopeCymatics");

  gainInput?.addEventListener("input", () => {
    const gain = Number(gainInput.value);
    localStorage.setItem("visualizerGain", String(gain));
    postSettings({ gain });
  });

  modeSelect?.addEventListener("change", () => {
    const nextIndex = modeIndexForId(modeSelect.value);
    if (nextIndex === modeIndex) return;
    modeIndex = nextIndex;
    saveModeIndex(modeIndex);
    resetArtState();
    clearPhosphor();
    updateModeLabel();
    document.body.dataset.vizMode = currentMode().id;
    triggerHaptic("medium");
  });

  intensityInput?.addEventListener("input", () => {
    analogIntensity = Number.isFinite(Number(intensityInput.value)) ? Number(intensityInput.value) : 0.85;
    localStorage.setItem("oscilloscopeIntensity", String(analogIntensity));
    saveVisualSettings();
  });

  persistenceInput?.addEventListener("input", () => {
    analogPersistence = Number.isFinite(Number(persistenceInput.value)) ? Number(persistenceInput.value) : 0.58;
    localStorage.setItem("oscilloscopePersistence", String(analogPersistence));
    saveVisualSettings();
  });

  focusInput?.addEventListener("input", () => {
    analogFocus = Number.isFinite(Number(focusInput.value)) ? clamp(Number(focusInput.value), 0, 1) : 0.68;
    localStorage.setItem("oscilloscopeFocus", String(analogFocus));
    saveVisualSettings();
  });

  colorTempInput?.addEventListener("change", () => {
    if (!PHOSPHOR_PALETTES[colorTempInput.value]) return;
    setPhosphorPalette(colorTempInput.value);
    saveVisualSettings();
  });

  deviceSelect?.addEventListener("change", () => {
    const index = Number(deviceSelect.value);
    if (!Number.isFinite(index)) return;
    switchDevice(index);
  });

  document.addEventListener("pointerdown", (event) => {
    if (event.target instanceof HTMLSelectElement) return;
    focusVisualizerSurface();
  });

  document.addEventListener("keydown", async (event) => {
    if (!isShortcutTarget(event.target) || !isHandledShortcutKey(event)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (event.key === "f" || event.key === "F") {
      await toggleFullscreenMode();
      return;
    }
    if (event.key === "h" || event.key === "H") {
      setUiHidden(!uiHidden);
      return;
    }
    if (event.key === "m" || event.key === "M") {
      cycleMode(1);
      return;
    }
    if (!IS_IOS_APP && (event.key === "s" || event.key === "S")) {
      setSettingsOpen(!document.body.classList.contains("settings-open"));
      return;
    }
    if (!IS_IOS_APP && event.key === "Escape") {
      setSettingsOpen(false);
      return;
    }
    if (macMediaControl && event.key === " ") {
      postMediaControl("toggle");
      return;
    }
    if (macMediaControl && event.key === "ArrowLeft") {
      if (spotifyMac && spotifyAuthed) {
        skipMobileTrack(-1);
      } else {
        postMediaControl("previous");
      }
      return;
    }
    if (macMediaControl && event.key === "ArrowRight") {
      if (spotifyMac && spotifyAuthed) {
        skipMobileTrack(1);
      } else {
        postMediaControl("next");
      }
      return;
    }
    if (event.key === "+" || event.key === "=") {
      if (!gainInput) return;
      gainInput.value = String(Math.min(3, Number(gainInput.value) + 0.1));
      gainInput.dispatchEvent(new Event("input"));
      return;
    }
    if (event.key === "-" || event.key === "_") {
      if (!gainInput) return;
      gainInput.value = String(Math.max(0.25, Number(gainInput.value) - 0.1));
      gainInput.dispatchEvent(new Event("input"));
    }
  });

  desktopSettingsToggle?.addEventListener("click", () => {
    setSettingsOpen(!document.body.classList.contains("settings-open"));
  });
  if (!IS_IOS_APP) {
    settingsClose?.addEventListener("click", () => setSettingsOpen(false));
  }

  focusVisualizerSurface();

  if (IS_IOS_APP) {
    let pointerStart = null;
    let modeHintTimer = null;
    const flashModeHint = () => {
      let hint = document.querySelector("#modeHint");
      if (!hint) {
        hint = document.createElement("div");
        hint.id = "modeHint";
        hint.className = "mode-hint";
        document.body.append(hint);
      }
      hint.textContent = currentMode().name;
      hint.classList.add("is-visible");
      window.clearTimeout(modeHintTimer);
      modeHintTimer = window.setTimeout(() => hint.classList.remove("is-visible"), 900);
    };

    scopeCanvas.addEventListener("pointerdown", (event) => {
      pointerStart = { x: event.clientX, y: event.clientY, time: performance.now() };
    });
    scopeCanvas.addEventListener("pointerup", (event) => {
      if (!pointerStart) return;
      const dx = event.clientX - pointerStart.x;
      const dy = event.clientY - pointerStart.y;
      const startY = pointerStart.y;
      const distance = Math.hypot(dx, dy);
      const duration = performance.now() - pointerStart.time;
      pointerStart = null;

      const topZone = Math.max(96, window.innerHeight * 0.2);

      // Swipe down from top → quick controls sheet.
      if (
        distance >= 48 &&
        duration <= 700 &&
        dy > 0 &&
        Math.abs(dy) > Math.abs(dx) * 1.15 &&
        startY <= topZone
      ) {
        setTopControlsOpen(true);
        triggerHaptic("light");
        return;
      }

      // Swipe up while controls are open → close sheet.
      if (
        document.body.classList.contains("top-controls-open") &&
        distance >= 36 &&
        duration <= 700 &&
        dy < 0 &&
        Math.abs(dy) > Math.abs(dx) * 1.15
      ) {
        setTopControlsOpen(false);
        return;
      }

      // Horizontal swipe → change visualizer mode.
      if (distance >= 48 && duration <= 700 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        cycleMode(dx < 0 ? 1 : -1);
        flashModeHint();
        bumpChromeIdle();
        return;
      }

      // Tap canvas: immersive visualizer only ↔ slim controls.
      if (distance > 12 || duration > 500) return;
      if (document.body.classList.contains("top-controls-open")) {
        setTopControlsOpen(false);
        return;
      }
      if (uiHidden) {
        setUiHidden(false);
        bumpChromeIdle();
      } else {
        setUiHidden(true);
      }
    });
    scopeCanvas.addEventListener("pointercancel", () => {
      pointerStart = null;
    });
  }

  if (IS_IOS_APP) {
    deviceSetting.hidden = true;
    serverDemo = false;
    setupMobilePlayer();
  } else {
    Promise.all([loadDevices(), loadInitialState()]).then(() => {
      restoreSavedDevice();
      syncDemoUiState();
      if (!macMediaControl) {
        refreshTrackMetadata();
        window.setInterval(refreshTrackMetadata, 4000);
      }
    });
  }
}

function getAudio(dt) {
  const data = latest || {
    rms: 0,
    peak: 0,
    active: false,
    waveform: [],
    pcm: [],
    pcmRight: [],
  };

  const pcm = data.pcm?.length >= 64 ? data.pcm : data.waveform || [];
  const pcmRight = data.pcmRight?.length >= 64 ? data.pcmRight : pcm;
  let stereo = pcm.length >= 64 && pcmRight.length >= 64;
  if (stereo) {
    stereo = false;
    for (let i = 0; i < 64; i += 4) {
      if (Math.abs((pcm[i] || 0) - (pcmRight[i] || 0)) > 0.002) {
        stereo = true;
        break;
      }
    }
  }
  const leftRaw = resampleChannel(pcm, SAMPLE_COUNT);
  const rightRaw = resampleChannel(pcmRight, SAMPLE_COUNT);
  const monoRaw = new Float32Array(SAMPLE_COUNT);

  let peak = Math.max(0.01, data.peak || 0);
  let bassState = bassFilter;
  let trebleState = trebleFilter;
  const sampleRate = Number(data.sampleRate) > 0 ? Number(data.sampleRate) : 44_100;
  const bassOut = new Float32Array(SAMPLE_COUNT);
  const trebleOut = new Float32Array(SAMPLE_COUNT);

  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const left = leftRaw[i] || 0;
    const right = rightRaw[i] || 0;
    monoRaw[i] = (left + right) * 0.5;
    peak = Math.max(peak, Math.abs(left), Math.abs(right));

    bassState = onePoleLowpass(monoRaw[i], bassState, 180, sampleRate);
    trebleState = onePoleLowpass(monoRaw[i], trebleState, 2200, sampleRate);
    bassOut[i] = bassState;
    trebleOut[i] = monoRaw[i] - trebleState;
  }

  bassFilter = bassState;
  trebleFilter = trebleState;
  autoScale = smoothValue(autoScale, peak, 8, 0.7, dt);

  smoothArray(displayWaveform, monoRaw, 26, 14, dt);
  smoothArray(displayLeft, leftRaw, 26, 14, dt);
  smoothArray(displayRight, rightRaw, 26, 14, dt);
  smoothArray(displayBass, bassOut, 18, 10, dt);
  smoothArray(displayTreble, trebleOut, 22, 12, dt);

  let xyPeak = 0.01;
  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    xyPeak = Math.max(xyPeak, Math.abs(displayLeft[i] || 0), Math.abs(displayRight[i] || 0));
  }
  lissajousScale = smoothValue(lissajousScale, xyPeak, 4.5, 0.75, dt);

  const metrics = data.metrics || {};
  return {
    ...data,
    metrics,
    beatPulse: metrics.beatPulse || 0,
    transient: metrics.transient || 0,
    beatPhase: metrics.beatPhase || 0,
    tonality: metrics.tonality || 0,
    beatConfidence: metrics.bpmConfidence || 0,
    bpm: metrics.bpm || 0,
    rhythm: metrics.rhythm || 0,
    onsetRate: metrics.onsetRate || 0,
    level: Math.min(1, Math.max(data.rms || 0, data.peak || 0) / Math.max(0.02, autoScale)),
    samples: monoRaw,
    scopeSamples: displayWaveform,
    left: displayLeft,
    right: displayRight,
    bass: displayBass,
    treble: displayTreble,
    stereo,
  };
}

function findTriggerIndex(samples) {
  const midpoint = Math.floor(samples.length * 0.18);
  const end = Math.floor(samples.length * 0.78);
  for (let i = midpoint; i < end; i += 1) {
    if (samples[i - 1] < 0 && samples[i] >= 0) {
      return i;
    }
  }
  return Math.floor(samples.length * 0.25);
}

function viewFrame() {
  if (IS_IOS_APP) {
    return {
      edge: 0.02,
      centerY: height * 0.5,
      scopeHeight: Math.min(height * 0.86, width * 1.15),
      scopeAmplitude: Math.min(height * 0.4, width * 0.46),
      lissajousRadius: Math.min(width * 0.9, height * 0.78),
      lissajousFill: 0.9,
      spiroRadius: Math.min(width, height) * 0.46,
      lorenzScale: Math.min(width, height) * 0.48,
      lorenzChamber: Math.min(width, height) * 0.5,
      flowRadius: Math.min(width * 0.94, height * 0.88) * 0.5,
    };
  }
  return {
    edge: 0.02,
    centerY: height * 0.5,
    scopeHeight: Math.min(height * 0.72, width * 0.42),
    scopeAmplitude: Math.min(height * 0.36, width * 0.21),
    lissajousRadius: Math.min(width * 0.56, height * 0.54),
    lissajousFill: 0.72,
    spiroRadius: Math.min(width, height) * 0.34,
    lorenzScale: Math.min(width, height) * 0.34,
    lorenzChamber: Math.min(width, height) * 0.365,
    flowRadius: Math.min(width * 0.94, height * 0.88) * 0.5,
  };
}

function scopeBounds() {
  const frame = viewFrame();
  const left = width * frame.edge;
  const right = width * (1 - frame.edge);
  const centerY = frame.centerY;
  const scopeHeight = frame.scopeHeight;
  return {
    centerY,
    scopeHeight,
    left,
    right,
    top: centerY - scopeHeight * 0.5,
    bottom: centerY + scopeHeight * 0.5,
    gridWidth: right - left,
  };
}

function drawTimeGrid(bounds) {
  const { centerY, scopeHeight, left, right, top, bottom, gridWidth } = bounds;
  const palette = phosphorPalette();
  const [r, g, b] = palette.glass;

  scopeCtx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.11)`;
  scopeCtx.lineWidth = 1;

  for (let i = 0; i <= 10; i += 1) {
    const x = left + gridWidth * (i / 10);
    scopeCtx.beginPath();
    scopeCtx.moveTo(x, top);
    scopeCtx.lineTo(x, bottom);
    scopeCtx.stroke();
  }

  for (let i = 0; i <= 8; i += 1) {
    const y = top + scopeHeight * (i / 8);
    scopeCtx.beginPath();
    scopeCtx.moveTo(left, y);
    scopeCtx.lineTo(right, y);
    scopeCtx.stroke();
  }

  scopeCtx.strokeStyle = palette.label;
  scopeCtx.beginPath();
  scopeCtx.moveTo(left, centerY);
  scopeCtx.lineTo(right, centerY);
  scopeCtx.stroke();

  scopeCtx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.16)`;
  scopeCtx.strokeRect(left, top, gridWidth, scopeHeight);
}

function drawTrace(ctx, samples, bounds, options) {
  const {
    triggerIndex = 0,
    amplitude,
    centerY,
    left,
    gridWidth,
    colors,
    verticalOffset = 0,
    xy = false,
    xSamples = null,
    ySamples = null,
    cx = 0,
    cy = 0,
    radius = 0,
    curved = false,
  } = options;

  const layers =
    colors ||
    (IS_IOS_APP
      ? [["rgba(200, 255, 214, 0.98)", 1.35, 0]]
      : [
          ["rgba(93, 255, 142, 0.18)", 9, 18],
          ["rgba(111, 255, 159, 0.54)", 4, 10],
          ["rgba(218, 255, 218, 0.95)", 1.35, 2],
        ]);

  for (const [strokeStyle, lineWidth, shadowBlur] of layers) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.shadowColor = strokeStyle;
    ctx.shadowBlur = shadowBlur;
    ctx.beginPath();

    if (xy) {
      const count = Math.min(xSamples.length, ySamples.length);
      const step = Math.max(1, Math.floor(count / 520));
      for (let i = 0; i < count; i += step) {
        const x = cx + (xSamples[i] || 0) * radius;
        const y = cy - (ySamples[i] || 0) * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    } else if (curved) {
      const count = samples.length;
      let prevX = left;
      let prevY = centerY + verticalOffset;
      for (let i = 0; i < count; i += 1) {
        const t = i / Math.max(1, count - 1);
        const sampleIndex = (triggerIndex + i) % count;
        const sample = Math.max(-1, Math.min(1, samples[sampleIndex] || 0));
        const x = left + t * gridWidth;
        const y = centerY + verticalOffset - sample * amplitude;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
        }
        prevX = x;
        prevY = y;
      }
      ctx.lineTo(prevX, prevY);
    } else {
      const count = samples.length;
      for (let i = 0; i < count; i += 1) {
        const t = i / Math.max(1, count - 1);
        const sampleIndex = (triggerIndex + i) % count;
        const sample = Math.max(-1, Math.min(1, samples[sampleIndex] || 0));
        const x = left + t * gridWidth;
        const y = centerY + verticalOffset - sample * amplitude;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }

    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

function drawSweep(bounds, level) {
  const { left, centerY, scopeHeight, gridWidth } = bounds;
  sweepOffset = (sweepOffset + 120 * (1 + level * 0.8) * (1 / 60)) % gridWidth;
  const sweep = scopeCtx.createLinearGradient(left, 0, left + gridWidth, 0);
  sweep.addColorStop(0, "rgba(98, 255, 156, 0)");
  sweep.addColorStop(Math.max(0, sweepOffset / gridWidth - 0.08), "rgba(98, 255, 156, 0)");
  sweep.addColorStop(sweepOffset / gridWidth, "rgba(98, 255, 156, 0.12)");
  sweep.addColorStop(Math.min(1, sweepOffset / gridWidth + 0.08), "rgba(98, 255, 156, 0)");
  scopeCtx.fillStyle = sweep;
  scopeCtx.fillRect(left, centerY - scopeHeight * 0.5, gridWidth, scopeHeight);
}

function drawCanvasCaptions(leftText, rightText, y = height - 28) {
  if (IS_IOS_APP) return;
  scopeCtx.fillStyle = phosphorPalette().label;
  scopeCtx.font = "600 11px Inter, ui-sans-serif, system-ui, sans-serif";
  scopeCtx.textAlign = "left";
  scopeCtx.fillText(leftText, width * 0.055, y);
  scopeCtx.textAlign = "right";
  scopeCtx.fillText(rightText, width * 0.945, y);
}

function drawFooter(bounds, audio, labelLeft, labelRight) {
  if (IS_IOS_APP) return;
  const { left, right, centerY, scopeHeight } = bounds;
  scopeCtx.fillStyle = phosphorPalette().label;
  scopeCtx.font = "600 11px Inter, ui-sans-serif, system-ui, sans-serif";
  scopeCtx.textAlign = "left";
  scopeCtx.fillText(labelLeft, left, centerY + scopeHeight * 0.5 + 24);
  scopeCtx.textAlign = "right";
  scopeCtx.fillText(labelRight, right, centerY + scopeHeight * 0.5 + 24);
}

function drawGlow(centerX, centerY, level) {
  const [r, g, b] = phosphorPalette().glow;
  const glow = scopeCtx.createRadialGradient(centerX, centerY, 0, centerX, centerY, Math.max(width, height) * 0.64);
  glow.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.06 + level * 0.05})`);
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  scopeCtx.fillStyle = glow;
  scopeCtx.fillRect(0, 0, width, height);
}

function drawScanlines(time) {
  scopeCtx.fillStyle = "rgba(0, 0, 0, 0.12)";
  for (let y = Math.floor((time * 24) % 4); y < height; y += 4) {
    scopeCtx.fillRect(0, y, width, 1);
  }
}

function averageAbs(samples, step = 8) {
  if (!samples?.length) return 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < samples.length; i += step) {
    sum += Math.abs(samples[i] || 0);
    count += 1;
  }
  return count ? sum / count : 0;
}

function spectrumBandMean(values, start, end) {
  if (!values?.length) return 0;
  const from = Math.max(0, Math.floor(start));
  const to = Math.min(values.length, Math.ceil(end));
  if (to <= from) return 0;
  let sum = 0;
  for (let i = from; i < to; i += 1) {
    sum += values[i] || 0;
  }
  return sum / (to - from);
}

function gcdInteger(a, b) {
  a = Math.abs(Math.round(a));
  b = Math.abs(Math.round(b));
  while (b) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a || 1;
}

function normalizeSpiroBpm(bpm) {
  if (!bpm || bpm < 55) return 0.08;
  return clamp((bpm - 55) / 120, 0.08, 1);
}

function approachValue(current, target, maxDelta) {
  if (target > current) return Math.min(target, current + maxDelta);
  return Math.max(target, current - maxDelta);
}

function deriveSpiroAudio(audio, dt) {
  const spectrum = audio.spectrum || [];
  const hasSpectrum = spectrum.length > 0;
  const bassTarget = hasSpectrum ? spectrumBandMean(spectrum, 0, 16) : averageAbs(audio.bass, 6);
  const midTarget = hasSpectrum ? spectrumBandMean(spectrum, 16, 58) : averageAbs(audio.samples, 5);
  const highTarget = hasSpectrum ? spectrumBandMean(spectrum, 58, spectrum.length) : averageAbs(audio.treble, 5);
  const level = audio.level || 0;
  const signalBias = clamp(0.42 + level * 0.72, 0, 1);
  const rawBass = clamp(bassTarget * 1.24 * signalBias, 0, 1);
  const rawMid = clamp(midTarget * 1.16 * signalBias, 0, 1);
  const rawHigh = clamp(highTarget * 1.45 * signalBias, 0, 1);
  const bassAttack = Math.max(0, rawBass - spiroState.previousRaw.bass);
  const midAttack = Math.max(0, rawMid - spiroState.previousRaw.mid);
  const highAttack = Math.max(0, rawHigh - spiroState.previousRaw.high);
  const tempoNorm = normalizeSpiroBpm(audio.bpm);
  const beatPulse = audio.beatPulse || 0;
  const transient = audio.transient || 0;
  const onsetRate = audio.onsetRate || 0;
  const confidence = clamp(audio.beatConfidence || 0, 0, 1);
  const beatPhase = audio.beatPhase || 0;
  let beatDelta = beatPhase - spiroState.previousBeatPhase;
  if (beatDelta < -0.5) beatDelta += 1;
  if (beatDelta > 0.5) beatDelta -= 1;
  const beatStep = clamp(beatDelta, 0, 0.035 + tempoNorm * 0.035);
  const rhythm = audio.rhythm || 0;
  const drive = spiroState.drive;
  const response = 0.76 + SPIRO_PROFILE.responsiveness * 0.7;
  const energyTarget = clamp(level * 0.64 + rawBass * 0.16 + rawMid * 0.12 + rawHigh * 0.08, 0, 1);
  const densityTarget = clamp(level * 0.36 + onsetRate * 0.28 + rhythm * 0.18 + rawBass * 0.1 + rawMid * 0.08, 0, 1);
  const kickTarget = clamp(beatPulse * 0.5 + transient * 0.28 + bassAttack * 2.0 + level * 0.04, 0, 1);
  const sparkTarget = clamp(highAttack * 1.35 + rawHigh * 0.16 + onsetRate * 0.04, 0, 1);

  spiroState.previousRaw.bass = rawBass;
  spiroState.previousRaw.mid = rawMid;
  spiroState.previousRaw.high = rawHigh;
  spiroState.previousBeatPhase = beatPhase;
  drive.energy = smoothValue(drive.energy, energyTarget, 4.2 * response, 1.7 * response, dt);
  drive.bass = smoothValue(drive.bass, rawBass, 5.6 * response, 2.2 * response, dt);
  drive.mid = smoothValue(drive.mid, rawMid, 4.8 * response, 2.0 * response, dt);
  drive.high = smoothValue(drive.high, rawHigh, 6.4 * response, 2.8 * response, dt);
  drive.density = smoothValue(drive.density, densityTarget, 4.6 * response, 1.9 * response, dt);
  drive.kick = impulseEnvelope(drive.kick, kickTarget, 4.8 + tempoNorm * 2.2, dt);
  drive.spark = impulseEnvelope(drive.spark, sparkTarget, 7.8, dt);
  drive.tempoConfidence = smoothValue(drive.tempoConfidence, confidence, 2.4, 1.2, dt);
  drive.tempoNorm = smoothValue(drive.tempoNorm, tempoNorm, 1.8, 0.8, dt);
  drive.beatStep = beatStep;
  return drive;
}

function updateSpiroMotion(drive, dt) {
  const confidenceMix = 0.45 + drive.tempoConfidence * 0.55;
  const phaseTarget =
    TAU *
    (0.022 + drive.tempoNorm * 0.042 + drive.energy * 0.038 + drive.density * 0.03) *
    confidenceMix;
  const rotationTarget =
    (0.018 + drive.tempoNorm * 0.052) * (0.55 + drive.tempoConfidence * 0.45) +
    drive.density * (0.13 + drive.tempoNorm * 0.09) * SPIRO_PROFILE.densityRotation +
    drive.kick * 0.025 +
    drive.spark * 0.012;
  const phaseAccel = TAU * (0.28 + drive.density * 0.28 + SPIRO_PROFILE.responsiveness * 0.18);
  const rotationAccel = 0.24 + drive.density * 0.32 + SPIRO_PROFILE.responsiveness * 0.16;

  spiroState.phaseVelocity = approachValue(spiroState.phaseVelocity, phaseTarget, phaseAccel * dt);
  spiroState.rotationVelocity = approachValue(spiroState.rotationVelocity, rotationTarget, rotationAccel * dt);

  const beatNudge =
    drive.beatStep *
    TAU *
    (0.18 + drive.tempoConfidence * 0.34) *
    (0.6 + drive.density * 0.4);
  spiroState.phase = (spiroState.phase + spiroState.phaseVelocity * dt + beatNudge) % (TAU * 64);
  spiroState.rotation = (spiroState.rotation + spiroState.rotationVelocity * dt) % TAU;
}

function deriveSpiroGeometry(drive, dt) {
  const intensityBias = clamp((analogIntensity - 0.2) / 1.2, 0, 1);
  const focusBias = clamp(analogFocus, 0, 1);
  const eleganceGuard = 1 - SPIRO_PROFILE.elegance;
  const targetOuter = 40 + intensityBias * 10 + drive.bass * 12 + drive.density * 3;
  const targetInner = clamp(11 + drive.mid * 8 + (1 - focusBias) * 1.6, 7, targetOuter - 7);
  const targetPen =
    targetInner *
    (0.56 + drive.high * 0.18 + intensityBias * 0.08 + drive.kick * 0.045 * (1 - eleganceGuard));

  spiroState.outerRadius = smoothValue(spiroState.outerRadius, targetOuter, 1.15, 0.52, dt);
  spiroState.innerRadius = smoothValue(spiroState.innerRadius, targetInner, 1.25, 0.58, dt);
  spiroState.innerRadius = clamp(spiroState.innerRadius, 7, spiroState.outerRadius - 6);
  spiroState.penOffset = smoothValue(spiroState.penOffset, targetPen, 2.0, 0.9, dt);

  const roundedOuter = Math.max(8, Math.round(spiroState.outerRadius));
  const roundedInner = clamp(Math.round(spiroState.innerRadius), 7, roundedOuter - 5);
  const targetClosure = plotClamp(
    roundedInner / gcdInteger(roundedOuter - roundedInner, roundedInner),
    3,
    16,
  );
  spiroState.closureTurns = smoothValue(spiroState.closureTurns, targetClosure, 0.38, 0.26, dt);
  spiroState.scaleBloom = smoothValue(spiroState.scaleBloom, drive.kick * 0.025 + drive.bass * 0.018, 3.0, 1.4, dt);
  spiroState.glowLift = smoothValue(spiroState.glowLift, drive.kick * 0.08 + drive.spark * 0.04, 5.2, 2.0, dt);

  return {
    outerRadius: spiroState.outerRadius,
    innerRadius: spiroState.innerRadius,
    penOffset: spiroState.penOffset,
    closureTurns: spiroState.closureTurns,
    phase: spiroState.phase,
    rotation: spiroState.rotation,
    scaleBloom: spiroState.scaleBloom,
    glowLift: spiroState.glowLift,
    pointCount: SPIRO_PROFILE.pointCount + Math.round(focusBias * 80),
  };
}

function buildSpiroPoints(model, viewportWidth, viewportHeight, time) {
  const frame = viewFrame();
  const cx = viewportWidth * 0.5;
  const cy = frame.centerY;
  const plotRadius = frame.spiroRadius;
  const radiusSpan = Math.max(1, model.outerRadius - model.innerRadius + model.penOffset);
  const scale = (plotRadius * (0.86 + model.scaleBloom)) / radiusSpan;
  const ratio = (model.outerRadius - model.innerRadius) / model.innerRadius;
  const tMax = TAU * model.closureTurns;
  const rotationCos = Math.cos(model.rotation);
  const rotationSin = Math.sin(model.rotation);
  const points = [];
  const harmonicAmp = (1 - SPIRO_PROFILE.elegance) * 0.055;

  for (let i = 0; i < model.pointCount; i += 1) {
    const t = (i / model.pointCount) * tMax + model.phase;
    const shimmer = 1 + Math.sin(t * 5 + time * 2.2) * harmonicAmp * spiroState.drive.spark;
    const x =
      ((model.outerRadius - model.innerRadius) * Math.cos(t) +
        model.penOffset * Math.cos(ratio * t)) *
      shimmer;
    const y =
      (model.outerRadius - model.innerRadius) * Math.sin(t) -
      model.penOffset * Math.sin(ratio * t) * shimmer;
    const rx = x * rotationCos - y * rotationSin;
    const ry = x * rotationSin + y * rotationCos;
    points.push({
      x: cx + rx * scale,
      y: cy + ry * scale,
    });
  }

  return points;
}

function lorenzStereoWidth(audio) {
  const count = Math.min(audio.left?.length || 0, audio.right?.length || 0);
  if (!count) return 0;

  let midEnergy = 0.001;
  let sideEnergy = 0;
  for (let i = 0; i < count; i += 8) {
    const left = audio.left[i] || 0;
    const right = audio.right[i] || 0;
    midEnergy += Math.abs(left + right);
    sideEnergy += Math.abs(left - right);
  }
  return clamp(sideEnergy / midEnergy, 0, 1);
}

function deriveLorenzAudio(audio, dt) {
  const spectrum = audio.spectrum || [];
  const hasSpectrum = spectrum.length > 0;
  const spectrumBass = hasSpectrum ? spectrumBandMean(spectrum, 0, 16) : 0;
  const spectrumMid = hasSpectrum ? spectrumBandMean(spectrum, 16, 58) : 0;
  const spectrumHigh = hasSpectrum ? spectrumBandMean(spectrum, 58, spectrum.length) : 0;
  const signalScale = Math.max(0.025, autoScale);
  const waveformBass = clamp((averageAbs(audio.bass, 4) / signalScale) * 3.4, 0, 1);
  const waveformMid = clamp((averageAbs(audio.samples, 4) / signalScale) * 1.85, 0, 1);
  const waveformHigh = clamp((averageAbs(audio.treble, 4) / signalScale) * 2.15, 0, 1);
  const level = audio.level || 0;
  const signalBias = clamp(0.22 + level * 1.08, 0, 1);
  const bass = clamp((waveformBass * 0.72 + spectrumBass * 0.52) * signalBias, 0, 1);
  const mid = clamp((waveformMid * 0.66 + spectrumMid * 0.56) * signalBias, 0, 1);
  const high = clamp((waveformHigh * 0.72 + spectrumHigh * 0.68) * signalBias, 0, 1);
  const bassAttack = Math.max(0, bass - lorenzState.previousBass);
  const beatSignal = clamp(
    Math.max(audio.beatPulse || 0, (audio.transient || 0) * 0.95, bassAttack * 4.8),
    0,
    1,
  );
  const drive = lorenzState.drive;

  lorenzState.previousBass = bass;

  drive.energy = smoothValue(drive.energy, level, 9.5, 2.8, dt);
  drive.bass = smoothValue(drive.bass, bass, 12, 3.2, dt);
  drive.mid = smoothValue(drive.mid, mid, 9.5, 2.8, dt);
  drive.high = smoothValue(drive.high, high, 14, 4.8, dt);
  drive.kick = impulseEnvelope(drive.kick, beatSignal, 4.4, dt);
  drive.stereo = smoothValue(drive.stereo, lorenzStereoWidth(audio), 4.2, 1.5, dt);
  drive.tempo = smoothValue(drive.tempo, normalizeSpiroBpm(audio.bpm), 1.8, 0.8, dt);

  if (beatSignal > 0.58 && !lorenzState.beatLatched) {
    lorenzState.beatLatched = true;
    const impulse = lorenzState.beatDirection * (0.7 + drive.bass * 1.8 + drive.high * 0.8);
    lorenzState.x += impulse;
    lorenzState.y -= impulse * (0.45 + drive.mid * 0.35);
    lorenzState.z += drive.mid * 0.7;
    lorenzState.beatDirection *= -1;
  } else if (beatSignal < 0.22) {
    lorenzState.beatLatched = false;
  }

  return drive;
}

function updateLorenzDynamics(drive, audio, dt) {
  const activeScale = audio.active ? 1 : 0.28;
  const rotationSpeed = (0.02 + drive.stereo * 0.4 + drive.tempo * 0.08) * activeScale;
  lorenzState.rotation = (lorenzState.rotation + rotationSpeed * dt) % TAU;
  lorenzState.pitch = smoothValue(
    lorenzState.pitch,
    0.16 + drive.mid * 0.28 + drive.kick * 0.06,
    3.6,
    1.8,
    dt,
  );
  lorenzState.roll = smoothValue(
    lorenzState.roll,
    Math.sin(lorenzState.rotation * 0.63) * (0.025 + drive.stereo * 0.085) +
      drive.kick * lorenzState.beatDirection * 0.035,
    3.8,
    1.7,
    dt,
  );
  lorenzState.sigma = smoothValue(lorenzState.sigma, 8.5 + drive.mid * 5.5, 3.2, 1.8, dt);
  lorenzState.rho = smoothValue(
    lorenzState.rho,
    24.5 + drive.energy * 3 + drive.bass * 8.5 + drive.kick * 3.2,
    4.6,
    2.1,
    dt,
  );
  lorenzState.beta = smoothValue(lorenzState.beta, 2.15 + drive.high * 1.2, 4.8, 2.4, dt);
}

function pushLorenzPoint() {
  const index = lorenzState.trailIndex;
  lorenzState.trailX[index] = lorenzState.x;
  lorenzState.trailY[index] = lorenzState.y;
  lorenzState.trailZ[index] = lorenzState.z;
  lorenzState.trailIndex = (index + 1) % LORENZ_TRAIL_CAPACITY;
  lorenzState.trailCount = Math.min(LORENZ_TRAIL_CAPACITY, lorenzState.trailCount + 1);
}

function stepLorenzSystem(stepSize = LORENZ_STEP_SIZE) {
  const { sigma, rho, beta } = lorenzState;
  const x = lorenzState.x;
  const y = lorenzState.y;
  const z = lorenzState.z;

  const k1x = sigma * (y - x);
  const k1y = x * (rho - z) - y;
  const k1z = x * y - beta * z;

  const x2 = x + k1x * stepSize * 0.5;
  const y2 = y + k1y * stepSize * 0.5;
  const z2 = z + k1z * stepSize * 0.5;
  const k2x = sigma * (y2 - x2);
  const k2y = x2 * (rho - z2) - y2;
  const k2z = x2 * y2 - beta * z2;

  const x3 = x + k2x * stepSize * 0.5;
  const y3 = y + k2y * stepSize * 0.5;
  const z3 = z + k2z * stepSize * 0.5;
  const k3x = sigma * (y3 - x3);
  const k3y = x3 * (rho - z3) - y3;
  const k3z = x3 * y3 - beta * z3;

  const x4 = x + k3x * stepSize;
  const y4 = y + k3y * stepSize;
  const z4 = z + k3z * stepSize;
  const k4x = sigma * (y4 - x4);
  const k4y = x4 * (rho - z4) - y4;
  const k4z = x4 * y4 - beta * z4;

  lorenzState.x = x + (stepSize / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
  lorenzState.y = y + (stepSize / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
  lorenzState.z = z + (stepSize / 6) * (k1z + 2 * k2z + 2 * k3z + k4z);

  if (
    !Number.isFinite(lorenzState.x) ||
    !Number.isFinite(lorenzState.y) ||
    !Number.isFinite(lorenzState.z) ||
    Math.max(Math.abs(lorenzState.x), Math.abs(lorenzState.y), Math.abs(lorenzState.z)) > 120
  ) {
    lorenzState.x = 0.1;
    lorenzState.y = 0;
    lorenzState.z = 0;
  }

  pushLorenzPoint();
}

function warmLorenzTrail() {
  if (lorenzState.trailCount) return;
  for (let i = 0; i < LORENZ_TRAIL_CAPACITY + 1400; i += 1) {
    stepLorenzSystem();
  }
}

function advanceLorenzSimulation(drive, audio, dt) {
  warmLorenzTrail();
  const activeScale = audio.active ? 1 : 0.32;
  const stepsPerSecond = (430 + drive.energy * 260 + drive.high * 180) * activeScale;
  lorenzState.stepAccumulator += dt * stepsPerSecond;
  const stepCount = Math.min(48, Math.floor(lorenzState.stepAccumulator));
  lorenzState.stepAccumulator -= stepCount;
  for (let i = 0; i < stepCount; i += 1) {
    stepLorenzSystem();
  }
}

function projectLorenzTrail(cx, cy, scale) {
  const drawCount = Math.min(lorenzState.trailCount, LORENZ_TRAIL_CAPACITY);
  const start =
    (lorenzState.trailIndex - drawCount + LORENZ_TRAIL_CAPACITY) % LORENZ_TRAIL_CAPACITY;
  const yawCos = Math.cos(lorenzState.rotation);
  const yawSin = Math.sin(lorenzState.rotation);
  const pitchCos = Math.cos(lorenzState.pitch);
  const pitchSin = Math.sin(lorenzState.pitch);
  const rollCos = Math.cos(lorenzState.roll);
  const rollSin = Math.sin(lorenzState.roll);

  for (let i = 0; i < drawCount; i += 1) {
    const index = (start + i) % LORENZ_TRAIL_CAPACITY;
    const x = lorenzState.trailX[index];
    const y = lorenzState.trailY[index];
    const z = lorenzState.trailZ[index] - 25;
    lorenzState.orderedX[i] = x;
    lorenzState.orderedY[i] = y;
    lorenzState.orderedZ[i] = z;
    const yawX = x * yawCos + z * yawSin;
    const yawZ = -x * yawSin + z * yawCos;
    const pitchY = y * pitchCos - yawZ * pitchSin;
    const rolledX = yawX * rollCos - pitchY * rollSin;
    const rolledY = yawX * rollSin + pitchY * rollCos;
    const perspective = 1 + clamp(yawZ / 95, -0.18, 0.2);
    lorenzState.projectedX[i] = cx + rolledX * scale * perspective;
    lorenzState.projectedY[i] = cy - rolledY * scale * perspective;
    lorenzState.projectedDepth[i] = clamp((yawZ + 34) / 68, 0, 1);
  }

  return drawCount;
}

function drawLorenzChamberGuides(ctx, cx, cy, radius, drive) {
  const [glassR, glassG, glassB] = phosphorPalette().glass;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineWidth = 0.65;
  ctx.strokeStyle = `rgba(${glassR}, ${glassG}, ${glassB}, ${0.082 + drive.energy * 0.035})`;
  ctx.fillStyle = `rgba(${glassR}, ${glassG}, ${glassB}, 0.24)`;
  ctx.setLineDash([2, 7]);

  ctx.beginPath();
  ctx.ellipse(cx, cy, radius, radius * 0.34, lorenzState.roll, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, radius * 0.34, radius, lorenzState.rotation * 0.22, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, radius * 0.48, radius * 0.92, -0.82 + lorenzState.pitch * 0.4, 0, TAU);
  ctx.stroke();

  ctx.setLineDash([1, 9]);
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.font = "500 9px Inter, ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("XY", cx + radius * 0.86, cy - 5);
  ctx.fillText("XZ", cx - radius * 0.34, cy - radius * 0.83);
  ctx.fillText("YZ", cx + radius * 0.34, cy + radius * 0.85);
  ctx.restore();
}

function drawLorenzGhostProjections(ctx, pointCount, cx, cy, scale, drive) {
  if (pointCount < 3) return;
  const [glowR, glowG, glowB] = phosphorPalette().glow;
  const ghostScale = scale * 0.72;
  const projectionAlpha = 0.052 + drive.energy * 0.034 + analogPersistence * 0.02;
  const drawProjection = (plane) => {
    ctx.beginPath();
    for (let i = 0; i < pointCount; i += 2) {
      const x = lorenzState.orderedX[i];
      const y = lorenzState.orderedY[i];
      const z = lorenzState.orderedZ[i];
      let projectedX = 0;
      let projectedY = 0;
      if (plane === "xy") {
        projectedX = x;
        projectedY = y * 0.72;
      } else if (plane === "xz") {
        projectedX = x * 0.76 + z * 0.18;
        projectedY = z * 0.42 - y * 0.07;
      } else {
        projectedX = y * 0.62 - z * 0.2;
        projectedY = z * 0.42 + x * 0.06;
      }
      const screenX = cx + projectedX * ghostScale;
      const screenY = cy - projectedY * ghostScale;
      if (i === 0) ctx.moveTo(screenX, screenY);
      else ctx.lineTo(screenX, screenY);
    }
    ctx.stroke();
  };

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = `rgba(${glowR}, ${glowG}, ${glowB}, ${projectionAlpha})`;
  ctx.lineWidth = 0.5 + (1 - analogFocus) * 0.4;
  ctx.shadowBlur = 0;
  ctx.setLineDash([1, 5]);
  drawProjection("xy");
  ctx.setLineDash([2, 7]);
  drawProjection("xz");
  ctx.setLineDash([1, 8]);
  drawProjection("yz");
  ctx.restore();
}

function drawLorenzTrace(ctx, pointCount, drive) {
  if (pointCount < 3) return;
  const palette = phosphorPalette();
  const [beamR, beamG, beamB] = palette.beam;
  const [glowR, glowG, glowB] = palette.glow;
  const intensityNorm = clamp((analogIntensity - 0.2) / 1.2, 0, 1);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = `rgba(${glowR}, ${glowG}, ${glowB}, ${0.055 + drive.energy * 0.055})`;
  ctx.lineWidth = 8 + (1 - analogFocus) * 5 + drive.kick * 4;
  ctx.shadowColor = `rgba(${glowR}, ${glowG}, ${glowB}, 0.9)`;
  ctx.shadowBlur = 10 + drive.kick * 10;
  ctx.beginPath();
  ctx.moveTo(lorenzState.projectedX[0], lorenzState.projectedY[0]);
  for (let i = 1; i < pointCount; i += 1) {
    ctx.lineTo(lorenzState.projectedX[i], lorenzState.projectedY[i]);
  }
  ctx.stroke();

  const depthBands = 6;
  for (let band = 0; band < depthBands; band += 1) {
    const depth = (band + 0.5) / depthBands;
    const colorMix = 0.16 + depth * 0.84;
    const r = Math.round(glowR + (beamR - glowR) * colorMix);
    const g = Math.round(glowG + (beamG - glowG) * colorMix);
    const b = Math.round(glowB + (beamB - glowB) * colorMix);
    const alpha = (0.07 + depth * 0.68) * (0.58 + intensityNorm * 0.42) + drive.energy * 0.035;
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0.06, 0.92)})`;
    ctx.lineWidth = 0.45 + depth * 1.18 + (1 - analogFocus) * 1.35;
    ctx.shadowBlur = 0.5 + depth * 4 + drive.high * 2 + drive.kick * 3;
    ctx.beginPath();
    let drawing = false;
    for (let i = 1; i < pointCount; i += 1) {
      const segmentDepth = (lorenzState.projectedDepth[i - 1] + lorenzState.projectedDepth[i]) * 0.5;
      const segmentBand = Math.min(depthBands - 1, Math.floor(segmentDepth * depthBands));
      if (segmentBand === band) {
        if (!drawing) {
          ctx.moveTo(lorenzState.projectedX[i - 1], lorenzState.projectedY[i - 1]);
        }
        ctx.lineTo(lorenzState.projectedX[i], lorenzState.projectedY[i]);
        drawing = true;
      } else {
        drawing = false;
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawLorenzHeadAndSparks(ctx, pointCount, drive, time) {
  if (!pointCount) return;
  const palette = phosphorPalette();
  const [beamR, beamG, beamB] = palette.beam;
  const [glowR, glowG, glowB] = palette.glow;
  const headX = lorenzState.projectedX[pointCount - 1];
  const headY = lorenzState.projectedY[pointCount - 1];
  const recentCount = Math.min(pointCount, 360);
  const sparkCount = Math.round(4 + drive.high * 34 + drive.kick * 16);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const cometCount = Math.min(pointCount - 1, 260);
  const cometStart = pointCount - cometCount;
  const cometBands = 4;
  for (let band = 0; band < cometBands; band += 1) {
    const bandStart = cometStart + Math.floor((cometCount * band) / cometBands);
    const bandEnd = cometStart + Math.floor((cometCount * (band + 1)) / cometBands);
    const heat = (band + 1) / cometBands;
    const r = Math.round(beamR + (255 - beamR) * heat * 0.75);
    const g = Math.round(beamG + (255 - beamG) * heat * 0.75);
    const b = Math.round(beamB + (255 - beamB) * heat * 0.75);
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.08 + heat * 0.42})`;
    ctx.lineWidth = 0.7 + heat * 1.15 + drive.kick * 0.5;
    ctx.shadowColor = `rgba(${glowR}, ${glowG}, ${glowB}, 0.95)`;
    ctx.shadowBlur = 2 + heat * 5 + drive.kick * 6;
    ctx.beginPath();
    ctx.moveTo(lorenzState.projectedX[bandStart], lorenzState.projectedY[bandStart]);
    for (let i = bandStart + 1; i < bandEnd; i += 1) {
      ctx.lineTo(lorenzState.projectedX[i], lorenzState.projectedY[i]);
    }
    ctx.stroke();
  }

  ctx.fillStyle = `rgba(${beamR}, ${beamG}, ${beamB}, 0.88)`;
  ctx.shadowColor = `rgba(${glowR}, ${glowG}, ${glowB}, 0.95)`;
  ctx.shadowBlur = 4 + drive.high * 7 + drive.kick * 8;
  ctx.globalAlpha = 0.28 + drive.high * 0.54 + drive.kick * 0.16;
  ctx.beginPath();
  for (let i = 0; i < sparkCount; i += 1) {
    const offset = (i * 17) % recentCount;
    const pointIndex = pointCount - 1 - offset;
    const jitter = drive.high * (1.2 + (i % 5) * 0.45);
    const x = lorenzState.projectedX[pointIndex] + Math.sin(time * 13 + i * 2.17) * jitter;
    const y = lorenzState.projectedY[pointIndex] + Math.cos(time * 11 + i * 1.73) * jitter;
    const size = 0.55 + ((i * 7) % 4) * 0.22 + drive.kick * 0.45;
    ctx.rect(x - size * 0.5, y - size * 0.5, size, size);
  }
  ctx.fill();

  ctx.globalAlpha = 0.16 + drive.high * 0.12 + drive.kick * 0.18;
  ctx.fillStyle = `rgba(${glowR}, ${glowG}, ${glowB}, 0.9)`;
  ctx.beginPath();
  ctx.arc(headX, headY, 6 + drive.high * 2.5 + drive.kick * 4, 0, TAU);
  ctx.fill();

  ctx.globalAlpha = 0.82 + drive.kick * 0.16;
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.beginPath();
  ctx.arc(headX, headY, 1.5 + drive.kick * 2.8, 0, TAU);
  ctx.fill();
  if (drive.kick > 0.04) {
    ctx.globalAlpha = drive.kick * 0.5;
    ctx.strokeStyle = `rgba(${beamR}, ${beamG}, ${beamB}, 0.9)`;
    ctx.lineWidth = 1.1 + drive.kick * 2.2;
    ctx.beginPath();
    ctx.arc(headX, headY, 8 + (1 - drive.kick) * 58, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

function renderLorenzChamber(audio, time, dt) {
  const drive = deriveLorenzAudio(audio, dt);
  updateLorenzDynamics(drive, audio, dt);
  advanceLorenzSimulation(drive, audio, dt);

  const frame = viewFrame();
  const cx = width * 0.5;
  const cy = frame.centerY;
  const scale =
    (frame.lorenzScale * (1 + drive.bass * 0.12 + drive.kick * 0.07)) / 29;
  const pointCount = projectLorenzTrail(cx, cy, scale);
  const glowLevel = clamp(drive.energy + drive.kick * 0.16, 0, 1);
  const palette = phosphorPalette();
  const chamberRadius = frame.lorenzChamber;
  const regime = lorenzState.rho >= 24.74 ? "CHAOTIC" : "TRANSITION";

  beginBaseModePhosphor(glowLevel);
  drawLorenzChamberGuides(phosphorCtx, cx, cy, chamberRadius, drive);
  drawLorenzGhostProjections(phosphorCtx, pointCount, cx, cy, scale, drive);
  drawLorenzTrace(phosphorCtx, pointCount, drive);
  drawLorenzHeadAndSparks(phosphorCtx, pointCount, drive, time);
  compositeBaseMode();

  drawCanvasCaptions(
    `LORENZ CHAMBER · σ ${lorenzState.sigma.toFixed(2)} · ρ ${lorenzState.rho.toFixed(2)} · β ${lorenzState.beta.toFixed(2)}`,
    `STATE · X ${lorenzState.x.toFixed(1)} · Y ${lorenzState.y.toFixed(1)} · Z ${lorenzState.z.toFixed(1)} · ${regime}`,
  );
  finishBaseMode(time, glowLevel);

  lorenzState.debug = {
    sigma: Number(lorenzState.sigma.toFixed(3)),
    rho: Number(lorenzState.rho.toFixed(3)),
    beta: Number(lorenzState.beta.toFixed(3)),
    bass: Number(drive.bass.toFixed(3)),
    mid: Number(drive.mid.toFixed(3)),
    high: Number(drive.high.toFixed(3)),
    stereo: Number(drive.stereo.toFixed(3)),
    depth: Number(lorenzState.projectedDepth[pointCount - 1]?.toFixed(3) || 0),
    trailCount: lorenzState.trailCount,
  };
}

function plotClamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function drawAnalogPointTrace(ctx, rawPoints, options = {}) {
  const {
    closed = false,
    alphaScale = 1,
    lineWidthScale = 1,
    colorShift = 0,
    colorT: fixedColorT = null,
    immersive = false,
    saturatePulse = false,
  } = options;
  const vividTrace = IS_IOS_APP || immersive;
  if (rawPoints.length < 3) return;

  const points = [];
  let speedPeak = 0.001;
  let centerX = 0;
  let centerY = 0;
  let ampPeak = 0.001;
  let minX = Infinity;
  let maxX = -Infinity;
  const palette = phosphorPalette();
  const useSpectrum = Boolean(palette.spectrum);
  const colorMode = activeColorBy();
  const colorByAmplitude = colorMode === "amplitude";
  const colorByStereo = colorMode === "stereo";
  const colorByLayer = colorMode === "layer";
  const layerColorT =
    fixedColorT != null ? clamp(fixedColorT, 0, 1) : clamp(colorShift, 0, 1);

  for (let i = 0; i < rawPoints.length; i += 1) {
    const { x, y } = rawPoints[i];
    const prevIdx = closed ? (i - 1 + rawPoints.length) % rawPoints.length : i - 1;
    const prev = prevIdx >= 0 ? rawPoints[prevIdx] : null;
    const speed = prev ? Math.hypot(x - prev.x, y - prev.y) : 0;
    speedPeak = Math.max(speedPeak, speed);
    centerX += x;
    centerY += y;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    points.push({ x, y, speed, amp: 0 });
  }

  centerX /= points.length;
  centerY /= points.length;
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i];
    const radial = Math.hypot(point.x - centerX, point.y - centerY);
    const vertical = Math.abs(point.y - centerY);
    point.amp = radial * 0.55 + vertical * 0.45;
    ampPeak = Math.max(ampPeak, point.amp);
  }

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.globalCompositeOperation = vividTrace ? "source-over" : "lighter";
  ctx.lineWidth =
    (vividTrace
      ? 0.85 + (1 - analogFocus) * 1.6
      : 1.05 + (1 - analogFocus) * 2.1) * lineWidthScale;
  ctx.shadowBlur = 0;

  const solidBeam = palette.beam;
  const spanX = Math.max(0.001, maxX - minX);
  const drawSegment = (prev, point, next, index) => {
    const fromX = (prev.x + point.x) * 0.5;
    const fromY = (prev.y + point.y) * 0.5;
    const toX = (point.x + next.x) * 0.5;
    const toY = (point.y + next.y) * 0.5;
    const speedNorm = Math.min(1, point.speed / speedPeak);
    const slowBeam = 1 - Math.pow(speedNorm, 0.55);
    const baseAlpha = vividTrace
      ? clamp(analogIntensity * (0.72 + slowBeam * 0.28), 0.2, 1)
      : analogIntensity * (0.08 + slowBeam * (0.38 + (1 - analogFocus) * 0.18));
    const alpha = baseAlpha * alphaScale * (1 + spectrumPulse * 0.18);
    const progress = points.length > 1 ? index / (points.length - 1) : 0;
    const ampNorm = Math.pow(clamp(point.amp / ampPeak, 0, 1), 0.72);
    const stereoNorm = clamp((point.x - minX) / spanX, 0, 1);
    let colorT = progress;
    if (colorByAmplitude) {
      colorT = clamp(ampNorm * 0.85 + speedNorm * 0.15 + colorShift * 0.2, 0, 1);
    } else if (colorByStereo) {
      colorT = clamp(stereoNorm * 0.82 + ampNorm * 0.18, 0, 1);
    } else if (colorByLayer) {
      // One palette stop per line; tiny along-path shimmer keeps phosphor alive.
      colorT = clamp(layerColorT * 0.94 + progress * 0.06, 0, 1);
    }
    const shift = colorByLayer
      ? spectrumPulse * 0.05
      : colorByAmplitude
        ? spectrumPulse * 0.08
        : colorShift + speedNorm * 0.08 + spectrumPulse * 0.12;
    const spectrumColor = useSpectrum ? spectrumBeamColor(colorT, shift) : solidBeam;
    const lineColor = useSpectrum
      ? saturatePulse
        ? pulseSaturateColor(spectrumColor)
        : pulseTintColor(spectrumColor)
      : solidBeam;
    const [r, g, b] = boostLineSaturation(lineColor);

    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${Math.min(0.9, alpha)})`;
    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    ctx.quadraticCurveTo(point.x, point.y, toX, toY);
    ctx.stroke();
  };

  if (closed) {
    for (let i = 0; i < points.length; i += 1) {
      const prev = points[(i - 1 + points.length) % points.length];
      const point = points[i];
      const next = points[(i + 1) % points.length];
      drawSegment(prev, point, next, i);
    }
  } else {
    for (let i = 1; i < points.length - 1; i += 1) {
      drawSegment(points[i - 1], points[i], points[i + 1], i);
    }
  }

  ctx.globalCompositeOperation = "source-over";
  ctx.shadowBlur = 0;
}

function drawAnalogXYTrace(ctx, xSamples, ySamples, cx, cy, radius) {
  const count = Math.min(xSamples.length, ySamples.length);
  const step = Math.max(1, Math.floor(count / 520));
  const rawPoints = [];

  for (let i = 0; i < count; i += step) {
    rawPoints.push({
      x: cx + (xSamples[i] || 0) * radius,
      y: cy - (ySamples[i] || 0) * radius,
    });
  }

  drawAnalogPointTrace(ctx, rawPoints, { closed: false });
}

function drawCurvedPhosphor(sourceCanvas, options = {}) {
  const { tintedBackground = false, skipBlur = false, immersive = false } = options;
  if (IS_IOS_APP || immersive) {
    scopeCtx.fillStyle = "#020403";
    scopeCtx.fillRect(0, 0, width, height);
    scopeCtx.globalAlpha = 1;
    scopeCtx.filter = "none";
    const slices = 26;
    const bulge = 0.016;
    for (let i = 0; i < slices; i += 1) {
      const y0 = (i / slices) * height;
      const y1 = ((i + 1) / slices) * height;
      const mid = (i + 0.5) / slices;
      const expand = Math.sin(mid * Math.PI) * bulge;
      const dw = width * (1 + expand);
      const dx = (width - dw) * 0.5;
      const srcY = y0 * dpr;
      const srcH = Math.max(1, (y1 - y0) * dpr);
      scopeCtx.drawImage(
        sourceCanvas,
        0,
        srcY,
        sourceCanvas.width,
        srcH,
        dx,
        y0,
        dw,
        y1 - y0 + 0.75,
      );
    }
    return;
  }
  if (tintedBackground) {
    phosphorCrtFill(scopeCtx);
  } else {
    scopeCtx.fillStyle = "#020403";
    scopeCtx.fillRect(0, 0, width, height);
  }
  const blur = (1 - analogFocus) * 1.25;
  if (!skipBlur && blur > 0.05) {
    scopeCtx.save();
    scopeCtx.globalAlpha = 0.55 + (1 - analogFocus) * 0.25;
    scopeCtx.filter = `blur(${blur.toFixed(2)}px)`;
    scopeCtx.drawImage(sourceCanvas, 0, 0, width, height);
    scopeCtx.restore();
  }
  scopeCtx.globalAlpha = 0.74 + analogFocus * 0.26;
  scopeCtx.drawImage(sourceCanvas, 0, 0, width, height);
  scopeCtx.globalAlpha = 1;
}

function baseModeFadeAlpha(level) {
  if (IS_IOS_APP) return clamp(1 - analogPersistence * 0.92, 0.08, 1);
  return Math.max(0.08, Math.min(0.72, 0.62 - analogPersistence * 0.5 + level * 0.04));
}

function beginBaseModePhosphor(level) {
  phosphorCtx.fillStyle = `rgba(2, 4, 3, ${baseModeFadeAlpha(level)})`;
  phosphorCtx.fillRect(0, 0, width, height);
}

function compositeBaseMode(options = {}) {
  drawCurvedPhosphor(phosphorCanvas, options);
}

function finishBaseMode(time, level, options = {}) {
  const softFinish = IS_IOS_APP || options.immersive;
  if (softFinish) {
    if (!options.minimal) {
      drawCrtGlass(level * 0.72, { soft: true });
    }
    return;
  }
  if (!options.minimal) {
    drawCrtGlass(level);
  }
  if (!options.minimal) {
    drawScanlines(time);
  }
}

function drawCrtGlass(level, options = {}) {
  const soft = options.soft || IS_IOS_APP;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const palette = phosphorPalette();
  const [r, g, b] = palette.glass;
  const edgeFade = soft ? 0.28 : 0.58;
  const vignette = scopeCtx.createRadialGradient(
    cx,
    cy,
    Math.min(width, height) * (soft ? 0.28 : 0.18),
    cx,
    cy,
    Math.max(width, height) * (soft ? 0.9 : 0.72),
  );
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(0.68, "rgba(0, 0, 0, 0.05)");
  vignette.addColorStop(1, `rgba(0, 0, 0, ${edgeFade})`);
  scopeCtx.fillStyle = vignette;
  scopeCtx.fillRect(0, 0, width, height);

  const glass = scopeCtx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.62);
  glass.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.035 + level * 0.025})`);
  glass.addColorStop(0.55, `rgba(${Math.round(r * 0.35)}, ${Math.round(g * 0.35)}, ${Math.round(b * 0.35)}, 0.025)`);
  glass.addColorStop(1, "rgba(0, 0, 0, 0)");
  scopeCtx.fillStyle = glass;
  scopeCtx.fillRect(0, 0, width, height);
}

function shapeLissajousChannels(audio) {
  let sidePeak = 0;
  let midPeak = 0.001;

  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const left = audio.left[i] || 0;
    const right = audio.right[i] || 0;
    midPeak = Math.max(midPeak, Math.abs((left + right) * 0.5));
    sidePeak = Math.max(sidePeak, Math.abs((left - right) * 0.5));
  }

  const width = Math.min(1, sidePeak / midPeak);

  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const prev = (i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT;
    const next = (i + 1) % SAMPLE_COUNT;
    const left = ((audio.left[prev] || 0) + (audio.left[i] || 0) * 2 + (audio.left[next] || 0)) * 0.25;
    const right = ((audio.right[prev] || 0) + (audio.right[i] || 0) * 2 + (audio.right[next] || 0)) * 0.25;
    lissajousX[i] = left;
    lissajousY[i] = right;
  }

  return {
    x: lissajousX,
    y: lissajousY,
    width,
  };
}

function renderScope(audio, time) {
  const frame = viewFrame();
  const left = width * frame.edge;
  const right = width * (1 - frame.edge);
  const centerY = frame.centerY;
  const gridWidth = right - left;
  const amplitude = frame.scopeAmplitude;
  const scopeSamples = audio.scopeSamples || audio.samples;
  const triggerIndex = findTriggerIndex(scopeSamples);
  const count = scopeSamples.length;
  const step = Math.max(1, Math.floor(count / 520));
  const points = [];

  beginBaseModePhosphor(audio.level);

  for (let i = 0; i < count; i += step) {
    const t = i / Math.max(1, count - 1);
    const sampleIndex = (triggerIndex + i) % count;
    const sample = Math.max(-1, Math.min(1, scopeSamples[sampleIndex] || 0));
    points.push({
      x: left + t * gridWidth,
      y: centerY - sample * amplitude,
    });
  }

  drawAnalogPointTrace(phosphorCtx, points, { closed: false });

  compositeBaseMode();
  drawCanvasCaptions(`1:1 PCM · ${audio.samples.length} samples`, "Y = raw amplitude -1..+1");
  finishBaseMode(time, audio.level);
}

function renderLissajous(audio, time) {
  const frame = viewFrame();
  const cx = width * 0.5;
  const cy = frame.centerY;
  const plotRadius = frame.lissajousRadius;
  const signalScale = (plotRadius * frame.lissajousFill) / Math.max(0.045, lissajousScale * 1.25);
  const shaped = shapeLissajousChannels(audio);
  beginBaseModePhosphor(audio.level);
  drawAnalogXYTrace(phosphorCtx, shaped.x, shaped.y, cx, cy, signalScale);

  compositeBaseMode();
  drawCanvasCaptions(
    "LISSAJOUS XY · LEFT -> X / RIGHT -> Y",
    audio.stereo ? `STEREO WIDTH ${Math.round(shaped.width * 100)}%` : "MONO = DIAGONAL",
  );
  finishBaseMode(time, audio.level);
}

function deriveArtAudio(audio, dt) {
  const spectrum = audio.spectrum || [];
  const hasSpectrum = spectrum.length > 0;
  const signalScale = Math.max(0.025, autoScale);
  const level = audio.level || 0;
  const bass = hasSpectrum
    ? spectrumBandMean(spectrum, 0, 16)
    : clamp((averageAbs(audio.bass, 5) / signalScale) * 2.8, 0, 1);
  const mid = hasSpectrum
    ? spectrumBandMean(spectrum, 16, 58)
    : clamp((averageAbs(audio.samples, 5) / signalScale) * 1.7, 0, 1);
  const high = hasSpectrum
    ? spectrumBandMean(spectrum, 58, spectrum.length)
    : clamp((averageAbs(audio.treble, 5) / signalScale) * 2.1, 0, 1);
  const bassAttack = Math.max(0, bass - artState.previousBass);
  const beatSignal = clamp(
    Math.max(audio.beatPulse || 0, (audio.transient || 0) * 0.9, bassAttack * 4.2),
    0,
    1,
  );
  const drive = artState.drive;

  artState.previousBass = bass;
  drive.energy = smoothValue(drive.energy, level, 7.5, 2.2, dt);
  drive.bass = smoothValue(drive.bass, bass, 9.5, 2.8, dt);
  drive.mid = smoothValue(drive.mid, mid, 8, 2.4, dt);
  drive.high = smoothValue(drive.high, high, 12, 4, dt);
  drive.kick = impulseEnvelope(drive.kick, beatSignal, 4.5, dt);
  drive.stereo = smoothValue(drive.stereo, lorenzStereoWidth(audio), 4, 1.4, dt);
  artState.phase =
    (artState.phase + dt * (0.18 + drive.energy * 0.34 + drive.mid * 0.2)) % (TAU * 32);
  return drive;
}

function drawWeaveTrace(ctx, points, alpha, widthScale, layerT = 0, options = {}) {
  if (points.length < 2) return;
  drawAnalogPointTrace(ctx, points, {
    alphaScale: alpha,
    lineWidthScale: widthScale,
    colorT: layerT,
    immersive: options.immersive,
  });
}

function renderHarmonicWeave(audio, time, dt) {
  const drive = deriveArtAudio(audio, dt);
  const frame = viewFrame();
  const immersive = !IS_IOS_APP;
  const cx = width * 0.5;
  const cy = frame.centerY;
  // Let the desktop weave flow beyond the viewport edges for a full-screen composition.
  const spanX = immersive
    ? width * 0.52
    : Math.min(width * 0.47, frame.flowRadius * 1.65);
  const spanY = immersive ? height * 0.68 : frame.flowRadius * 0.95;
  const sampleCount = Math.min(audio.samples.length, immersive ? 230 : 220);
  const strandCount = immersive ? 6 : 6;
  const signalScale = 1 / Math.max(0.055, autoScale * 1.35);
  const glowLevel = clamp(drive.energy + drive.kick * 0.16, 0, 1);
  const braidBase = immersive ? 0.22 : 0.2;
  const layerBase = immersive ? 0.22 : 0.2;
  const waveBase = immersive ? 0.24 : 0.22;

  beginBaseModePhosphor(glowLevel);
  for (let strand = 0; strand < strandCount; strand += 1) {
    const strandPosition = strand / Math.max(1, strandCount - 1);
    const channelMix = strandPosition;
    const braidPhase = strandPosition * TAU;
    const points = [];
    for (let i = 0; i < sampleCount; i += 1) {
      const sourceIndex = Math.floor((i / Math.max(1, sampleCount - 1)) * (audio.samples.length - 1));
      const left = audio.left[sourceIndex] || audio.samples[sourceIndex] || 0;
      const right = audio.right[sourceIndex] || audio.samples[sourceIndex] || 0;
      const signal = left * (1 - channelMix) + right * channelMix;
      const normalizedX = i / Math.max(1, sampleCount - 1);
      const centeredX = normalizedX * 2 - 1;
      const primaryBraid =
        Math.sin(
          normalizedX * TAU * (1.9 + drive.mid * 2.2) +
            artState.phase * (0.72 + strandPosition * 0.22) +
            braidPhase,
        ) *
        spanY *
        (braidBase + drive.mid * 0.22 + drive.stereo * 0.08);
      const counterBraid =
        Math.sin(
          normalizedX * TAU * (3.1 + drive.bass * 1.4) -
            artState.phase * 0.46 -
            braidPhase * 1.5,
        ) *
        spanY *
        (0.06 + drive.energy * 0.08);
      const looseLayer =
        (strandPosition - 0.5) *
        spanY *
        (layerBase + drive.bass * 0.08) *
        Math.cos(normalizedX * Math.PI * (1.4 + drive.bass) + artState.phase * 0.24 + braidPhase);
      const waveform = signal * signalScale * spanY * (waveBase + drive.energy * 0.18);
      const horizontalFold =
        Math.sin(normalizedX * TAU * 2.5 + artState.phase + braidPhase) *
        spanX *
        (0.006 + drive.high * 0.018);
      points.push({
        x: cx + centeredX * spanX + horizontalFold,
        y: cy + looseLayer + primaryBraid + counterBraid - waveform,
      });
    }
    const centerBias = 1 - Math.abs(strandPosition - 0.5) * 0.7;
    drawWeaveTrace(
      phosphorCtx,
      points,
      0.32 + centerBias * 0.5,
      (immersive ? 0.84 : 0.8) + centerBias * 0.45,
      strandPosition,
      { immersive },
    );
  }

  compositeBaseMode({ immersive });
  if (!immersive) {
    drawCanvasCaptions(
      `HARMONIC WEAVE · ${strandCount} PCM THREADS`,
      "STEREO = SEPARATION · BASS = FOLD · MIDS = CROSSING · HIGHS = FRAY",
    );
  }
  finishBaseMode(time, glowLevel, { immersive });
  artState.debug = {
    mode: "weave",
    strands: strandCount,
    bass: Number(drive.bass.toFixed(3)),
    mid: Number(drive.mid.toFixed(3)),
    high: Number(drive.high.toFixed(3)),
  };
}

function captureSpectrumRibbon(audio) {
  const spectrum = audio.spectrum || [];
  const ribbon = new Float32Array(SPECTRAL_BINS);
  if (spectrum.length) {
    for (let i = 0; i < SPECTRAL_BINS; i += 1) {
      const from = Math.floor((i / SPECTRAL_BINS) * spectrum.length);
      const to = Math.max(from + 1, Math.floor(((i + 1) / SPECTRAL_BINS) * spectrum.length));
      ribbon[i] = spectrumBandMean(spectrum, from, to);
    }
  } else {
    const samplesPerBin = Math.max(1, Math.floor(audio.samples.length / SPECTRAL_BINS));
    for (let i = 0; i < SPECTRAL_BINS; i += 1) {
      let peak = 0;
      const from = i * samplesPerBin;
      const to = Math.min(audio.samples.length, from + samplesPerBin);
      for (let sample = from; sample < to; sample += 1) {
        peak = Math.max(peak, Math.abs(audio.samples[sample] || 0));
      }
      ribbon[i] = clamp(peak / Math.max(0.04, autoScale), 0, 1);
    }
  }
  artState.ribbonHistory.push(ribbon);
  if (artState.ribbonHistory.length > SPECTRAL_HISTORY_LENGTH) artState.ribbonHistory.shift();
}

function lockRibbonTempo(audio) {
  if (IS_IOS_APP || artState.ribbonBpm > 0) {
    return artState.ribbonBpm || audio.bpm || RIBBON_FALLBACK_BPM;
  }

  const bpm = Number(audio.bpm) || 0;
  const confidence = Number(audio.beatConfidence) || 0;
  if (bpm >= 70 && bpm <= 170 && confidence >= 0.08) {
    artState.ribbonTempoSamples.push(bpm);
    if (artState.ribbonTempoSamples.length > RIBBON_TEMPO_SAMPLE_LIMIT) {
      artState.ribbonTempoSamples.shift();
    }
  }

  if (artState.ribbonTempoSamples.length >= RIBBON_TEMPO_LOCK_COUNT) {
    const candidates = artState.ribbonTempoSamples;
    let strongestCluster = [];
    for (const center of candidates) {
      const cluster = candidates.filter((candidate) => Math.abs(candidate - center) <= 2.5);
      if (cluster.length > strongestCluster.length) strongestCluster = cluster;
    }
    if (strongestCluster.length >= RIBBON_TEMPO_LOCK_COUNT) {
      const mean =
        strongestCluster.reduce((sum, candidate) => sum + candidate, 0) /
        strongestCluster.length;
      artState.ribbonBpm = Math.round(mean);
    }
  }

  return artState.ribbonBpm || RIBBON_FALLBACK_BPM;
}

function ribbonCaptureInterval(audio) {
  if (IS_IOS_APP) return 0.055;
  const lockedBpm = lockRibbonTempo(audio);
  return 60 / lockedBpm / RIBBON_STEPS_PER_BEAT;
}

function drawSpectralRibbons(ctx, drive) {
  const frame = viewFrame();
  const cx = width * 0.5;
  const cy = frame.centerY;
  const maxSpanX = Math.min(width * (IS_IOS_APP ? 0.5 : 0.44), frame.flowRadius * 1.68);
  const spanY = frame.flowRadius * 1.55;
  const history = artState.ribbonHistory;

  for (let row = 0; row < history.length; row += 1) {
    const depth = (row + 1) / history.length;
    const perspectiveDepth = Math.pow(depth, 1.55);
    const ribbon = history[row];
    const spanX = maxSpanX * (0.3 + perspectiveDepth * 0.78);
    const baseY = cy - spanY * 0.24 + perspectiveDepth * spanY * 0.78;
    const lift =
      (8 + perspectiveDepth * frame.flowRadius * 0.48) * (0.55 + drive.energy * 0.72);
    const points = [];

    for (let bin = 0; bin < SPECTRAL_BINS; bin += 1) {
      const xNorm = bin / (SPECTRAL_BINS - 1);
      const edgeEnvelope = Math.sin(xNorm * Math.PI);
      const x = cx + (xNorm * 2 - 1) * spanX;
      const value = ribbon[bin] || 0;
      const ripple =
        Math.sin(xNorm * TAU * 2.2 + artState.phase - row * 0.09) *
        drive.mid *
        edgeEnvelope *
        8;
      const y = baseY - value * lift * edgeEnvelope - ripple;
      points.push({ x, y });
    }

    drawAnalogPointTrace(ctx, points, {
      alphaScale: 0.16 + perspectiveDepth * 0.84,
      lineWidthScale: 0.58 + perspectiveDepth * 0.52,
      // Far (old) → cool start of ramp; near (new) → warm end.
      colorT: depth,
      saturatePulse: true,
    });
  }
}

function renderSpectralRibbons(audio, time, dt) {
  const drive = deriveArtAudio(audio, dt);
  const captureInterval = ribbonCaptureInterval(audio);
  artState.ribbonCaptureAge += dt;
  if (artState.ribbonCaptureAge >= captureInterval || artState.ribbonHistory.length === 0) {
    const captureCount = Math.max(
      1,
      Math.min(4, Math.floor(artState.ribbonCaptureAge / captureInterval)),
    );
    artState.ribbonCaptureAge %= captureInterval;
    for (let capture = 0; capture < captureCount; capture += 1) captureSpectrumRibbon(audio);
  }
  const glowLevel = clamp(drive.energy + drive.kick * 0.14, 0, 1);

  beginBaseModePhosphor(glowLevel);
  drawSpectralRibbons(phosphorCtx, drive);
  compositeBaseMode();
  drawCanvasCaptions(
    `SPECTRAL RIBBONS · ${artState.ribbonHistory.length} LAYERS`,
    IS_IOS_APP
      ? "TIME = DEPTH · FREQUENCY = X · ENERGY = HEIGHT"
      : `${Math.round(artState.ribbonBpm || RIBBON_FALLBACK_BPM)} BPM LOCK · TIME = DEPTH · ENERGY = HEIGHT`,
  );
  finishBaseMode(time, glowLevel);
  artState.debug = {
    mode: "ribbons",
    layers: artState.ribbonHistory.length,
    bpm: Math.round(artState.ribbonBpm || RIBBON_FALLBACK_BPM),
    bpmLocked: artState.ribbonBpm > 0,
    bass: Number(drive.bass.toFixed(3)),
    mid: Number(drive.mid.toFixed(3)),
    high: Number(drive.high.toFixed(3)),
  };
}

function deriveFlowAudio(audio, dt) {
  const spectrum = audio.spectrum || [];
  const hasSpectrum = spectrum.length > 0;
  const signalScale = Math.max(0.025, autoScale);
  const level = audio.level || 0;
  const bass = hasSpectrum
    ? spectrumBandMean(spectrum, 0, 16)
    : clamp((averageAbs(audio.bass, 5) / signalScale) * 2.8, 0, 1);
  const mid = hasSpectrum
    ? spectrumBandMean(spectrum, 16, 58)
    : clamp((averageAbs(audio.samples, 5) / signalScale) * 1.7, 0, 1);
  const high = hasSpectrum
    ? spectrumBandMean(spectrum, 58, spectrum.length)
    : clamp((averageAbs(audio.treble, 5) / signalScale) * 2.1, 0, 1);
  const bassAttack = Math.max(0, bass - flowState.previousBass);
  const beatSignal = clamp(
    Math.max(audio.beatPulse || 0, (audio.transient || 0) * 0.9, bassAttack * 4.2),
    0,
    1,
  );
  const drive = flowState.drive;

  flowState.previousBass = bass;
  drive.energy = smoothValue(drive.energy, level, 7.5, 2.2, dt);
  drive.bass = smoothValue(drive.bass, bass, 9.5, 2.8, dt);
  drive.mid = smoothValue(drive.mid, mid, 8, 2.4, dt);
  drive.high = smoothValue(drive.high, high, 12, 4, dt);
  drive.kick = impulseEnvelope(drive.kick, beatSignal, 4.5, dt);
  drive.stereo = smoothValue(drive.stereo, lorenzStereoWidth(audio), 4, 1.4, dt);

  if (beatSignal > 0.62 && !flowState.beatLatched) {
    flowState.beatLatched = true;
    if (flowState.topologyAge > 3.2) beginFlowTransition();
  } else if (beatSignal < 0.2) {
    flowState.beatLatched = false;
  }

  return drive;
}

function resetFlowParticle(particle, burst = false) {
  const angle = Math.random() * TAU;
  const radius = burst ? 0.04 + Math.random() * 0.2 : 0.16 + Math.random() * 0.92;
  particle.x = Math.cos(angle) * radius;
  particle.y = Math.sin(angle) * radius;
  particle.previousX = particle.x;
  particle.previousY = particle.y;
  particle.age = 0;
  particle.life = 5 + Math.random() * 10;
  particle.seed = Math.random() * 1000;
}

function beginFlowTransition() {
  flowState.topologyFrom = flowState.topologyTo;
  const jump = 1 + Math.floor(Math.random() * 3);
  flowState.topologyTo = (flowState.topologyTo + jump) % 4;
  flowState.topologyMix = 0;
  flowState.topologyAge = 0;
  flowState.topologyDuration = 7 + Math.random() * 7;
  flowState.transitionCount += 1;

  for (let i = 0; i < flowState.particles.length; i += 1) {
    if ((i + flowState.transitionCount) % 4 === 0) {
      resetFlowParticle(flowState.particles[i], true);
    }
  }
}

function sampleFlowTopology(topology, x, y, phase, drive, seed) {
  const turbulence = 0.12 + drive.high * 0.48;
  const drift = seed * 0.013;

  if (topology === 0) {
    const pulse = 0.55 + drive.bass * 0.9;
    return {
      x: -y * pulse + Math.sin(y * 4.2 + phase + drift) * (0.22 + turbulence),
      y: x * pulse + Math.cos(x * 3.6 - phase * 0.8 + drift) * (0.18 + drive.mid * 0.5),
    };
  }

  if (topology === 1) {
    return {
      x:
        Math.sin(y * (3.2 + drive.mid * 2.8) + phase + drift) * (0.48 + drive.bass * 0.45) +
        Math.cos((x + y) * 4.4 - phase * 0.5) * turbulence,
      y:
        Math.cos(x * (3.5 + drive.stereo * 2.5) - phase + drift) * (0.42 + drive.mid * 0.5) -
        Math.sin((x - y) * 3.2 + phase * 0.7) * turbulence,
    };
  }

  if (topology === 2) {
    const centerX = Math.sin(phase * 0.37) * (0.3 + drive.stereo * 0.2);
    const centerY = Math.cos(phase * 0.29) * (0.24 + drive.mid * 0.18);
    const dx = x - centerX;
    const dy = y - centerY;
    const distance = Math.max(0.12, dx * dx + dy * dy);
    const spin = (0.18 + drive.bass * 0.34) / distance;
    return {
      x: -dy * spin + Math.sin(y * 5 + phase + drift) * turbulence,
      y: dx * spin + Math.cos(x * 5 - phase + drift) * turbulence - distance * 0.08,
    };
  }

  return {
    x:
      0.34 +
      drive.stereo * 0.25 +
      Math.sin(y * (5 + drive.bass * 3) + phase + drift) * (0.3 + drive.mid * 0.45),
    y:
      Math.sin(x * (4 + drive.mid * 4) - phase * 1.2 + drift) * (0.3 + drive.high * 0.65) +
      Math.cos((x + y) * 2.7 + phase * 0.4) * 0.18,
  };
}

function sampleFlowField(x, y, phase, drive, seed) {
  const from = sampleFlowTopology(flowState.topologyFrom, x, y, phase, drive, seed);
  const to = sampleFlowTopology(flowState.topologyTo, x, y, phase, drive, seed);
  const mix = flowState.topologyMix * flowState.topologyMix * (3 - 2 * flowState.topologyMix);
  return {
    x: from.x + (to.x - from.x) * mix,
    y: from.y + (to.y - from.y) * mix,
  };
}

function advanceFlowField(audio, drive, dt) {
  const activeScale = audio.active ? 1 : 0.28;
  flowState.phase =
    (flowState.phase + dt * (0.12 + drive.energy * 0.24 + drive.mid * 0.2) * activeScale) % (TAU * 32);
  flowState.topologyAge += dt * activeScale;
  flowState.topologyMix = Math.min(1, flowState.topologyMix + dt * (0.24 + drive.kick * 0.18));

  if (flowState.topologyAge > flowState.topologyDuration) beginFlowTransition();

  const step = (dt / FLOW_TRAIL_STEPS) * (0.19 + drive.energy * 0.18 + drive.kick * 0.08) * activeScale;
  for (const particle of flowState.particles) {
    particle.previousX = particle.x;
    particle.previousY = particle.y;
    particle.age += dt * activeScale;

    for (let substep = 0; substep < FLOW_TRAIL_STEPS; substep += 1) {
      const vector = sampleFlowField(particle.x, particle.y, flowState.phase, drive, particle.seed);
      particle.x += vector.x * step;
      particle.y += vector.y * step;
    }

    const edge = Math.max(Math.abs(particle.x), Math.abs(particle.y));
    if (
      !Number.isFinite(particle.x) ||
      !Number.isFinite(particle.y) ||
      edge > 1.28 ||
      particle.age > particle.life
    ) {
      resetFlowParticle(particle, drive.kick > 0.35);
    }
  }
}

function drawFlowField(ctx, drive, time) {
  const frame = viewFrame();
  const cx = width * 0.5;
  const cy = frame.centerY;
  const radiusY = frame.flowRadius;
  const radiusX = Math.min(width * (IS_IOS_APP ? 0.48 : 0.36), radiusY * 1.45);
  const palette = phosphorPalette();
  const [beamR, beamG, beamB] = palette.beam;
  const [glowR, glowG, glowB] = palette.glow;
  const intensity = clamp((analogIntensity - 0.2) / 1.2, 0, 1);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const tracePath = new Path2D();
  for (const particle of flowState.particles) {
    tracePath.moveTo(cx + particle.previousX * radiusX, cy + particle.previousY * radiusY);
    tracePath.lineTo(cx + particle.x * radiusX, cy + particle.y * radiusY);
  }

  ctx.strokeStyle = `rgba(${glowR}, ${glowG}, ${glowB}, ${0.08 + drive.energy * 0.08})`;
  ctx.lineWidth = 5 + (1 - analogFocus) * 6 + drive.kick * 2;
  ctx.shadowColor = `rgba(${glowR}, ${glowG}, ${glowB}, 0.9)`;
  ctx.shadowBlur = 8 + drive.high * 8 + drive.kick * 5;
  ctx.stroke(tracePath);

  ctx.strokeStyle = `rgba(${beamR}, ${beamG}, ${beamB}, ${0.34 + intensity * 0.5})`;
  ctx.lineWidth = 0.55 + intensity * 0.75 + (1 - analogFocus) * 0.8;
  ctx.shadowBlur = 1.5 + drive.high * 3;
  ctx.stroke(tracePath);

  const sparkCount = Math.round(drive.high * 22 + drive.kick * 14);
  ctx.fillStyle = `rgba(${beamR}, ${beamG}, ${beamB}, ${0.35 + drive.high * 0.5})`;
  ctx.shadowBlur = 3 + drive.high * 5;
  ctx.beginPath();
  for (let i = 0; i < sparkCount; i += 1) {
    const particle = flowState.particles[(i * 11 + flowState.transitionCount * 7) % flowState.particles.length];
    const jitter = 1 + drive.high * 4;
    const x = cx + particle.x * radiusX + Math.sin(time * 17 + particle.seed) * jitter;
    const y = cy + particle.y * radiusY + Math.cos(time * 13 + particle.seed) * jitter;
    const size = 0.45 + ((i * 5) % 4) * 0.2 + drive.kick * 0.35;
    ctx.rect(x - size * 0.5, y - size * 0.5, size, size);
  }
  ctx.fill();

  if (drive.kick > 0.08) {
    ctx.globalAlpha = drive.kick * 0.22;
    ctx.strokeStyle = `rgba(${beamR}, ${beamG}, ${beamB}, 0.8)`;
    ctx.lineWidth = 0.8 + drive.kick;
    ctx.beginPath();
    ctx.ellipse(
      cx,
      cy,
      radiusX * (0.15 + (1 - drive.kick) * 0.8),
      radiusY * (0.15 + (1 - drive.kick) * 0.8),
      0,
      0,
      TAU,
    );
    ctx.stroke();
  }
  ctx.restore();
}

function renderFlowField(audio, time, dt) {
  const drive = deriveFlowAudio(audio, dt);
  advanceFlowField(audio, drive, dt);
  const glowLevel = clamp(drive.energy + drive.kick * 0.18, 0, 1);

  beginBaseModePhosphor(glowLevel);
  drawFlowField(phosphorCtx, drive, time);
  compositeBaseMode();
  drawCanvasCaptions(
    `FLOW FIELD · FORM ${flowState.topologyTo + 1}/4 · ${flowState.particles.length} TRACES`,
    "BASS = GRAVITY · MIDS = CURVATURE · HIGHS = TURBULENCE · BEATS = TRANSITIONS",
  );
  finishBaseMode(time, glowLevel);

  flowState.debug = {
    topology: flowState.topologyTo,
    topologyMix: Number(flowState.topologyMix.toFixed(3)),
    transitions: flowState.transitionCount,
    bass: Number(drive.bass.toFixed(3)),
    mid: Number(drive.mid.toFixed(3)),
    high: Number(drive.high.toFixed(3)),
    particles: flowState.particles.length,
  };
}

function renderSpirograph(audio, time, dt) {
  const drive = deriveSpiroAudio(audio, dt);
  updateSpiroMotion(drive, dt);
  const model = deriveSpiroGeometry(drive, dt);
  const points = buildSpiroPoints(model, width, height, time);
  const glowLevel = clamp(audio.level + model.glowLift, 0, 1);

  spiroState.debug = {
    phaseVelocity: Number(spiroState.phaseVelocity.toFixed(4)),
    rotationVelocity: Number(spiroState.rotationVelocity.toFixed(4)),
    densityDrive: Number(drive.density.toFixed(4)),
    kick: Number(drive.kick.toFixed(4)),
    outerRadius: Number(model.outerRadius.toFixed(2)),
    innerRadius: Number(model.innerRadius.toFixed(2)),
    penOffset: Number(model.penOffset.toFixed(2)),
  };

  beginBaseModePhosphor(glowLevel);

  drawAnalogPointTrace(phosphorCtx, points, { closed: true });

  compositeBaseMode();
  drawCanvasCaptions(
    `SPIROGRAPH · R ${model.outerRadius.toFixed(1)} · r ${model.innerRadius.toFixed(1)} · d ${model.penOffset.toFixed(1)}`,
    "INTENSITY = SCALE/GLOW · PERSISTENCE = TRAIL · FOCUS = SHARPNESS",
  );
  finishBaseMode(time, glowLevel);
}

function renderDual(audio, time) {
  const bounds = scopeBounds();
  const triggerIndex = findTriggerIndex(audio.samples);
  const voltsPerDiv = Math.max(0.04, autoScale * 1.25);
  const amplitude = (bounds.scopeHeight * 0.18) / voltsPerDiv;
  const bassOffset = -bounds.scopeHeight * 0.22;
  const trebleOffset = bounds.scopeHeight * 0.22;

  scopeCtx.fillStyle = "#020403";
  scopeCtx.fillRect(0, 0, width, height);
  drawTimeGrid(bounds);
  drawSweep(bounds, audio.level);

  drawTrace(scopeCtx, audio.bass, bounds, {
    triggerIndex,
    amplitude,
    centerY: bounds.centerY,
    left: bounds.left,
    gridWidth: bounds.gridWidth,
    verticalOffset: bassOffset,
    colors: [
      ["rgba(255, 140, 70, 0.16)", 9, 18],
      ["rgba(255, 165, 95, 0.52)", 4, 10],
      ["rgba(255, 220, 180, 0.95)", 1.35, 2],
    ],
  });

  drawTrace(scopeCtx, audio.treble, bounds, {
    triggerIndex,
    amplitude,
    centerY: bounds.centerY,
    left: bounds.left,
    gridWidth: bounds.gridWidth,
    verticalOffset: trebleOffset,
    colors: [
      ["rgba(90, 220, 255, 0.16)", 9, 18],
      ["rgba(120, 235, 255, 0.52)", 4, 10],
      ["rgba(210, 248, 255, 0.95)", 1.35, 2],
    ],
  });

  if (!IS_IOS_APP) {
    scopeCtx.fillStyle = "rgba(255, 165, 95, 0.75)";
    scopeCtx.font = "600 10px Inter, ui-sans-serif, system-ui, sans-serif";
    scopeCtx.textAlign = "left";
    scopeCtx.fillText("BASS", bounds.left + 8, bounds.centerY + bassOffset - amplitude - 8);
    scopeCtx.fillStyle = "rgba(120, 235, 255, 0.75)";
    scopeCtx.fillText("TREBLE", bounds.left + 8, bounds.centerY + trebleOffset - amplitude - 8);
  }

  drawFooter(bounds, audio, "DUAL TRACE · 180 Hz / 2.2 kHz", `GAIN ${voltsPerDiv.toFixed(2)} V/DIV`);
  drawGlow(bounds.left + bounds.gridWidth * 0.5, bounds.centerY, audio.level);
  drawScanlines(time);
}

function renderMode(audio, time, dt) {
  const mode = currentMode();
  if (mode.id === "lissajous") {
    renderLissajous(audio, time);
    return;
  }
  if (mode.id === "weave") {
    renderHarmonicWeave(audio, time, dt);
    return;
  }
  if (mode.id === "ribbons") {
    renderSpectralRibbons(audio, time, dt);
    return;
  }
  renderScope(audio, time);
}

function updateLabels(audio) {
  const percent = Math.min(100, Math.max(0, Math.round(audio.level * 100)));
  levelLabel.textContent = `${percent}%`;
  document.documentElement.style.setProperty("--signal-level", `${percent}%`);
  modeLabel.textContent = audio.active ? "Signal" : "Idle";
  updateModeLabel();
  if (journeyLabel) {
    journeyLabel.hidden = true;
  }

  const stale = (latest?.ageMs ?? 0) > 250;
  if (!latest || stale) {
    stateLabel.textContent = stale ? "Reconnecting" : "Listening";
  } else if (latest.source === "demo") {
    stateLabel.textContent = audio.active ? "Demo · Signal" : "Demo · Quiet";
  } else if (latest.source === "tap") {
    stateLabel.textContent = audio.active ? "Tap · Signal" : "Tap · Quiet";
  } else if (latest.source === "stream") {
    stateLabel.textContent = audio.active ? "Stream · Signal" : "Stream · Quiet";
  } else if (audio.active) {
    stateLabel.textContent = "Live · Signal";
  } else {
    stateLabel.textContent = audio.level > 0.02 ? "Live · Fading" : "Live · Quiet";
  }
}

function scheduleFrame() {
  if (animationFrameRequest === null && !document.hidden) {
    animationFrameRequest = requestAnimationFrame(frame);
  }
}

function frame(now) {
  animationFrameRequest = null;
  if (document.hidden) return;

  const dt = lastFrameMs ? Math.min(0.05, (now - lastFrameMs) * 0.001) : 1 / 60;
  lastFrameMs = now;

  const audio = getAudio(dt);
  const time = now * 0.001;
  const beatKick = Math.max(audio.beatPulse || 0, audio.transient || 0, iosBeatPulse || 0);
  spectrumPulse = impulseEnvelope(spectrumPulse, clamp(beatKick, 0, 1), 5.8, dt);

  renderMode(audio, time, dt);
  updateLabels(audio);

  frames += 1;
  globalThis.__visualizerStats = {
    frames,
    mode: currentMode().id,
    modeName: currentMode().name,
    level: audio.level,
    rms: audio.rms || 0,
    peak: audio.peak || 0,
    active: Boolean(audio.active),
    stereo: audio.stereo,
    pcmSamples: latest?.pcm?.length ?? 0,
    art: currentMode().id === "weave" || currentMode().id === "ribbons" ? artState.debug : null,
  };
  document.documentElement.dataset.visualizerFrames = String(frames);
  document.documentElement.dataset.visualizerLevel = audio.level.toFixed(3);
  document.documentElement.dataset.visualizerMode = currentMode().id;
  document.documentElement.dataset.visualizerPcmSamples = String(latest?.pcm?.length ?? 0);
  scheduleFrame();
}

function disconnectEvents() {
  if (!events) return;
  events.close();
  events = null;
}

function connectEvents() {
  if (IS_IOS_APP || document.hidden || events) return;

  events = new EventSource("/events");
  events.onmessage = (message) => {
    latest = JSON.parse(message.data);
    if (typeof latest.demo === "boolean") {
      serverDemo = latest.demo;
    }
    syncDemoUiState();
    if (latest.deviceIndex !== undefined && latest.deviceIndex !== null) {
      currentDeviceIndex = latest.deviceIndex;
      syncDeviceSelect();
    }
    if (typeof latest.gain === "number" && gainInput && document.activeElement !== gainInput) {
      gainInput.value = String(latest.gain);
    }
  };

  events.onerror = () => {
    stateLabel.textContent = "Reconnecting";
  };
}

function syncServerVisibility(hidden) {
  if (IS_IOS_APP) return Promise.resolve();
  visibilitySync = visibilitySync
    .catch(() => undefined)
    .then(() =>
      fetch("/visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden }),
        keepalive: true,
      }),
    )
    .catch(() => undefined);
  return visibilitySync;
}

function handlePageVisibility() {
  if (document.hidden) {
    if (animationFrameRequest !== null) {
      cancelAnimationFrame(animationFrameRequest);
      animationFrameRequest = null;
    }
    disconnectEvents();
    stateLabel.textContent = "Paused";
    void syncServerVisibility(true);
    return;
  }

  lastFrameMs = 0;
  scheduleFrame();
  void syncServerVisibility(false).finally(() => {
    if (!document.hidden) connectEvents();
  });
}

window.addEventListener("resize", resize);
document.addEventListener("visibilitychange", handlePageVisibility);
resize();
setupControls();
updateModeLabel();
document.body.dataset.vizMode = currentMode().id;
globalThis.cycleMode = cycleMode;

if (IS_IOS_APP) {
  document.body.classList.add("ios-app");
  if (IS_CARPLAY) document.body.classList.add("carplay-app");
  globalThis.__retroscopePushAudio = (payload) => {
    latest = conditionIosPayload(payload);
  };
} else {
  if (document.hidden) {
    handlePageVisibility();
  } else {
    connectEvents();
  }
}

scheduleFrame();
