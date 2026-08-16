// WMP Alchemy — solid background, spirograph line starburst, additive feedback trails.

const ALCHEMY_BODY = `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float specAtAngle(float theta) {
    float t = fract(theta / TAU + 0.5);
    float sum = 0.0;
    sum += sampleBin(uSpectrum, t * 95.0, 96.0);
    sum += sampleBin(uSpectrum, fract(t + 0.008) * 95.0, 96.0);
    sum += sampleBin(uSpectrum, fract(t - 0.008) * 95.0, 96.0);
    return sum / 3.0;
  }

  float waveAtAngle(float theta) {
    float t = fract(theta / TAU + 0.5);
    return sampleBin(uWaveform, t * 31.0, 32.0);
  }

  vec2 kaleid(vec2 p, float folds) {
    float a = atan(p.y, p.x);
    float r = length(p);
    float slice = TAU / max(folds, 1.0);
    a = abs(mod(a + slice * 0.5, slice) - slice * 0.5);
    return vec2(cos(a), sin(a)) * r;
  }

  vec3 presetBackground(float preset, float seed) {
    return vec3(0.0);
  }

  vec3 hsv2rgb(vec3 c) {
    vec3 p = abs(fract(c.xxx + vec3(0.0, 0.6666667, 0.3333333)) * 6.0 - 3.0);
    return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
  }

  vec3 musicPalette(float h) {
    h = fract(h + uHueShift * 0.45 + uCentroid * 0.62 + uJourneyTint * 0.28 + uBeatPhase * uBeatPulse * 0.18);
    vec3 bassTint = vec3(1.0, 0.22, 0.08);
    vec3 midTint = vec3(0.12, 0.95, 0.58);
    vec3 highTint = vec3(0.18, 0.34, 1.0);
    float bandSum = max(uEnvBass + uEnvMid + uEnvHigh, 0.001);
    vec3 band = (bassTint * uEnvBass + midTint * uEnvMid + highTint * uEnvHigh) / bandSum;
    vec3 cycle = 0.54 + 0.46 * cos(TAU * (vec3(0.0, 0.33, 0.67) + h));
    vec3 split = 0.5 + 0.5 * cos(TAU * (vec3(0.12, 0.52, 0.91) + h * 1.73 + uShapeSeed * 0.21));
    cycle = mix(cycle, split, 0.38 + uEnvHigh * 0.18);
    cycle = mix(cycle, band, 0.16 + uEnvVolume * 0.16);
    vec3 tint = mix(uTintA, uTintB, sin(h * TAU) * 0.5 + 0.5);
    vec3 col = mix(cycle, tint, 0.18 + uTonality * 0.1);
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(luma), col, 1.24 + uSaturation * 0.22);
    col = mix(col, vec3(1.0, 0.88, 0.72), uJourneyWarmth * 0.08);
    col *= 0.82 + uEnvVolume * 0.34 + uBeatPulse * 0.12;
    return col;
  }

  vec3 xpAlchemyPalette(float h, float theta, float radius, float spec, float layer) {
    float paletteStep = floor(fract(uShapeSeed * 11.73) * 8.0) / 8.0;
    float slowCycle = floor(fract(uTime * 0.06 + uShapeSeed * 2.0) * 8.0) / 8.0;
    float angleDrift = sin(theta * (2.0 + floor(uShapeSeed * 5.0)) + uBeatPhase * TAU) * 0.018;
    float hue = fract(paletteStep + slowCycle * 0.22 + h * 0.1 + theta / TAU * 0.055 + radius * 0.045 + layer * 0.18 + spec * 0.08 + angleDrift);
    float sat = 0.76 + smoothstep(0.05, 0.45, uEnvHigh) * 0.18;
    float val = 0.78 + uEnvVolume * 0.22 + uBeatPulse * 0.1 + spec * 0.12;
    vec3 c = hsv2rgb(vec3(hue, sat, val));
    vec3 phosphor = vec3(0.92, 0.96, 1.0);
    c = mix(c, phosphor, 0.14 + layer * 0.045);
    float luma = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(luma), c, 1.18);
    return c;
  }

  float hueFromMusic(float theta, float spec) {
    float angleHue = theta / TAU;
    float specHue = spec * 1.05;
    float vocalHue = uVocal * 0.22;
    float bandHue = uEnvBass * 0.14 - uEnvHigh * 0.16 + uEnvMid * 0.06;
    return fract(angleHue * 0.38 + specHue * 0.52 + uCentroid * 0.48 + bandHue + vocalHue + uShapeSeed * 0.07);
  }

  float spiroRadius(float theta, float drift, float morph, float seed, float layer) {
    float spec = specAtAngle(theta + drift * 0.15);
    float wave = waveAtAngle(theta);

    float lobesA = 3.0 + floor(fract(seed * 5.17) * 6.0) * 2.0;
    float lobesB = 5.0 + floor(fract(seed * 8.31) * 5.0) * 2.0;
    float lobesC = 7.0 + floor(fract(seed * 11.7) * 4.0) * 2.0;

    float base = 0.055 + uEnvVolume * 0.024 + layer * 0.008;
    base += uEnvBass * 0.13;

    float r = base;
    r += abs(sin(theta * lobesA + drift * 0.78 + morph * TAU)) * (0.042 + uEnvMid * 0.12);
    r += abs(sin(theta * lobesB - drift * 0.56 + seed * 2.0)) * (0.028 + uEnvMid * 0.075);
    r += sin(theta * lobesC + drift * 1.02) * (0.014 + uEnvHigh * 0.055);
    r += spec * (0.2 + layer * 0.055);
    r += sin(theta * (lobesA * 2.0 + 1.0) + drift * 1.45) * spec * 0.07;
    r += wave * 0.04 * uEnvMid;
    r += uBeatPulse * 0.016;

    float scale = mix(0.7, 1.34, layer);
    scale *= mix(0.98, 1.07, morph);
    return r * scale;
  }

  float thinLine(float dist, float width) {
    return exp(-abs(dist) * width);
  }

  float lineField(vec2 pk, float drift, float morph, float seed) {
    float theta = atan(pk.y, pk.x);
    float rad = length(pk);
    float ink = 0.0;
    float lineW = 520.0 + uEnvHigh * 160.0;

    for (float layer = 0.0; layer < 4.0; layer += 1.0) {
      float phase = drift * (0.9 + layer * 0.18) + morph * TAU + seed * (3.0 + layer);
      float r0 = spiroRadius(theta + phase * 0.04, drift, morph, seed, layer / 3.0);
      ink += thinLine(rad - r0, lineW) * (0.48 - layer * 0.075);
      ink += thinLine(rad - r0 * 0.52, lineW * 1.12) * max(0.0, 0.06 - layer * 0.01);
      ink += thinLine(rad - r0 * 0.78, lineW * 0.9) * (0.12 - layer * 0.022);
      ink += thinLine(rad - r0 * 1.22, lineW * 0.94) * (0.08 - layer * 0.014);
    }

    for (float h = 1.0; h <= 10.0; h += 1.0) {
      float bin = sampleBin(uSpectrum, 4.0 + h * 5.5, 96.0);
      float freq = h * (1.35 + fract(seed * 13.0) * 0.45) + uEnvMid * 1.8;
      float phase = drift * (0.45 + h * 0.06) + seed * h * 1.31 + uBeatPhase * TAU * 0.5;
      float baseR = 0.06 + h * 0.011 + uEnvBass * 0.14;
      float wobble = sin(theta * freq + phase) * (0.009 + bin * 0.028 + uEnvHigh * 0.012);
      float rH = baseR + wobble + abs(sin(theta * (freq * 0.5) - phase * 0.7)) * uEnvMid * 0.032;
      ink += thinLine(rad - rH, lineW * 1.05) * (0.035 + bin * 0.2) * (0.32 + uEnvVolume * 0.62);
    }

    for (float i = 0.0; i < 6.0; i += 1.0) {
      float t = i / 6.0;
      float a = drift * (1.1 + t * 0.35) + seed * TAU + uTime * (0.12 + t * 0.07);
      float rr = 0.04 + t * (0.16 + uEnvBass * 0.22);
      float lobes = 4.0 + floor(t * 10.0 + seed * 7.0);
      rr += abs(sin(theta * lobes + a)) * (0.03 + uEnvMid * 0.11);
      rr += sin(theta * (lobes + 2.0) - a * 1.4) * uEnvHigh * 0.025;
      ink += thinLine(rad - rr, 360.0 + i * 42.0) * (0.055 + uEnvMid * 0.11);
    }

    return ink;
  }

  vec3 sampleFeedback(vec2 uv, vec3 bg) {
    vec3 prev = texture2D(uPrevFrame, uv).rgb;
    vec3 trails = max(prev - bg, vec3(0.0));
    trails *= uDecay;
    trails = max(trails - vec3(uFade), vec3(0.0));
    return bg + trails;
  }

  void main() {
    vec2 uv = vUv;
    vec2 p = (uv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
    float preset = floor(uPreset + 0.5);
    vec3 bg = presetBackground(preset, uShapeSeed);

    float presence = max(uEnvVolume, 0.13 + uLevel * 0.52);
    float morph = uShapeMorph;
    float drift = beatDrift(0.12 + uEnvMid * 0.16 + uOnsetRate * 0.055);
    float spin = beatSpin(0.035 + uBpmNorm * 0.025 + uShapeSeed * 0.018);

    vec3 col = sampleFeedback(uv, bg);

    float symBase = 5.0 + floor(fract(uShapeSeed * 5.17) * 6.0) * 2.0;
    float symAudio = 5.0 + floor(uEnvMid * 7.0 + uBeatPulse * 1.2);
    float symmetry = mix(symBase, symAudio, 0.26);

    mat2 rot = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
    vec2 rk = rot * p;
    float kaleidMix = 0.78;
    vec2 pk = mix(rk, kaleid(rk, symmetry), kaleidMix);

    float field = lineField(pk, drift, morph, uShapeSeed);

    float theta = atan(pk.y, pk.x);
    float spec = specAtAngle(theta);
    float spec2 = specAtAngle(theta + drift * 0.35);
    float hue = hueFromMusic(theta, spec);
    float hue2 = hueFromMusic(theta + TAU * 0.17, spec2);
    float hue3 = fract(hue + uBeatPulse * 0.45 + uTransient * 0.38 + uCrest * 0.12);

    float radius = length(pk);
    float rawTheta = atan(rk.y, rk.x);
    float rawRadius = length(rk);
    vec3 lineCol = xpAlchemyPalette(hue, rawTheta, rawRadius, spec, 0.0);
    vec3 lineCol2 = xpAlchemyPalette(fract(hue2 + 0.14), rawTheta + drift * 0.08, rawRadius * 1.08, spec2, 0.5);
    vec3 lineCol3 = xpAlchemyPalette(fract(hue3 + 0.28), rawTheta - drift * 0.05, rawRadius * 0.94, spec, 1.0);
    float glow = smoothstep(0.12, 0.42, field);
    float stroke = smoothstep(0.04, 0.55, field);
    float hot = smoothstep(0.35, 1.2, field);

    vec3 ink = lineCol * stroke * (0.42 + uEnvVolume * 0.62) * presence;
    ink += lineCol2 * glow * (0.3 + uEnvHigh * 0.34 + uTreble * 0.12) * presence;
    ink += lineCol3 * hot * (0.18 + uBeatPulse * 0.22) * presence;
    ink += xpAlchemyPalette(fract(hue + 0.5), rawTheta, rawRadius, spec, 0.25) * uTransient * stroke * (0.18 + uCrest * 0.1);

    col += ink;

    float grain = (hash21(uv * uResolution * 0.8 + uTime * 17.0) - 0.5) * 0.004;
    col += grain * (0.04 + uEnvHigh * 0.06);

    col = max(col, vec3(0.0));
    col = vec3(1.0) - exp(-col * 1.04);
    col = min(col, vec3(1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const ALCHEMY_COMMON = `
  precision highp float;
  uniform float uTime;
  uniform float uLevel;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uCentroid;
  uniform float uPhase;
  uniform float uStyle;
  uniform float uPresence;
  uniform float uFoldBias;
  uniform float uMotionBias;
  uniform float uGhostBias;
  uniform float uHueShift;
  uniform float uSpread;
  uniform float uSaturation;
  uniform vec3 uTintA;
  uniform vec3 uTintB;
  uniform vec3 uTintC;
  uniform float uBeatPhase;
  uniform float uBeatPulse;
  uniform float uTransient;
  uniform float uMacroLevel;
  uniform float uBpmNorm;
  uniform float uTonality;
  uniform float uVocal;
  uniform float uOnsetRate;
  uniform float uCrest;
  uniform float uEnvVolume;
  uniform float uEnvBass;
  uniform float uEnvMid;
  uniform float uEnvHigh;
  uniform vec2 uResolution;
  uniform sampler2D uSpectrum;
  uniform sampler2D uWaveform;
  uniform sampler2D uPrevFrame;
  uniform float uDecay;
  uniform float uFade;
  uniform float uShapeMorph;
  uniform float uShapeSeed;
  uniform float uPreset;
  uniform float uJourneyProgress;
  uniform float uJourneyChapter;
  uniform float uJourneyPortal;
  uniform float uJourneyZoom;
  uniform float uJourneyWarmth;
  uniform float uJourneyTrail;
  uniform float uJourneyChaos;
  uniform float uJourneyKaleid;
  uniform float uJourneyPresence;
  uniform float uJourneyTint;
  varying vec2 vUv;
  const float TAU = 6.2831853;
  const float PHI = 0.61803398875;

  float sampleBin(sampler2D tex, float i, float count) {
    return texture2D(tex, vec2((i + 0.5) / count, 0.5)).r;
  }

  float beatSyncStrength() {
    return clamp(uBpmNorm * 0.55 + uBeatPulse * 0.45, 0.0, 1.0);
  }

  float beatSpin(float rate) {
    float sync = beatSyncStrength();
    return uBeatPhase * TAU * rate * sync + uTime * rate * mix(0.22, 0.04, sync);
  }

  float beatDrift(float rate) {
    float sync = beatSyncStrength();
    return uBeatPhase * TAU * rate * sync + uTime * rate * mix(0.18, 0.05, sync);
  }

  float effectivePresence() {
    return clamp(max(uPresence, 0.1 + uMacroLevel * 0.1 + uTonality * 0.06), 0.0, 1.0);
  }
`;

export const ALCHEMY_FRAGMENT = ALCHEMY_COMMON + ALCHEMY_BODY;

export const ALCHEMY_BLIT_FRAGMENT = `
  precision highp float;
  uniform sampler2D uTexture;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(texture2D(uTexture, vUv).rgb, 1.0);
  }
`;
