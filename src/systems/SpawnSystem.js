import * as THREE from 'three';
import { Asteroid } from '../entities/Asteroid.js';
import { Alien } from '../entities/Alien.js';
import {
  ASTEROID_SPAWN_MIN, ASTEROID_SPAWN_MAX,
  ALIEN_SPAWN_INTERVAL, ALIEN_FIRST_SPAWN, ALIEN_MAX_COUNT,
  ARENA_RADIUS, ASTEROID_IMPACT_RADIUS
} from '../constants.js';

export class SpawnSystem {
  constructor(scene, particleSystem) {
    this.scene = scene;
    this.particles = particleSystem;
    this.asteroids = [];
    this.aliens = [];
    this.gameTime = 0;
    this.nextAsteroidTime = 3;
    this.nextAlienTime = ALIEN_FIRST_SPAWN;
    this._alertCallback = null;
  }

  onAlert(cb) {
    this._alertCallback = cb;
  }

  reset() {
    for (const a of this.asteroids) a.destroy();
    for (const a of this.aliens) a.destroy();
    this.asteroids = [];
    this.aliens = [];
    this.gameTime = 0;
    this.nextAsteroidTime = 3;
    this.nextAlienTime = ALIEN_FIRST_SPAWN;
  }

  update(dt, players, cameraShake) {
    this.gameTime += dt;

    // Spawn asteroids
    if (this.gameTime >= this.nextAsteroidTime) {
      this._spawnAsteroid(players);
      // Interval decreases over time, min 1.5s
      const minInterval = Math.max(1.5, ASTEROID_SPAWN_MIN - this.gameTime * 0.02);
      const maxInterval = Math.max(2.5, ASTEROID_SPAWN_MAX - this.gameTime * 0.02);
      this.nextAsteroidTime = this.gameTime + minInterval + Math.random() * (maxInterval - minInterval);
    }

    // Spawn aliens
    const aliveAliens = this.aliens.filter(a => a.isAlive).length;
    if (this.gameTime >= this.nextAlienTime && aliveAliens < ALIEN_MAX_COUNT) {
      this._spawnAlien();
      this.nextAlienTime = this.gameTime + ALIEN_SPAWN_INTERVAL;
    }

    // Update asteroids
    for (let i = this.asteroids.length - 1; i >= 0; i--) {
      const asteroid = this.asteroids[i];
      asteroid.update(dt);

      if (asteroid.hasImpacted) {
        // Deal area damage
        const impact = asteroid.getImpactData();
        for (const player of players) {
          if (!player.isAlive) continue;
          const dx = player.position.x - impact.x;
          const dz = player.position.z - impact.z;
          const dist = Math.sqrt(dx * dx + dz * dz);
          if (dist < impact.radius) {
            const falloff = 1 - dist / impact.radius;
            player.applyDamage(Math.round(impact.damage * falloff));
            const dir = new THREE.Vector3(dx, 0, dz).normalize();
            player.applyKnockback(dir, impact.knockback * falloff);
          }
        }

        // Damage aliens too
        for (const alien of this.aliens) {
          if (!alien.isAlive) continue;
          const dx = alien.position.x - impact.x;
          const dz = alien.position.z - impact.z;
          const dist = Math.sqrt(dx * dx + dz * dz);
          if (dist < impact.radius) {
            alien.takeDamage(Math.round(ASTEROID_IMPACT_RADIUS * 5));
          }
        }

        // Effects
        if (this.particles) {
          this.particles.spawnExplosion(
            new THREE.Vector3(impact.x, ARENA_RADIUS > 0 ? 1 : 0, impact.z),
            0xff6633, 40
          );
        }
        if (cameraShake) cameraShake(0.5);

        asteroid.destroy();
        this.asteroids.splice(i, 1);
        continue;
      }

      if (!asteroid.isAlive) {
        asteroid.destroy();
        this.asteroids.splice(i, 1);
      }
    }

    // Update aliens
    for (let i = this.aliens.length - 1; i >= 0; i--) {
      const alien = this.aliens[i];
      alien.update(dt, players);

      if (!alien.isAlive) {
        if (this.particles) {
          this.particles.spawnAlienDeath(alien.position.clone().setY(alien.position.y + 0.5));
        }
        alien.destroy();
        this.aliens.splice(i, 1);
      }
    }
  }

  _spawnAsteroid(players) {
    // Target biased toward players
    let tx, tz;
    if (players.length > 0 && Math.random() < 0.6) {
      const target = players[Math.floor(Math.random() * players.length)];
      tx = target.position.x + (Math.random() - 0.5) * 5;
      tz = target.position.z + (Math.random() - 0.5) * 5;
    } else {
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * ARENA_RADIUS * 0.8;
      tx = Math.cos(angle) * r;
      tz = Math.sin(angle) * r;
    }

    this.asteroids.push(new Asteroid(this.scene, tx, tz));
    if (this._alertCallback) this._alertCallback('ASTEROID INCOMING!');
  }

  _spawnAlien() {
    const alien = new Alien(this.scene);
    this.aliens.push(alien);
    if (this.particles) {
      this.particles.spawnAlienSpawn(new THREE.Vector3(0, 1, 0));
    }
    if (this._alertCallback) this._alertCallback('ALIEN SPAWNING!');
  }
}
