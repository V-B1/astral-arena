import * as THREE from 'three';

export function createScene() {
  const scene = new THREE.Scene();

  // Camera — elevated three-quarter view
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, 18, 22);
  camera.lookAt(0, 0, 0);

  // Ambient — low blue-purple for space mood
  scene.add(new THREE.AmbientLight(0x222244, 0.3));

  // Directional — warm sun, casts shadows
  const sunLight = new THREE.DirectionalLight(0xffeedd, 1.2);
  sunLight.position.set(10, 20, 10);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -15;
  sunLight.shadow.camera.right = 15;
  sunLight.shadow.camera.top = 15;
  sunLight.shadow.camera.bottom = -15;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 50;
  scene.add(sunLight);

  // Point light — blue glow at arena center
  const centerLight = new THREE.PointLight(0x4488ff, 0.8, 30);
  centerLight.position.set(0, 2, 0);
  scene.add(centerLight);

  // Hemisphere — subtle fill
  scene.add(new THREE.HemisphereLight(0x4444aa, 0x222222, 0.4));

  return { scene, camera };
}
