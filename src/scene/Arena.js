import * as THREE from 'three';
import { ARENA_RADIUS, ARENA_HEIGHT } from '../constants.js';

export function createArena(scene) {
  // Platform
  const platformGeo = new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, ARENA_HEIGHT, 64);
  const platformMat = new THREE.MeshStandardMaterial({
    color: 0x334455,
    metalness: 0.7,
    roughness: 0.3,
  });
  const platform = new THREE.Mesh(platformGeo, platformMat);
  platform.position.y = 0;
  platform.receiveShadow = true;
  scene.add(platform);

  // Glowing edge ring
  const ringGeo = new THREE.TorusGeometry(ARENA_RADIUS, 0.12, 8, 64);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x003366,
    emissive: 0x00aaff,
    emissiveIntensity: 0.5,
    metalness: 0.5,
    roughness: 0.3,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = ARENA_HEIGHT / 2 + 0.05;
  scene.add(ring);

  return {
    platform,
    ring,
    update(time) {
      // Pulse the edge ring
      ringMat.emissiveIntensity = 0.4 + 0.3 * Math.sin(time * 2);
    }
  };
}
