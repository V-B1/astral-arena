import * as THREE from 'three';
import {
  ASTEROID_SPEED, ASTEROID_RADIUS, ASTEROID_DAMAGE,
  ASTEROID_KNOCKBACK, ASTEROID_IMPACT_RADIUS, ASTEROID_WARNING_TIME,
  ARENA_SURFACE_Y
} from '../constants.js';

export class Asteroid {
  constructor(scene, targetX, targetZ) {
    this.scene = scene;
    this.isAlive = true;
    this.targetX = targetX;
    this.targetZ = targetZ;
    this.hasImpacted = false;

    // Start high above
    const startY = 40;

    // Rock mesh
    const geo = new THREE.DodecahedronGeometry(ASTEROID_RADIUS, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x887766,
      roughness: 0.9,
      emissive: 0xff4400,
      emissiveIntensity: 0.2,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(targetX, startY, targetZ);
    this.mesh.castShadow = true;
    scene.add(this.mesh);

    // Fiery glow
    this.light = new THREE.PointLight(0xff4400, 0.6, 6);
    this.mesh.add(this.light);

    // Warning shadow on ground
    const warningGeo = new THREE.CircleGeometry(ASTEROID_IMPACT_RADIUS, 32);
    const warningMat = new THREE.MeshBasicMaterial({
      color: 0xff2200,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.warning = new THREE.Mesh(warningGeo, warningMat);
    this.warning.rotation.x = -Math.PI / 2;
    this.warning.position.set(targetX, ARENA_SURFACE_Y + 0.05, targetZ);
    scene.add(this.warning);

    this.warningMat = warningMat;
    this.timeAlive = 0;
    this.fallTime = (startY - ARENA_SURFACE_Y) / ASTEROID_SPEED;
  }

  get position() {
    return this.mesh.position;
  }

  update(dt) {
    if (!this.isAlive) return;

    this.timeAlive += dt;

    // Warning grows over time
    const warningProgress = Math.min(this.timeAlive / this.fallTime, 1);
    this.warningMat.opacity = warningProgress * 0.4;

    // Fall
    this.mesh.position.y -= ASTEROID_SPEED * dt;
    this.mesh.rotation.x += dt * 3;
    this.mesh.rotation.z += dt * 2;

    // Impact check
    if (this.mesh.position.y <= ARENA_SURFACE_Y + ASTEROID_RADIUS) {
      this.hasImpacted = true;
      this.isAlive = false;
    }
  }

  getImpactData() {
    return {
      x: this.targetX,
      z: this.targetZ,
      damage: ASTEROID_DAMAGE,
      knockback: ASTEROID_KNOCKBACK,
      radius: ASTEROID_IMPACT_RADIUS,
    };
  }

  destroy() {
    this.scene.remove(this.mesh);
    this.scene.remove(this.warning);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.warning.geometry.dispose();
    this.warningMat.dispose();
  }
}
