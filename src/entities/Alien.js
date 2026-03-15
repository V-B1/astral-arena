import * as THREE from 'three';
import {
  ALIEN_HEALTH, ALIEN_SPEED, ALIEN_ATTACK_RANGE,
  ALIEN_ATTACK_COOLDOWN, ALIEN_COLLISION_RADIUS,
  ARENA_RADIUS, ARENA_SURFACE_Y, KNOCKBACK_DECAY
} from '../constants.js';

const STATES = { IDLE: 0, CHASE: 1, ATTACK: 2, COOLDOWN: 3 };

export class Alien {
  constructor(scene) {
    this.scene = scene;
    this.health = ALIEN_HEALTH;
    this.isAlive = true;
    this.collisionRadius = ALIEN_COLLISION_RADIUS;
    this.state = STATES.IDLE;
    this.stateTimer = 0;
    this.isAttackFrame = false;
    this.knockbackVelocity = new THREE.Vector3();

    this.group = new THREE.Group();
    this._buildModel();
    this.group.position.set(0, ARENA_SURFACE_Y, 0);
    scene.add(this.group);
  }

  _buildModel() {
    // Body — squished green sphere
    const bodyGeo = new THREE.SphereGeometry(0.5, 8, 6);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x22cc44,
      emissive: 0x00ff44,
      emissiveIntensity: 0.3,
      metalness: 0.2,
      roughness: 0.6,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.scale.y = 0.7;
    body.position.y = 0.6;
    body.castShadow = true;
    this.group.add(body);
    this._bodyMesh = body;

    // Eyes
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), eyeMat);
      eye.position.set(side * 0.2, 0.75, 0.35);
      this.group.add(eye);
    }

    // Tentacles
    const tentMat = new THREE.MeshStandardMaterial({ color: 0x119933, roughness: 0.7 });
    this._tentacles = [];
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2;
      const tent = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.4, 6), tentMat);
      tent.position.set(Math.cos(angle) * 0.3, 0.15, Math.sin(angle) * 0.3);
      this.group.add(tent);
      this._tentacles.push({ mesh: tent, baseAngle: angle });
    }
  }

  get position() {
    return this.group.position;
  }

  takeDamage(amount) {
    this.health -= amount;
    if (this.health <= 0) {
      this.isAlive = false;
    }
  }

  applyKnockback(dir, magnitude) {
    this.knockbackVelocity.x += dir.x * magnitude;
    this.knockbackVelocity.z += dir.z * magnitude;
  }

  update(dt, players) {
    if (!this.isAlive) return;

    this.isAttackFrame = false;
    this.stateTimer += dt;

    // Apply knockback
    this.position.x += this.knockbackVelocity.x * dt;
    this.position.z += this.knockbackVelocity.z * dt;
    const decay = Math.pow(KNOCKBACK_DECAY, dt * 60);
    this.knockbackVelocity.x *= decay;
    this.knockbackVelocity.z *= decay;

    // Clamp to arena
    const dist = Math.sqrt(this.position.x ** 2 + this.position.z ** 2);
    if (dist > ARENA_RADIUS - 0.5) {
      const scale = (ARENA_RADIUS - 0.5) / dist;
      this.position.x *= scale;
      this.position.z *= scale;
    }

    // Find nearest alive player
    let nearest = null;
    let nearestDist = Infinity;
    for (const p of players) {
      if (!p.isAlive) continue;
      const d = this.position.distanceTo(p.position);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = p;
      }
    }

    // State machine
    switch (this.state) {
      case STATES.IDLE:
        if (this.stateTimer > 0.5) {
          this.state = STATES.CHASE;
          this.stateTimer = 0;
        }
        break;

      case STATES.CHASE:
        if (nearest) {
          const dir = new THREE.Vector3()
            .subVectors(nearest.position, this.position)
            .setY(0);
          if (dir.lengthSq() > 0.01) {
            dir.normalize();
            this.position.x += dir.x * ALIEN_SPEED * dt;
            this.position.z += dir.z * ALIEN_SPEED * dt;
            // Face target
            this.group.rotation.y = Math.atan2(dir.x, dir.z);
          }
          if (nearestDist < ALIEN_ATTACK_RANGE) {
            this.state = STATES.ATTACK;
            this.stateTimer = 0;
          }
        }
        break;

      case STATES.ATTACK:
        // Lunge animation
        if (this.stateTimer < 0.2) {
          this._bodyMesh.scale.z = 1 + this.stateTimer * 3;
        }
        // Deal damage at peak of attack
        if (this.stateTimer >= 0.15 && this.stateTimer < 0.15 + dt * 2) {
          this.isAttackFrame = true;
        }
        if (this.stateTimer >= 0.3) {
          this._bodyMesh.scale.z = 1;
          this.state = STATES.COOLDOWN;
          this.stateTimer = 0;
        }
        break;

      case STATES.COOLDOWN:
        if (this.stateTimer >= ALIEN_ATTACK_COOLDOWN) {
          this.state = STATES.CHASE;
          this.stateTimer = 0;
        }
        break;
    }

    // Animate tentacles
    const t = Date.now() * 0.003;
    for (const tent of this._tentacles) {
      tent.mesh.rotation.x = Math.sin(t + tent.baseAngle) * 0.3;
      tent.mesh.rotation.z = Math.cos(t + tent.baseAngle * 2) * 0.2;
    }
  }

  destroy() {
    this.scene.remove(this.group);
  }
}
