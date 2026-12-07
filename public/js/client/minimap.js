// Миникарта: цветная, клик переносит камеру.
import * as THREE from 'three';
import { ARENA } from '../shared/constants.js';
import { $ } from './util.js';
import { drawMapCanvas } from './mapworld.js';

export function createMinimap(G) {
  const mini = $('g-minicv'), mctx = mini.getContext('2d'), MS = mini.width;
  const HALF = G.map ? G.map.half : ARENA;
  const mpx = v => (v + HALF) / (HALF * 2) * MS;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const miniBg = document.createElement('canvas'); miniBg.width = miniBg.height = MS;
  if (G.map) { // матч: миникарта = нарисованная карта (без отступов)
    const full = drawMapCanvas(G.map, 1024), pad = 20 / (G.map.half * 2 + 40) * full.width;
    miniBg.getContext('2d').drawImage(full, pad, pad, full.width - pad * 2, full.height - pad * 2, 0, 0, MS, MS);
  } else (() => {
    const c = miniBg.getContext('2d');
    const gr = c.createRadialGradient(MS / 2, MS / 2, 10, MS / 2, MS / 2, MS * 0.72);
    gr.addColorStop(0, '#6fae55'); gr.addColorStop(1, '#2f5c2f'); c.fillStyle = gr; c.fillRect(0, 0, MS, MS);
    c.fillStyle = 'rgba(230,205,130,.28)'; c.beginPath(); c.arc(MS / 2, MS / 2, MS * 0.14, 0, 7); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1;
    for (let i = 1; i < 8; i++) { const p = i * MS / 8; c.beginPath(); c.moveTo(p, 0); c.lineTo(p, MS); c.moveTo(0, p); c.lineTo(MS, p); c.stroke(); }
    for (const o of G.obstacles) {
      if (o.dummy) continue;
      c.beginPath(); c.fillStyle = o.kind === 'rock' ? '#9aa0a8' : o.kind === 'fence' ? (o.side === 'dark' ? '#5a565e' : '#d8d4c8') : '#1c5226';
      c.arc(mpx(o.x), mpx(o.z), Math.max(2, o.r * MS / (HALF * 2) * 1.7), 0, 7); c.fill();
      c.strokeStyle = 'rgba(0,0,0,.45)'; c.stroke();
    }
  })();
  const go = e => {
    const r = mini.getBoundingClientRect();
    G.cam.focusAt(((e.clientX - r.left) / r.width) * HALF * 2 - HALF, ((e.clientY - r.top) / r.height) * HALF * 2 - HALF);
  };
  mini.addEventListener('pointerdown', e => { if (e.button === 0) { mini.setPointerCapture(e.pointerId); go(e); } });
  mini.addEventListener('pointermove', e => { if (e.buttons & 1) go(e); });
  mini.addEventListener('contextmenu', e => e.preventDefault());

  function draw() {
    const { camera, hero, dummy } = G;
    mctx.drawImage(miniBg, 0, 0);
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
      ray.setFromCamera(ndc.set(a, b), camera); const p = new THREE.Vector3();
      return ray.ray.intersectPlane(plane, p) ? p : null;
    });
    if (pts.every(Boolean)) {
      mctx.strokeStyle = '#ffffff'; mctx.lineWidth = 2; mctx.beginPath();
      pts.forEach((p, i) => { const x = THREE.MathUtils.clamp(mpx(p.x), 0, MS), y = THREE.MathUtils.clamp(mpx(p.z), 0, MS); i ? mctx.lineTo(x, y) : mctx.moveTo(x, y); });
      mctx.closePath(); mctx.stroke();
    }
    if (G.dummySeen) { mctx.fillStyle = '#ff3b2f'; mctx.strokeStyle = '#000'; mctx.lineWidth = 1.5; mctx.beginPath(); mctx.arc(mpx(dummy.pos.x), mpx(dummy.pos.z), 6, 0, 7); mctx.fill(); mctx.stroke(); }
    if (G.buildings) for (const u of G.buildings.minimapList()) { mctx.fillStyle = u.team === 'light' ? '#4dff7a' : '#ff5a4d'; mctx.strokeStyle = '#000'; mctx.lineWidth = 1; const sz = u.big ? 10 : 7; mctx.fillRect(mpx(u.x) - sz / 2, mpx(u.z) - sz / 2, sz, sz); mctx.strokeRect(mpx(u.x) - sz / 2, mpx(u.z) - sz / 2, sz, sz); }
    if (G.creeps) for (const u of G.creeps.minimapList()) { mctx.fillStyle = u.team === 'light' ? '#4dff7a' : '#ff5a4d'; mctx.beginPath(); mctx.arc(mpx(u.x), mpx(u.z), 2, 0, 7); mctx.fill(); }
    if (G.remotes) for (const u of G.remotes.minimapList()) { mctx.fillStyle = u.team === 'light' ? '#4dff7a' : '#ff5a4d'; mctx.strokeStyle = '#000'; mctx.lineWidth = 1.5; mctx.beginPath(); mctx.arc(mpx(u.x), mpx(u.z), 5, 0, 7); mctx.fill(); mctx.stroke(); }
    mctx.fillStyle = '#4dff7a'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 2; mctx.beginPath(); mctx.arc(mpx(hero.pos.x), mpx(hero.pos.z), 6, 0, 7); mctx.fill(); mctx.stroke();
  }
  return { draw };
}
