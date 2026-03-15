import * as THREE from 'three';
import {
  SWORD_RANGE, SWORD_ARC_DEGREES,
  KNOCKBACK_BASE, KNOCKBACK_DAMAGE_SCALE,
  HIT_STOP_FRAMES, ALIEN_DAMAGE, ALIEN_ATTACK_RANGE,
  HEAVY_RANGE, GROUND_POUND_RADIUS, GROUND_POUND_DAMAGE
} from '../constants.js';

const ARC_HALF_RAD = (SWORD_ARC_DEGREES / 2) * (Math.PI / 180);

export class CombatSystem {
  constructor(particleSystem) {
    this.particles = particleSystem;
    this._cameraShake = null;
  }

  setCameraShake(callback) {
    this._cameraShake = callback;
  }

  update(players, aliens) {
    // Player sword vs other player and aliens
    for (const attacker of players) {
      if (!attacker.isAlive) continue;

      // Ground pound landing AoE
      if (attacker.groundPoundLanded) {
        attacker.groundPoundLanded = false;
        this._handleGroundPound(attacker, players, aliens);
        continue;
      }

      if (!attacker.sword.isInSwingPhase) continue;

      const range = attacker.sword.isHeavyAttack ? HEAVY_RANGE : SWORD_RANGE;

      // Check vs other players
      for (const target of players) {
        if (target === attacker || !target.isAlive || target.isInvulnerable) continue;
        if (attacker.sword.hitTargets.has(target)) continue;
        if (this._checkSwordHit(attacker, target.position, target.collisionRadius, range)) {
          this._applySwordHit(attacker, target);
        }
      }

      // Check vs aliens
      for (const alien of aliens) {
        if (!alien.isAlive) continue;
        if (attacker.sword.hitTargets.has(alien)) continue;
        if (this._checkSwordHit(attacker, alien.position, alien.collisionRadius, range)) {
          this._applySwordHitToAlien(attacker, alien);
        }
      }
    }

    // Alien attacks vs players
    for (const alien of aliens) {
      if (!alien.isAlive || !alien.isAttackFrame) continue;
      for (const player of players) {
        if (!player.isAlive || player.isInvulnerable) continue;
        const dist = alien.position.distanceTo(player.position);
        if (dist < ALIEN_ATTACK_RANGE + player.collisionRadius) {
          const dir = new THREE.Vector3()
            .subVectors(player.position, alien.position)
            .setY(0).normalize();
          player.applyDamage(ALIEN_DAMAGE);
          player.applyKnockback(dir, 3);
          player.hitStopTimer = HIT_STOP_FRAMES / 60;
          if (this.particles) {
            const hitPos = player.position.clone();
            hitPos.y += 1;
            this.particles.spawnHitSparks(hitPos, 0xff4400);
          }
          if (this._cameraShake) {
            this._cameraShake(0.2);
          }
        }
      }
    }
  }

  _handleGroundPound(attacker, players, aliens) {
    // AoE damage around landing point
    const pos = attacker.position;

    for (const target of players) {
      if (target === attacker || !target.isAlive || target.isInvulnerable) continue;
      const dx = target.position.x - pos.x;
      const dz = target.position.z - pos.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < GROUND_POUND_RADIUS) {
        const falloff = 1 - dist / GROUND_POUND_RADIUS;
        target.applyDamage(Math.round(GROUND_POUND_DAMAGE * falloff));
        const dir = new THREE.Vector3(dx, 0, dz).normalize();
        target.applyKnockback(dir, 8 * falloff);
        target.hitStopTimer = HIT_STOP_FRAMES / 60;
      }
    }

    for (const alien of aliens) {
      if (!alien.isAlive) continue;
      const dx = alien.position.x - pos.x;
      const dz = alien.position.z - pos.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < GROUND_POUND_RADIUS) {
        alien.takeDamage(GROUND_POUND_DAMAGE);
        const dir = new THREE.Vector3(dx, 0, dz).normalize();
        alien.applyKnockback(dir, 6);
      }
    }

    // Ground pound impact effect
    if (this.particles) {
      this.particles.spawnExplosion(pos.clone().setY(pos.y + 0.2), attacker.color, 25);
    }
    if (this._cameraShake) {
      this._cameraShake(0.6);
    }
    attacker.hitStopTimer = HIT_STOP_FRAMES * 2 / 60;
  }

  _checkSwordHit(attacker, targetPos, targetRadius, range) {
    const aPos = attacker.position;
    const dx = targetPos.x - aPos.x;
    const dz = targetPos.z - aPos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    if (dist > range + targetRadius) return false;

    const angleToTarget = Math.atan2(dx, dz);
    let angleDiff = angleToTarget - attacker.facingAngle;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

    return Math.abs(angleDiff) < ARC_HALF_RAD;
  }

  _applySwordHit(attacker, target) {
    attacker.sword.hitTargets.add(target);

    const damage = attacker.currentDamage;
    target.applyDamage(damage);

    // Knockback — Smash style scaling
    const dir = new THREE.Vector3()
      .subVectors(target.position, attacker.position)
      .setY(0).normalize();
    const healthFactor = 1 + (target.maxHealth - target.health) / target.maxHealth;
    const knockback = (KNOCKBACK_BASE + damage * KNOCKBACK_DAMAGE_SCALE) * healthFactor * attacker.currentKnockbackMult;
    target.applyKnockback(dir, knockback);

    // Hit-stop — longer for heavy/finisher hits
    const isFinisher = attacker.sword.isHeavyAttack || attacker.sword.comboCount >= 3;
    const stopFrames = isFinisher ? HIT_STOP_FRAMES * 3 : HIT_STOP_FRAMES;
    attacker.hitStopTimer = stopFrames / 60;
    target.hitStopTimer = stopFrames / 60;

    // Particles — directional sparks based on hit
    if (this.particles) {
      const hitPos = target.position.clone();
      hitPos.y += 1;
      // Sparks fly in hit direction
      const sparkDir = { x: dir.x, y: 0.5, z: dir.z };
      if (isFinisher) {
        this.particles.spawnExplosion(hitPos, 0xffaa44, 25);
      } else {
        this.particles.spawnHitSparks(hitPos, 0xffff88, sparkDir);
      }
    }

    // Camera shake on heavy/finisher hits
    if (isFinisher && this._cameraShake) {
      this._cameraShake(0.4);
    }
  }

  _applySwordHitToAlien(attacker, alien) {
    attacker.sword.hitTargets.add(alien);
    const damage = attacker.currentDamage;
    alien.takeDamage(damage);

    const dir = new THREE.Vector3()
      .subVectors(alien.position, attacker.position)
      .setY(0).normalize();
    alien.applyKnockback(dir, 3 * attacker.currentKnockbackMult);

    attacker.hitStopTimer = HIT_STOP_FRAMES / 60;

    if (this.particles) {
      const hitPos = alien.position.clone();
      hitPos.y += 0.5;
      this.particles.spawnHitSparks(hitPos, 0x44ff44);
    }
  }
}
