// Мишень на клиенте: состояние приходит от сервера (см. net.js), здесь — только анимация звёздочек оглушения.
import * as THREE from 'three';
import { DUMMY_RADIUS } from '../shared/constants.js';
import { nowSec } from './util.js';

export function createDummyState() {
  return {
    name: 'Мишень', pos: new THREE.Vector3(0, 0, 0), radius: DUMMY_RADIUS,
    maxHp: 100000, hp: 100000, armor: 0, mr: 0, stunEnd: 0, stunDur: 0, debuffs: [],
    events: [], total: 0, last: 0
  };
}

export function createDummyCtl(G) {
  return {
    update() {
      const d = G.dummy, t = nowSec(), { stars } = G.world;
      const stunned = d.stunEnd > t;
      stars.visible = stunned && G.dummySeen;
      if (stunned) stars.children.forEach((s, i) => {
        const a = t * 4 + (i * Math.PI * 2) / 3;
        s.position.set(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5); s.rotation.y = t * 3;
      });
    }
  };
}
