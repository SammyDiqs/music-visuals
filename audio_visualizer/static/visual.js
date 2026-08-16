export function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

export function normalizeBpm(bpm) {
  if (!bpm || bpm < 70) return 0;
  return clamp01((bpm - 70) / 100);
}

const TAU = Math.PI * 2;

function spectralHue(features, metrics, beatPhase = 0) {
  const { bass, lowMid, mid, high, treble, centroid } = features;
  const total = Math.max(0.001, bass + lowMid + mid + high + treble);
  const bands = [bass, lowMid, mid, high, treble].map((value) => value / total);

  let bandHue = 0;
  for (let i = 0; i < bands.length; i += 1) {
    bandHue += bands[i] * (i / (bands.length - 1));
  }

  const lowHeavy = (bass + lowMid) / total;
  const highHeavy = (high + treble) / total;
  const balance = clamp01(0.5 + (highHeavy - lowHeavy) * 0.85);

  const tilt =
    (metrics.subRatio ?? 0) * 0.14 -
    (metrics.hfRolloff ?? 0.5) * 0.12 +
    (metrics.vocal ?? 0) * 0.1 +
    (metrics.flatness ?? 0) * 0.08;

  const phaseDrift = beatPhase * 0.18 + normalizeBpm(metrics.bpm ?? 0) * 0.12;

  return clamp01(bandHue * 0.52 + balance * 0.22 + centroid * 0.14 + tilt + phaseDrift);
}

function hueToTints(hue, vibrance, punch) {
  const angle = hue * TAU;
  const amp = 0.46 + vibrance * 0.48;
  const lift = 0.28 + punch * 0.16;

  const channel = (offset) => ({
    r: clamp01(lift + amp * Math.cos(angle + offset)),
    g: clamp01(lift + amp * Math.cos(angle + offset + TAU / 3)),
    b: clamp01(lift + amp * Math.cos(angle + offset + (TAU * 2) / 3)),
  });

  return {
    tintA: channel(0),
    tintB: channel(TAU / 4.5),
    tintC: channel(TAU / 2.2),
  };
}

export function deriveVisual({
  features,
  metrics,
  level,
  macroLevel,
  microLevel,
  spread,
  peakiness,
  beatPulse = 0,
  beatPhase = 0,
  transient = 0,
}) {
  const { bass, mid, treble, centroid } = features;
  const rhythm = metrics.rhythm ?? 0;
  const onsetRate = metrics.onsetRate ?? 0;
  const crest = metrics.crest ?? peakiness;
  const flatness = metrics.flatness ?? 0;
  const tonality = metrics.tonality ?? 0;
  const hfRolloff = metrics.hfRolloff ?? 0.5;
  const bpmNorm = normalizeBpm(metrics.bpm ?? 0);
  const pulse = Math.max(metrics.bpmConfidence ?? 0, beatPulse, rhythm * 0.65);

  const energy = macroLevel * 0.55 + microLevel * 0.45;
  const style = clamp01(
    energy * 0.3 +
      peakiness * 0.16 +
      crest * 0.14 +
      onsetRate * 0.1 +
      centroid * 0.08 +
      transient * 0.12 +
      pulse * 0.1,
  );
  const folds = clamp01(
    bass * 0.34 +
      (metrics.subRatio ?? 0) * 0.12 +
      spread * 0.22 +
      macroLevel * 0.16 +
      beatPulse * 0.1 +
      mid * 0.06,
  );
  const motion = clamp01(
    rhythm * 0.24 +
      onsetRate * 0.2 +
      pulse * 0.22 +
      bpmNorm * 0.14 +
      treble * 0.1 +
      microLevel * 0.1,
  );
  const ghost = clamp01(
    spread * 0.28 +
      flatness * 0.18 +
      treble * 0.18 +
      (1 - hfRolloff) * 0.12 +
      (1 - tonality) * 0.1 +
      macroLevel * 0.14,
  );

  const hue = spectralHue(features, metrics, beatPhase);
  const vibrance = clamp01(
    0.34 +
      spread * 0.22 +
      peakiness * 0.16 +
      microLevel * 0.14 +
      tonality * 0.1 +
      transient * 0.12,
  );
  const sat = clamp01(
    0.52 +
      vibrance * 0.34 +
      macroLevel * 0.12 +
      beatPulse * 0.08,
  );
  const { tintA, tintB, tintC } = hueToTints(hue, vibrance, style + transient * 0.35);

  return {
    style,
    folds,
    motion,
    ghost,
    hue,
    sat,
    tintA,
    tintB,
    tintC,
    bpmNorm,
    pulse,
    vibrance,
  };
}

export function energyLabel(level, style, transient = 0) {
  if (level < 0.04) return "Quiet";
  if (transient > 0.55) return "Drop";
  if (style < 0.32) return "Still";
  if (style < 0.58) return "Flow";
  return "Pulse";
}

export function smoothBeatPhase(current, target, dt) {
  let delta = target - current;
  if (delta > 0.5) delta -= 1;
  if (delta < -0.5) delta += 1;
  const next = current + delta * (1 - Math.exp(-14 * dt));
  return ((next % 1) + 1) % 1;
}
