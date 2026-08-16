import * as THREE from "/static/vendor/three.module.min.js";
import {
  ALCHEMY_FRAGMENT,
  ALCHEMY_BLIT_FRAGMENT,
} from "/static/modes/alchemy.shader.js";
import { createBaseUniforms, applyAudioUniforms } from "/static/modes/shaders.js";

const VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export function createAlchemySystem(renderer, spectrumTexture, waveformTexture) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const plane = new THREE.PlaneGeometry(2, 2);

  const uniforms = {
    ...createBaseUniforms(spectrumTexture, waveformTexture),
    uPrevFrame: { value: null },
    uDecay: { value: 0.986 },
    uEnvVolume: { value: 0 },
    uEnvBass: { value: 0 },
    uEnvMid: { value: 0 },
    uEnvHigh: { value: 0 },
    uFade: { value: 0.0015 },
    uShapeMorph: { value: 0 },
    uShapeSeed: { value: 0 },
    uPreset: { value: 0 },
    uJourneyProgress: { value: 0 },
    uJourneyChapter: { value: 0 },
    uJourneyPortal: { value: 0 },
    uJourneyZoom: { value: 1 },
    uJourneyWarmth: { value: 0 },
    uJourneyTrail: { value: 0.93 },
    uJourneyChaos: { value: 0.3 },
    uJourneyKaleid: { value: 0.2 },
    uJourneyPresence: { value: 0.7 },
    uJourneyTint: { value: 0 },
  };

  const feedbackMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: ALCHEMY_FRAGMENT,
  });

  if (renderer.debug) {
    renderer.debug.checkShaderErrors = true;
  }

  const blitMaterial = new THREE.ShaderMaterial({
    uniforms: { uTexture: { value: null } },
    vertexShader: VERT,
    fragmentShader: ALCHEMY_BLIT_FRAGMENT,
  });

  const feedbackScene = new THREE.Scene();
  feedbackScene.add(new THREE.Mesh(plane, feedbackMaterial));

  const blitScene = new THREE.Scene();
  blitScene.add(new THREE.Mesh(plane, blitMaterial));

  let width = 1;
  let height = 1;
  let rtA = null;
  let rtB = null;
  let ping = false;

  function makeTarget(w, h) {
    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
  }

  function setSize(w, h) {
    width = Math.max(1, Math.floor(w));
    height = Math.max(1, Math.floor(h));
    rtA?.dispose();
    rtB?.dispose();
    rtA = makeTarget(width, height);
    rtB = makeTarget(width, height);
    uniforms.uResolution.value.set(width, height);
    ping = false;
    clear();
  }

  function clear() {
    if (!rtA || !rtB) return;
    const prevTarget = renderer.getRenderTarget();
    const bg = new THREE.Color(0x000000);
    renderer.setRenderTarget(rtA);
    renderer.setClearColor(bg, 1);
    renderer.clear();
    renderer.setRenderTarget(rtB);
    renderer.clear();
    renderer.setRenderTarget(prevTarget);
  }

  function render(audio, smoothVisual, time) {
    if (!rtA || !rtB) return;

    applyAudioUniforms(uniforms, audio, smoothVisual, time);
    uniforms.uEnvVolume.value = audio.envVolume ?? audio.level;
    uniforms.uEnvBass.value = audio.envBass ?? audio.features?.bass ?? 0;
    uniforms.uEnvMid.value = audio.envMid ?? audio.features?.mid ?? 0;
    uniforms.uEnvHigh.value = audio.envHigh ?? audio.features?.treble ?? 0;

    const journey = audio.journey ?? {};
    const trail = journey.trail ?? 0.986;
    const level = audio.envVolume ?? audio.level;
    uniforms.uDecay.value = Math.min(0.988, 0.977 + level * 0.008);
    uniforms.uFade.value = 0.002 + level * 0.00065;
    uniforms.uShapeMorph.value = audio.alchemyMorph ?? 0;
    uniforms.uShapeSeed.value = audio.alchemySeed ?? 0;
    uniforms.uPreset.value = audio.alchemyPreset ?? 0;
    uniforms.uJourneyProgress.value = journey.progress ?? 0;
    uniforms.uJourneyChapter.value = journey.chapter ?? 0;
    uniforms.uJourneyPortal.value = journey.portal ?? 0;
    uniforms.uJourneyZoom.value = journey.zoom ?? 1;
    uniforms.uJourneyWarmth.value = journey.warmth ?? 0;
    uniforms.uJourneyTrail.value = trail;
    uniforms.uJourneyChaos.value = journey.chaos ?? 0.3;
    uniforms.uJourneyKaleid.value = journey.kaleid ?? 0.2;
    uniforms.uJourneyPresence.value = journey.presence ?? 0.7;
    uniforms.uJourneyTint.value = journey.tintShift ?? 0;

    const read = ping ? rtB : rtA;
    const write = ping ? rtA : rtB;
    uniforms.uPrevFrame.value = read.texture;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(write);
    renderer.render(feedbackScene, camera);
    renderer.setRenderTarget(prevTarget);

    blitMaterial.uniforms.uTexture.value = write.texture;
    renderer.render(blitScene, camera);

    ping = !ping;
  }

  function dispose() {
    rtA?.dispose();
    rtB?.dispose();
    feedbackMaterial.dispose();
    blitMaterial.dispose();
    plane.dispose();
  }

  return {
    setSize,
    clear,
    render,
    dispose,
    get width() { return width; },
    get height() { return height; },
  };
}
