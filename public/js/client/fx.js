// Визуальные эффекты способностей (частицы, кольца, вспышки). Только картинка, на игру не влияют.
import * as THREE from 'three';

export function createFx(scene) {
  const list = [];
  const rnd = Math.random;
  // Общие геометрии (раньше каждая частица/кольцо создавала свою → тысячи аллокаций и сборки мусора = фризы); не освобождаются при удалении эффекта
  const GEO = { part: new THREE.SphereGeometry(0.07, 6, 6), ring: new THREE.RingGeometry(0.88, 1, 48), wave: new THREE.CircleGeometry(1, 40) };
  const shared = new Set(Object.values(GEO));
  const add = (obj, life, update) => { scene.add(obj); list.push({ obj, life, t: 0, update }); };

  function ringFx(pos, r0, r1, color, life, y = 0.06) {
    const m = new THREE.Mesh(GEO.ring,
      new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(pos.x, y, pos.z);
    add(m, life, (k) => { const r = r0 + (r1 - r0) * k; m.scale.set(r, r, r); m.material.opacity = 1 - k; });
  }
  function burstFx(pos, color, n = 10, speed = 3, life = 0.45) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(GEO.part, new THREE.MeshBasicMaterial({ color, transparent: true }));
      m.position.copy(pos);
      const v = new THREE.Vector3(rnd() - 0.5, rnd() * 0.8, rnd() - 0.5).normalize().multiplyScalar(speed * (0.4 + rnd()));
      add(m, life, (k, dt) => { m.position.addScaledVector(v, dt); v.y -= 6 * dt; m.material.opacity = 1 - k; });
    }
  }
  function fireFx(origin, dir, range, angleDeg) {
    for (let i = 0; i < 46; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.16 + rnd() * 0.12, 6, 6),
        new THREE.MeshBasicMaterial({ color: rnd() < 0.5 ? 0xff7a1a : 0xffc233, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      const ang = (rnd() - 0.5) * 2 * THREE.MathUtils.degToRad(angleDeg) * 0.8;
      const d = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
      const spd = range / 0.5 * (0.6 + rnd() * 0.5);
      m.position.copy(origin).addScaledVector(dir, 0.6);
      m.position.y = 1.2;
      const delay = rnd() * 0.15;
      add(m, 0.55 + delay, (k, dt, t) => {
        if (t < delay) { m.visible = false; return; }
        m.visible = true; m.position.addScaledVector(d, spd * dt);
        const s = 0.6 + k * 1.8; m.scale.set(s, s, s); m.material.opacity = 0.85 * (1 - k);
      });
    }
  }
  function flashFx(pos, color, intensity, life) {
    const l = new THREE.PointLight(color, intensity, 9);
    l.position.set(pos.x, 1.3, pos.z);
    add(l, life, (k) => { l.intensity = intensity * (1 - k); });
  }
  function waveFx(pos, color, life, r1) {
    const m = new THREE.Mesh(GEO.wave,
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.set(pos.x, 0.05, pos.z);
    add(m, life, (k) => { const r = 0.3 + (r1 - 0.3) * (1 - Math.pow(1 - k, 3)); m.scale.set(r, r, r); m.material.opacity = 0.35 * (1 - k); });
  }
  function markerFx(p) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x55ff77, transparent: true, depthWrite: false });
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.12), mat);
      bar.rotation.set(-Math.PI / 2, 0, a);
      g.add(bar);
    }
    g.position.set(p.x, 0.05, p.z);
    add(g, 0.8, (k) => { mat.opacity = 1 - k; const s = 1.2 - k * 0.4; g.scale.set(s, 1, s); });
  }
  function update(dt) {
    for (let i = list.length - 1; i >= 0; i--) {
      const f = list[i]; f.t += dt;
      const k = Math.min(1, f.t / f.life);
      f.update(k, dt, f.t);
      if (f.t >= f.life) { scene.remove(f.obj); f.obj.traverse(o => { o.geometry && !shared.has(o.geometry) && o.geometry.dispose(); o.material && o.material.dispose(); }); list.splice(i, 1); }
    }
  }
  // Летящий заряд (белый магический шарик крипа-мага): from → to за dur секунд, на попадании — маленькая вспышка
  function projectileFx(from, to, color = 0xffffff, dur = 0.25, size = 0.16, onHit) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 10), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(size * 2.2, 10, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.add(halo); m.position.copy(from);
    let hit = false;
    add(m, dur, (k) => { m.position.lerpVectors(from, to, k); if (k > 0.95 && !hit) { hit = true; if (onHit) onHit(); } });
  }
  // Лёгкая вспышка выстрела (башня): расширяющийся светящийся шар + пара искр
  function muzzleFx(pos, color = 0xffd060, size = 0.7) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 12), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(pos);
    add(m, 0.22, (k) => { const s = size * (0.35 + 0.9 * k); m.scale.set(s, s, s); m.material.opacity = 0.85 * (1 - k); });
    burstFx(pos, color, 6, 2.2, 0.28);
  }
  return { ringFx, burstFx, fireFx, flashFx, waveFx, markerFx, projectileFx, muzzleFx, add, update };
}
