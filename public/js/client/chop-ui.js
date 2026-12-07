// Активка-«топор» (active.chop, логика — match.js startChop/tickChop): мигающий хитбокс вокруг выбранного дерева, щепки при ударах, дерево исчезает, когда срублено.
import * as THREE from 'three';

export function createChopUi(G) {
  const marks = new Map(), hidden = new Set();
  const hide = ti => {
    if (hidden.has(ti)) return; hidden.add(ti);
    const o = G.obstacles && G.obstacles[ti]; if (!o) return;
    o.cut = true; o.r = 0;
    if (G.nav && G.nav.refresh) G.nav.refresh();
    if (G.world && G.world.scenery) G.world.scenery.hideTree(o);
  };
  const drop = ti => { const m = marks.get(ti); if (m) { G.scene.remove(m); m.geometry.dispose(); m.material.dispose(); marks.delete(ti); } };
  const chips = (x, z, n) => { if (G.fx) G.fx.burstFx(new THREE.Vector3(x, 1, z), 0x9a6a38, n, 2.5, 0.45); };
  return {
    onEvent(e) {
      if (e.e === 'chopsel') {   // выбранное дерево: рамка-хитбокс мигает, пока герой идёт и рубит
        drop(e.ti); const s = e.s || 1, w = 2.4 * s * 0.78 + 0.6, h = 3.6 * s * 0.78 + 0.6;
        const m = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, w)), new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
        m.position.set(e.x, h / 2, e.z); m.renderOrder = 999; G.scene.add(m); marks.set(e.ti, m);
      } else if (e.e === 'chophit') chips(e.x, e.z, 5);
      else if (e.e === 'chopdone') { drop(e.ti); hide(e.ti); chips(e.x, e.z, 18); }
      else if (e.e === 'chopcancel') drop(e.ti);
    },
    sync(cut) { for (const ti of cut) hide(ti); },   // срубленные деревья из снимка (в т.ч. срубленные до входа в матч)
    update() { const on = Math.floor(performance.now() / 160) % 2 === 0; marks.forEach(m => { m.visible = on; }); }
  };
}
