// Атмосфера: днём тёплые пылинки/пыльца в луче солнца, ночью мерцающие светлячки вокруг камеры. Только картинка.
import * as THREE from 'three';

export function createAmbient(G) {
  const N = 320, R = 34;
  const pos = new Float32Array(N * 3), ph = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 2 * R; pos[i * 3 + 1] = 0.3 + Math.random() * 7; pos[i * 3 + 2] = (Math.random() - 0.5) * 2 * R; ph[i] = Math.random() * 6.28; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const cv = document.createElement('canvas'); cv.width = cv.height = 32; const x = cv.getContext('2d');
  const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
  const mat = new THREE.PointsMaterial({ size: 0.16, map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffe9b8, opacity: 0.5, sizeAttenuation: true, fog: false });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; G.scene.add(pts);
  const day = new THREE.Color(0xffe9b8), night = new THREE.Color(0xb8ff8a);
  let t = 0;
  return {
    update(dt, center) {
      t += dt; const k = G.nightK || 0, a = g.attributes.position;
      for (let i = 0; i < N; i++) {
        let px = a.getX(i), py = a.getY(i), pz = a.getZ(i);
        px += Math.sin(t * 0.3 + ph[i]) * dt * (0.25 + k * 0.5); pz += Math.cos(t * 0.27 + ph[i]) * dt * (0.25 + k * 0.5); py += Math.sin(t * 0.5 + ph[i] * 2) * dt * 0.25;
        if (px - center.x > R) px -= 2 * R; else if (px - center.x < -R) px += 2 * R;   // частицы «ездят» вместе с героем
        if (pz - center.z > R) pz -= 2 * R; else if (pz - center.z < -R) pz += 2 * R;
        a.setXYZ(i, px, Math.min(7.5, Math.max(0.3, py)), pz);
      }
      a.needsUpdate = true;
      mat.color.copy(day).lerp(night, k);
      mat.size = 0.15 + 0.1 * k; mat.opacity = (0.32 + 0.5 * k) * (0.8 + 0.2 * Math.sin(t * (2 + 3 * k)));   // ночью мерцают
    },
    dispose() { G.scene.remove(pts); g.dispose(); mat.map.dispose(); mat.dispose(); }
  };
}
