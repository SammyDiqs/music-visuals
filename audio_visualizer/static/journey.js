/** Narrative chapters for the Alchemy visualizer — slow arc + music-reactive pacing. */

export const JOURNEY_CHAPTERS = [
  {
    id: "ember",
    name: "Ember",
    weight: 0.14,
    zoom: 1.08,
    warmth: 0.12,
    trail: 0.988,
    chaos: 0.18,
    morphRate: 0.012,
    kaleid: 0.05,
    presence: 0.55,
    tintShift: 0.02,
  },
  {
    id: "drift",
    name: "Drift",
    weight: 0.18,
    zoom: 1.04,
    warmth: 0.28,
    trail: 0.984,
    chaos: 0.35,
    morphRate: 0.022,
    kaleid: 0.18,
    presence: 0.72,
    tintShift: 0.18,
  },
  {
    id: "surge",
    name: "Surge",
    weight: 0.2,
    zoom: 0.98,
    warmth: 0.52,
    trail: 0.978,
    chaos: 0.58,
    morphRate: 0.034,
    kaleid: 0.42,
    presence: 0.88,
    tintShift: 0.38,
  },
  {
    id: "bloom",
    name: "Bloom",
    weight: 0.2,
    zoom: 0.92,
    warmth: 0.72,
    trail: 0.972,
    chaos: 0.82,
    morphRate: 0.048,
    kaleid: 0.78,
    presence: 1.0,
    tintShift: 0.55,
  },
  {
    id: "echo",
    name: "Echo",
    weight: 0.16,
    zoom: 1.02,
    warmth: 0.48,
    trail: 0.982,
    chaos: 0.45,
    morphRate: 0.026,
    kaleid: 0.35,
    presence: 0.78,
    tintShift: 0.72,
  },
  {
    id: "horizon",
    name: "Horizon",
    weight: 0.12,
    zoom: 1.12,
    warmth: 0.35,
    trail: 0.986,
    chaos: 0.28,
    morphRate: 0.016,
    kaleid: 0.12,
    presence: 0.62,
    tintShift: 0.88,
  },
];

const CHAPTER_COUNT = JOURNEY_CHAPTERS.length;

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeInOut(t) {
  return t * t * (3 - 2 * t);
}

function chapterAtProgress(progress) {
  let cursor = 0;
  for (let i = 0; i < CHAPTER_COUNT; i += 1) {
    const span = JOURNEY_CHAPTERS[i].weight;
    if (progress <= cursor + span || i === CHAPTER_COUNT - 1) {
      const local = span > 0 ? clamp01((progress - cursor) / span) : 0;
      return { index: i, local, next: (i + 1) % CHAPTER_COUNT };
    }
    cursor += span;
  }
  return { index: CHAPTER_COUNT - 1, local: 1, next: 0 };
}

function blendChapterParams(a, b, t) {
  const eased = easeInOut(t);
  return {
    zoom: lerp(a.zoom, b.zoom, eased),
    warmth: lerp(a.warmth, b.warmth, eased),
    trail: lerp(a.trail, b.trail, eased),
    chaos: lerp(a.chaos, b.chaos, eased),
    morphRate: lerp(a.morphRate, b.morphRate, eased),
    kaleid: lerp(a.kaleid, b.kaleid, eased),
    presence: lerp(a.presence, b.presence, eased),
    tintShift: lerp(a.tintShift, b.tintShift, eased),
  };
}

export function createJourneyState() {
  return {
    progress: 0,
    chapterIndex: 0,
    chapterLocal: 0,
    chapterName: JOURNEY_CHAPTERS[0].name,
    nextChapterName: JOURNEY_CHAPTERS[1].name,
    portal: 0,
    quietTime: 0,
    lastChapterIndex: 0,
    zoom: JOURNEY_CHAPTERS[0].zoom,
    warmth: JOURNEY_CHAPTERS[0].warmth,
    trail: JOURNEY_CHAPTERS[0].trail,
    chaos: JOURNEY_CHAPTERS[0].chaos,
    morphRate: JOURNEY_CHAPTERS[0].morphRate,
    kaleid: JOURNEY_CHAPTERS[0].kaleid,
    presence: JOURNEY_CHAPTERS[0].presence,
    tintShift: JOURNEY_CHAPTERS[0].tintShift,
    cycle: 0,
  };
}

export function resetJourney(state) {
  Object.assign(state, createJourneyState());
}

export function updateJourney(state, { dt, macroLevel, envVolume, transient, active }) {
  const energy = clamp01(macroLevel * 0.62 + envVolume * 0.38);
  const playing = active || energy > 0.04;

  if (playing) {
    state.quietTime = 0;
    const baseRate = 0.00055;
    const energyBoost = energy * 0.0042;
    const surgeBoost = transient > 0.45 ? transient * 0.0015 : 0;
    state.progress += dt * (baseRate + energyBoost + surgeBoost);
  } else {
    state.quietTime += dt;
    if (state.quietTime < 45) {
      state.progress += dt * 0.00008;
    }
  }

  while (state.progress >= 1) {
    state.progress -= 1;
    state.cycle += 1;
    state.portal = 1;
  }

  const { index, local, next } = chapterAtProgress(state.progress);
  const current = JOURNEY_CHAPTERS[index];
  const upcoming = JOURNEY_CHAPTERS[next];
  const blendStart = 0.72;
  const blendT = local > blendStart ? (local - blendStart) / (1 - blendStart) : 0;
  const params = blendChapterParams(current, upcoming, blendT);

  state.chapterIndex = index;
  state.chapterLocal = local;
  state.chapterName = current.name;
  state.nextChapterName = upcoming.name;

  if (index !== state.lastChapterIndex) {
    state.portal = Math.max(state.portal, 0.55);
    state.lastChapterIndex = index;
  }

  const smooth = (key, target, rise, fall) => {
    const rate = target > state[key] ? rise : fall;
    state[key] += (target - state[key]) * (1 - Math.exp(-rate * dt));
  };

  smooth("zoom", params.zoom, 1.4, 0.55);
  smooth("warmth", params.warmth, 1.8, 0.7);
  smooth("trail", params.trail, 2.2, 0.9);
  smooth("chaos", params.chaos + energy * 0.18, 3.5, 1.2);
  smooth("morphRate", params.morphRate + energy * 0.02, 2.8, 1.0);
  smooth("kaleid", params.kaleid + smoothBeatKaleid(local, blendT) * 0.08, 2.4, 1.0);
  smooth("presence", params.presence, 2.0, 0.8);
  smooth("tintShift", params.tintShift, 1.5, 0.65);
  state.portal = Math.max(0, state.portal - dt * 0.85);

  return state;
}

function smoothBeatKaleid(local, blendT) {
  return Math.sin(local * Math.PI * 2) * 0.5 + 0.5 + blendT * 0.35;
}

export function journeyLabel(state) {
  if (state.chapterLocal > 0.78) {
    return `${state.chapterName} → ${state.nextChapterName}`;
  }
  return state.chapterName;
}

export function journeyForAudio(state) {
  return {
    progress: state.progress,
    chapter: state.chapterIndex,
    chapterLocal: state.chapterLocal,
    portal: state.portal,
    zoom: state.zoom,
    warmth: state.warmth,
    trail: state.trail,
    chaos: state.chaos,
    morphRate: state.morphRate,
    kaleid: state.kaleid,
    presence: state.presence,
    tintShift: state.tintShift,
    cycle: state.cycle,
    name: state.chapterName,
    label: journeyLabel(state),
  };
}
