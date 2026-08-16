import * as THREE from "/static/vendor/three.module.min.js";

const VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const COMMON = `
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
  uniform vec2 uResolution;
  uniform sampler2D uSpectrum;
  uniform sampler2D uWaveform;
  varying vec2 vUv;
  const float TAU = 6.2831853;
  const float PHI = 0.61803398875;

  float sampleBin(sampler2D tex, float i, float count) {
    return texture2D(tex, vec2((i + 0.5) / count, 0.5)).r;
  }

  vec3 palette(float t) {
    float drive = t * mix(1.0, 1.45, uStyle) + uTintC.x * 0.35;
    vec3 base = 0.52 + 0.48 * cos(TAU * (vec3(0.0, 0.33, 0.67) + drive + uTintC * 1.6));
    vec3 rich = uTintA + uTintB * cos(TAU * (vec3(0.72, 1.02, 1.28) * t + uTintC * 2.6));
    return mix(base, rich, clamp(uSaturation * 1.08, 0.55, 1.0));
  }

  vec2 kaleid(vec2 p, float folds) {
    float a = atan(p.y, p.x);
    float r = length(p);
    float slice = TAU / max(3.0, folds);
    a = abs(mod(a + slice * 0.5, slice) - slice * 0.5);
    return vec2(cos(a), sin(a)) * r;
  }

  float specAvg(float start, float end) {
    float sum = 0.0;
    float n = end - start;
    for (float i = start; i < end; i += 1.0) sum += sampleBin(uSpectrum, i, 96.0);
    return sum / max(1.0, n);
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

  vec3 finishColor(vec3 col, vec2 uv) {
    col = min(col, vec3(1.35));
    col *= 1.0 + uCrest * uTransient * 0.12 + uBeatPulse * 0.05;
    col = col / (col + vec3(0.78));
    col = pow(max(col, vec3(0.0)), vec3(0.94));
    col += vec3(0.022, 0.024, 0.028) * (0.2 + effectivePresence() * 0.35);
    float r = length(uv);
    col *= 1.0 - smoothstep(0.55, 1.42, r) * mix(0.18, 0.28, 1.0 - uLevel);
    col += palette(uHueShift + uVocal * 0.12) * exp(-r * 9.0) * uVocal * (0.035 + uLevel * 0.045);
    return min(col, vec3(1.0));
  }
`;

export const SHADER_IDS = [
  "bars",
  "harmonic",
  "kaleidoscope",
  "sdf",
  "flow",
];

const FRAGMENTS = {
  bars: COMMON + `
    void main() {
      vec2 uv = vUv;
      float aspect = uResolution.x / uResolution.y;
      vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
      vec3 col = vec3(0.01, 0.016, 0.008);

      float wfPos = clamp(uv.x, 0.0, 1.0) * 31.0;
      float i0 = floor(wfPos);
      float frac = wfPos - i0;
      float w0 = sampleBin(uWaveform, i0, 32.0);
      float w1 = sampleBin(uWaveform, min(i0 + 1.0, 31.0), 32.0);
      float wf = mix(w0, w1, frac);
      float scopeY = wf * 0.24 * (0.4 + uLevel * 0.65);
      float scope = exp(-abs(p.y - scopeY) * 90.0);
      float scopeGlow = exp(-abs(p.y - scopeY) * 32.0) * 0.3;
      vec3 scopeCol = mix(vec3(0.2, 0.92, 0.38), vec3(0.98, 1.0, 0.42), uLevel);
      col += scopeCol * scope * (0.6 + uLevel * 0.5);
      col += scopeCol * scopeGlow * 0.22;
      col += scopeCol * exp(-abs(p.y + scopeY * 0.35) * 55.0) * 0.06;

      float barZone = 0.36;
      if (uv.y < barZone) {
        float bars = 64.0;
        float idx = floor(uv.x * bars);
        float bin = sampleBin(uSpectrum, idx * (96.0 / bars), 96.0);
        float barH = bin * barZone * 0.94 * (0.45 + uLevel * 0.55);
        if (uv.y < barH) {
          float t = uv.y / max(barH, 0.001);
          vec3 low = vec3(0.06, 0.38, 0.1);
          vec3 mid = vec3(0.35, 0.95, 0.28);
          vec3 high = vec3(1.0, 1.0, 0.38);
          vec3 barCol = t < 0.55 ? mix(low, mid, t / 0.55) : mix(mid, high, (t - 0.55) / 0.45);
          col = max(col, barCol * (0.7 + bin * 0.4));
        }
        if (fract(uv.x * bars) < 0.035) col *= 0.55;
      }

      float grid = smoothstep(0.002, 0.0, abs(p.y)) + smoothstep(0.002, 0.0, abs(p.x) - aspect * 0.5);
      col += vec3(0.04, 0.12, 0.05) * grid * 0.15;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
  harmonic: COMMON + `
    float angularHarmonics(float angle, float time) {
      float sum = 0.0; float weight = 0.0;
      for (float i = 0.0; i < 48.0; i += 1.0) {
        float bin = sampleBin(uSpectrum, i, 48.0) * uPresence;
        float harmonic = i * 0.38 + 1.0;
        float phase = i * PHI * TAU + time * (0.12 + harmonic * 0.018) + uPhase * TAU;
        sum += bin * sin(harmonic * angle + phase);
        weight += bin;
      }
      return weight < 0.035 ? 0.0 : (sum / weight) * smoothstep(0.035, 0.18, weight);
    }
    float radialHarmonics(float radius, float time) {
      float sum = 0.0; float weight = 0.0;
      for (float i = 0.0; i < 32.0; i += 1.0) {
        float wave = sampleBin(uWaveform, i, 32.0) * uPresence;
        float harmonic = i * 0.22 + 1.0;
        sum += wave * cos(harmonic * radius * 5.5 - i * PHI * 1.618 - time * 0.09);
        weight += abs(wave);
      }
      return weight < 0.035 ? 0.0 : (sum / weight) * smoothstep(0.035, 0.18, weight);
    }
    void main() {
      vec2 uv = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
      float presence = effectivePresence();
      float beatSync = mix(0.15, 1.0, uBeatPulse);
      float motion = mix(0.08, 1.35, uStyle) * (0.12 + presence * 0.88) * (0.25 + uMotionBias * 0.75 + uOnsetRate * 0.15) * beatSync;
      float drift = beatDrift(0.08 + uCentroid * 0.04) * motion;
      uv += vec2(sin(drift) * 0.06 * uStyle * uMid, sin(drift * PHI + 1.2) * 0.06 * uStyle * uMid) * presence;
      float spin = beatSpin(mix(0.08, 0.35, uStyle) * (0.35 + uTreble * 0.5) * presence) * beatSync;
      mat2 rot = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
      uv = rot * uv;
      float folds = mix(3.0, 3.0 + uFoldBias * 10.0, presence) + floor(uBass * 4.0 * uStyle * presence + uBeatPulse * 0.5);
      vec2 p = kaleid(uv, max(3.0, folds));
      float r = length(p); float a = atan(p.y, p.x);
      float angular = angularHarmonics(a, beatDrift(0.12) * motion);
      float radial = radialHarmonics(r, beatDrift(0.1) * motion);
      float tunnel = fract(r * (2.5 + uStyle * 4.0) * presence - uBeatPhase * 2.0 - uTime * 0.03);
      float field = angular * 0.6 + radial * 0.35;
      float interference = sin(field * TAU + r * 8.0 * presence - beatDrift(0.2));
      float lineEdge = mix(0.68, 0.98, uTonality * 0.55 + uStyle * 0.45);
      float lines = smoothstep(lineEdge - 0.08, lineEdge, 0.5 + 0.5 * interference) * presence;
      float ring = smoothstep(0.02, 0.0, abs(tunnel - 0.5) - 0.06) * uLevel * presence;
      float intensity = lines + ring + exp(-r * 12.0) * (uLevel + uVocal * 0.25);
      intensity *= 0.5 + uLevel * 0.5 + uTransient * 0.3 + uBeatPulse * 0.2 + uCrest * 0.12;
      float hue = uHueShift + a * 0.3 + r * 0.2 + uBeatPhase * 0.2 + uVocal * 0.08;
      vec3 col = palette(hue) * intensity;
      col += palette(hue + 0.27 + uTreble * 0.12) * lines * uGhostBias * 0.32;
      col *= 0.48 + uLevel * 0.58;
      gl_FragColor = vec4(finishColor(col, uv), 1.0);
    }
  `,
  flow: COMMON + `
    float noise(vec2 p) {
      return sin(p.x * 1.7) * sin(p.y * 1.3);
    }
    void main() {
      vec2 uv = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
      float presence = effectivePresence();
      float bassDrive = specAvg(0.0, 12.0);
      float trebleDrive = specAvg(60.0, 96.0);
      float flowSpeed = 0.02 * (1.0 + bassDrive) * (1.0 + uMotionBias + uOnsetRate * 0.35);
      float t = beatDrift(0.25 + uMotionBias * 0.35);
      for (float i = 0.0; i < 5.0; i += 1.0) {
        vec2 flow = vec2(
          noise(uv * (2.0 + i) + t),
          noise(uv * (2.0 + i) + vec2(5.2, 1.3) - t)
        );
        flow *= flowSpeed * (1.0 - i * 0.08);
        uv += flow;
      }
      float field = 0.0;
      for (float i = 0.0; i < 24.0; i += 1.0) {
        field += sampleBin(uSpectrum, i, 24.0) * sin(uv.x * (i + 1.0) * 3.0 + uv.y * (i + 0.5) * 2.0 + beatDrift(0.35));
      }
      field = field / 24.0;
      float intensity = smoothstep(-0.18, mix(0.6, 0.82, uTonality), field) * (0.32 + uLevel * 0.75 + presence * 0.12);
      float hue = uHueShift + length(uv) * 0.4 + trebleDrive * 0.3 + uBeatPhase * 0.2 + uVocal * 0.06;
      vec3 col = palette(hue) * intensity;
      col += palette(hue + 0.5) * uGhostBias * (0.32 + uOnsetRate * 0.15);
      col *= 0.48 + presence * 0.52;
      gl_FragColor = vec4(finishColor(col, uv), 1.0);
    }
  `,
  kaleidoscope: COMMON + `
    void main() {
      vec2 uv = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
      float presence = effectivePresence();
      float folds = 3.0 + floor(uFoldBias * 12.0 + uBeatPulse * 2.0);
      float spin = beatSpin(0.35 * uMotionBias + uOnsetRate * 0.12);
      mat2 rot = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
      uv = rot * uv;
      vec2 p = kaleid(uv, folds);
      float r = length(p); float a = atan(p.y, p.x);
      float pattern = 0.0;
      for (float i = 0.0; i < 40.0; i += 1.0) {
        pattern += sampleBin(uSpectrum, i, 40.0) * sin(a * (i * 0.5 + 2.0) + r * 12.0 - beatDrift(0.5));
      }
      pattern /= 40.0;
      float edge = mix(0.5, 0.95, uTonality * 0.6 + uStyle * 0.4);
      float lines = smoothstep(edge - 0.08, edge, 0.5 + pattern * 0.5) * presence;
      float hue = uHueShift + a / TAU + r * 0.5 + uBeatPhase * 0.25 + uVocal * 0.07;
      vec3 col = palette(hue) * lines * (0.42 + uLevel * 0.68);
      col += palette(hue + 0.33) * uBeatPulse * 0.28 * lines;
      col += palette(hue + 0.15) * lines * uGhostBias * 0.22;
      gl_FragColor = vec4(finishColor(col, uv), 1.0);
    }
  `,
  sdf: COMMON + `
    float sdSphere(vec3 p, float r) { return length(p) - r; }
    float smin(float a, float b, float k) {
      float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
      return mix(b, a, h) - k * h * (1.0 - h);
    }
    void main() {
      vec2 uv = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
      vec3 ro = vec3(0.0, 0.0, -3.0);
      vec3 rd = normalize(vec3(uv, 1.5));
      float t = 0.0; float d = 0.0;
      vec3 col = vec3(0.0);
      float drift = beatDrift(0.45);
      for (int i = 0; i < 48; i++) {
        vec3 p = ro + rd * t;
        float bassR = 0.3 + uBass * 0.4 + uBeatPulse * 0.15;
        float midR = 0.15 + uMid * 0.25 + uTonality * 0.08;
        float d1 = sdSphere(p - vec3(sin(drift) * 0.5, cos(drift * 0.8) * 0.3, 0.0), bassR);
        float d2 = sdSphere(p - vec3(cos(drift * 1.2) * 0.6, sin(drift * 0.9) * 0.4, 0.5), midR);
        float d3 = sdSphere(p - vec3(0.0, 0.0, sin(uBeatPhase * TAU) * 0.3), 0.1 + uTreble * 0.2);
        d = smin(d1, smin(d2, d3, 0.3), 0.3);
        if (d < 0.001) break;
        t += d;
        if (t > 8.0) break;
      }
      if (t < 8.0) {
        float hue = uHueShift + t * 0.08 + uBeatPhase * 0.2 + uVocal * 0.05;
        col = palette(hue) * (1.0 - t * 0.07) * (0.55 + uLevel * 0.65 + uCrest * 0.12);
        col += palette(hue + 0.35) * uTransient * 0.28;
      } else {
        col = palette(uHueShift) * 0.025 * (0.45 + effectivePresence());
      }
      gl_FragColor = vec4(finishColor(col, uv), 1.0);
    }
  `,
};

export function createBaseUniforms(spectrumTexture, waveformTexture) {
  return {
    uTime: { value: 0 },
    uLevel: { value: 0 },
    uBass: { value: 0 },
    uMid: { value: 0 },
    uTreble: { value: 0 },
    uCentroid: { value: 0.5 },
    uPhase: { value: 0 },
    uStyle: { value: 0.25 },
    uPresence: { value: 0.35 },
    uFoldBias: { value: 0.25 },
    uMotionBias: { value: 0.2 },
    uGhostBias: { value: 0.06 },
    uHueShift: { value: 0.5 },
    uSpread: { value: 0.2 },
    uSaturation: { value: 0.88 },
    uTintA: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
    uTintB: { value: new THREE.Vector3(0.3, 0.3, 0.3) },
    uTintC: { value: new THREE.Vector3(0.0, 0.15, 0.3) },
    uBeatPhase: { value: 0 },
    uBeatPulse: { value: 0 },
    uTransient: { value: 0 },
    uMacroLevel: { value: 0 },
    uBpmNorm: { value: 0 },
    uTonality: { value: 0 },
    uVocal: { value: 0 },
    uOnsetRate: { value: 0 },
    uCrest: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uSpectrum: { value: spectrumTexture },
    uWaveform: { value: waveformTexture },
  };
}

export function createShaderScenes(renderer, spectrumTexture, waveformTexture) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scenes = {};

  for (const id of SHADER_IDS) {
    const scene = new THREE.Scene();
    const uniforms = createBaseUniforms(spectrumTexture, waveformTexture);
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAGMENTS[id],
    });
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    scenes[id] = { scene, camera, uniforms, material };
  }

  return { scenes, camera, setResolution(w, h) {
    for (const id of SHADER_IDS) {
      scenes[id].uniforms.uResolution.value.set(w, h);
    }
  }};
}

export function applyAudioUniforms(uniforms, audio, smoothVisual, time) {
  uniforms.uTime.value = time;
  uniforms.uLevel.value = audio.level;
  uniforms.uBass.value = audio.features.bass;
  uniforms.uMid.value = audio.features.mid;
  uniforms.uTreble.value = audio.features.treble;
  uniforms.uCentroid.value = audio.features.centroid;
  uniforms.uPhase.value = audio.phase;
  uniforms.uStyle.value = audio.style;
  uniforms.uPresence.value = audio.presence;
  uniforms.uFoldBias.value = smoothVisual.folds;
  uniforms.uMotionBias.value = smoothVisual.motion;
  uniforms.uGhostBias.value = smoothVisual.ghost;
  uniforms.uHueShift.value = smoothVisual.hue;
  uniforms.uSpread.value = audio.spread;
  uniforms.uSaturation.value = audio.saturation;
  uniforms.uTintA.value.set(smoothVisual.tintA.r, smoothVisual.tintA.g, smoothVisual.tintA.b);
  uniforms.uTintB.value.set(smoothVisual.tintB.r, smoothVisual.tintB.g, smoothVisual.tintB.b);
  uniforms.uTintC.value.set(smoothVisual.tintC.r, smoothVisual.tintC.g, smoothVisual.tintC.b);
  uniforms.uBeatPhase.value = audio.beatPhase;
  uniforms.uBeatPulse.value = audio.beatPulse;
  uniforms.uTransient.value = audio.transient;
  uniforms.uMacroLevel.value = audio.macroLevel;
  uniforms.uBpmNorm.value = audio.bpmNorm;
  uniforms.uTonality.value = audio.tonality;
  uniforms.uVocal.value = audio.vocal;
  uniforms.uOnsetRate.value = audio.onsetRate;
  uniforms.uCrest.value = audio.crest;
}
