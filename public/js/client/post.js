// Улучшенная графика: MSAA 4×, свечение (bloom) ярких эффектов, цветокоррекция и виньетка (шейдер). Включается в настройках (settings.post).
// Грузится лениво; если аддоны three.js недоступны — игра рисуется как раньше.
import * as THREE from 'three';
import { settings } from './config.js';

const GRADE = {
  uniforms: { tDiffuse: { value: null }, vig: { value: 0.32 }, sat: { value: 1.14 }, con: { value: 1.07 }, tint: { value: new THREE.Vector3(1.0, 0.985, 0.95) }, night: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'uniform sampler2D tDiffuse; uniform float vig,sat,con,night; uniform vec3 tint; varying vec2 vUv;' +
    'void main(){ vec4 c=texture2D(tDiffuse,vUv); float l=dot(c.rgb,vec3(.2126,.7152,.0722)); c.rgb=mix(vec3(l),c.rgb,sat);' +
    'c.rgb=(c.rgb-.18)*con+.18; c.rgb*=mix(tint,vec3(.92,.97,1.08),night);' +   // днём тёплый тон, ночью холодный
    'float v=smoothstep(.95,.28,length((vUv-.5)*vec2(1.15,1.))); c.rgb*=mix(1.-vig,1.,v); gl_FragColor=c; }'
};

export function createPost(G) {
  let composer = null, grade = null, lw = 0, lh = 0, pr = 1;
  (async () => {
    try {
      const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { ShaderPass }, { OutputPass }] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'), import('three/addons/postprocessing/ShaderPass.js'), import('three/addons/postprocessing/OutputPass.js')]);
      const r = G.renderer, s = r.getSize(new THREE.Vector2()); pr = r.getPixelRatio();
      const rt = new THREE.WebGLRenderTarget(Math.max(1, s.x * pr), Math.max(1, s.y * pr), { type: THREE.HalfFloatType, samples: 4 });
      const c = new EffectComposer(r, rt); c.setPixelRatio(pr); c.setSize(s.x, s.y);
      c.addPass(new RenderPass(G.scene, G.camera));
      c.addPass(new UnrealBloomPass(new THREE.Vector2(s.x, s.y), 0.3, 0.55, 0.9));
      grade = new ShaderPass(GRADE); c.addPass(grade);
      c.addPass(new OutputPass());
      lw = s.x; lh = s.y; composer = c;
    } catch (e) { console.warn('Пост-обработка недоступна, рисуем без неё:', e); }
  })();
  return {
    // true — кадр нарисован через композер, false — рисуй обычным renderer.render
    render() {
      if (!composer || !settings.post) return false;
      const s = G.renderer.getSize(new THREE.Vector2());
      if (s.x !== lw || s.y !== lh) { lw = s.x; lh = s.y; composer.setSize(s.x, s.y); }
      grade.uniforms.night.value = G.nightK || 0;
      composer.render(); return true;
    },
    dispose() { if (composer) composer.dispose(); composer = null; }
  };
}
