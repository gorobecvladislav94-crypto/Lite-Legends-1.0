// Красный след за героем на время активки (active.trail в data.js). Только картинка: две ленты (по земле и вертикальная) + искры.
import * as THREE from 'three';
import { getItem } from '../shared/data.js';

const MAXN = 32, LIFE = 0.75;
const VS = 'attribute float a; attribute float u; varying float vA; varying float vU; void main(){ vA=a; vU=u; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
const FS = 'varying float vA; varying float vU; void main(){ float e=1.-abs(vU*2.-1.); vec3 hot=vec3(1.9,0.35,0.08), cold=vec3(0.75,0.02,0.03); gl_FragColor=vec4(mix(cold,hot,vA*vA), vA*smoothstep(0.,.55,e)); }';

// Есть ли у героя сейчас бафф от активки со следом (itemBuff = { id: {end,dur} })
export const trailActive = (itemBuff, t) => { for (const id in (itemBuff || {})) { const d = getItem(id); if (d && d.active && d.active.trail && t < itemBuff[id].end) return true; } return false; };

export function createTrail(scene) {
  const samples = [];   // { x, z, t } от старых к новым
  let was = false, spark = 0;
  const mk = () => {
    const g = new THREE.BufferGeometry(), n = MAXN * 2;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('a', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('u', new THREE.BufferAttribute(new Float32Array(n), 1));
    const idx = []; for (let i = 0; i < MAXN - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.frustumCulled = false; m.visible = false; scene.add(m); return m;
  };
  const ground = mk(), wall = mk();
  function fill(mesh, pts, vertical) {
    const g = mesh.geometry, pos = g.attributes.position, A = g.attributes.a, U = g.attributes.u, n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[Math.min(n - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      let dx = q.x - o.x, dz = q.z - o.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const w = 0.12 + 0.5 * p.a, k = i * 2;
      if (vertical) { const h = 0.1 + 0.75 * p.a; pos.setXYZ(k, p.x, 0.95 - h, p.z); pos.setXYZ(k + 1, p.x, 0.95 + h, p.z); }
      else { pos.setXYZ(k, p.x - dz * w, 0.1, p.z + dx * w); pos.setXYZ(k + 1, p.x + dz * w, 0.1, p.z - dx * w); }
      A.setX(k, p.a); A.setX(k + 1, p.a); U.setX(k, 0); U.setX(k + 1, 1);
    }
    pos.needsUpdate = A.needsUpdate = U.needsUpdate = true;
    g.setDrawRange(0, Math.max(0, n - 1) * 6);
  }
  return {
    // pos — позиция героя, on — активка идёт, show — виден ли герой (туман), fx — G.fx для вспышки и искр
    update(dt, pos, on, show, fx) {
      const now = performance.now() / 1000;
      if (on && !was && show && fx) { fx.ringFx(pos, 0.4, 3.2, 0xff2a10, 0.55, 0.1); fx.burstFx(new THREE.Vector3(pos.x, 0.6, pos.z), 0xff3a1a, 14, 4, 0.5); }
      was = on;
      if (on) { const l = samples[samples.length - 1]; if (!l || Math.hypot(pos.x - l.x, pos.z - l.z) > 0.15) samples.push({ x: pos.x, z: pos.z, t: now }); }
      while (samples.length && (now - samples[0].t > LIFE || samples.length > MAXN - 1)) samples.shift();
      if (!show || samples.length < 1 || (!on && samples.length < 2)) { ground.visible = wall.visible = false; return; }
      const pts = samples.map(s => ({ x: s.x, z: s.z, a: Math.pow(Math.max(0, 1 - (now - s.t) / LIFE), 1.3) }));
      if (on) pts.push({ x: pos.x, z: pos.z, a: 1 });
      if (pts.length < 2) { ground.visible = wall.visible = false; return; }
      fill(ground, pts, false); fill(wall, pts, true); ground.visible = wall.visible = true;
      if (on && fx && (spark -= dt) <= 0) { spark = 0.06; fx.burstFx(new THREE.Vector3(pos.x, 0.5 + Math.random() * 0.8, pos.z), 0xff4020, 2, 1.4, 0.45); }
    },
    dispose() { for (const m of [ground, wall]) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); } }
  };
}
