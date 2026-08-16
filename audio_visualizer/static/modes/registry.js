export const ALCHEMY_PRESETS = [
  { id: 0, name: "Random" },
];

export const MODES = [
  { id: "bars", name: "Bars & Waves", type: "shader", wmp: true },
  { id: "milkdrop", name: "MilkDrop", type: "milkdrop", wmp: true },
  { id: "alchemy", name: "Alchemy", type: "feedback", wmp: true, presets: ALCHEMY_PRESETS },
  { id: "harmonic", name: "Harmonic", type: "shader" },
  { id: "kaleidoscope", name: "Kaleidoscope", type: "shader" },
  { id: "sdf", name: "SDF", type: "shader" },
  { id: "flow", name: "Flow", type: "shader" },
];

const DEFAULT_MODE_ID = "milkdrop";

export function loadModeIndex() {
  const saved = localStorage.getItem("visualizerMode");
  const defaultIndex = Math.max(0, MODES.findIndex((mode) => mode.id === DEFAULT_MODE_ID));
  const index = saved ? Number(saved) : defaultIndex;
  if (!Number.isFinite(index)) return 0;
  return ((Math.floor(index) % MODES.length) + MODES.length) % MODES.length;
}

export function saveModeIndex(index) {
  localStorage.setItem("visualizerMode", String(index));
}

export function loadAlchemyPresetIndex() {
  const saved = localStorage.getItem("alchemyPreset");
  const index = saved ? Number(saved) : 0;
  if (!Number.isFinite(index)) return 0;
  return ((Math.floor(index) % ALCHEMY_PRESETS.length) + ALCHEMY_PRESETS.length) % ALCHEMY_PRESETS.length;
}

export function saveAlchemyPresetIndex(index) {
  localStorage.setItem("alchemyPreset", String(index));
}
