import * as THREE from 'three';

class ParticleEmitter {
  constructor(scene, count, color, life, speed, size = 0.15, options = {}) {
    this.particles = [];
    this.maxLife = life;

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    const mat = new THREE.PointsMaterial({
      size,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      sizeAttenuation: true,
      depthWrite: false,
      blending: options.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    const c = new THREE.Color(color);
    const bright = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.4);

    for (let i = 0; i < count; i++) {
      const dir = options.direction
        ? new THREE.Vector3(
            options.direction.x + (Math.random() - 0.5) * (options.spread || 1),
            options.direction.y + Math.random() * (options.spread || 1) * 0.5,
            options.direction.z + (Math.random() - 0.5) * (options.spread || 1)
          ).normalize().multiplyScalar(speed * (0.5 + Math.random()))
        : new THREE.Vector3(
            (Math.random() - 0.5) * speed * 2,
            Math.random() * speed * (options.upBias || 1),
            (Math.random() - 0.5) * speed * 2
          );

      const gravity = options.gravity !== undefined ? options.gravity : 5;
      const particleSize = size * (0.6 + Math.random() * 0.8);

      this.particles.push({
        vel: dir,
        life: life * (0.5 + Math.random() * 0.5),
        idx: i,
        gravity,
        initSize: particleSize,
        drag: options.drag || 0,
      });

      // Vary color between bright and base
      const blend = Math.random();
      const col = bright.clone().lerp(c, blend);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
      sizes[i] = particleSize;
    }

    this.posAttr = geo.getAttribute('position');
    this.sizeAttr = geo.getAttribute('size');
    this.geo = geo;
    this.mat = mat;
    this.scene = scene;
    this.dead = false;
  }

  init(origin) {
    for (const p of this.particles) {
      this.posAttr.setXYZ(p.idx, origin.x, origin.y, origin.z);
    }
    this.posAttr.needsUpdate = true;
  }

  update(dt) {
    let allDead = true;
    for (const p of this.particles) {
      if (p.life <= 0) {
        this.sizeAttr.setX(p.idx, 0);
        continue;
      }
      allDead = false;
      p.life -= dt;

      // Apply drag
      if (p.drag > 0) {
        const dragMult = Math.max(0, 1 - p.drag * dt);
        p.vel.x *= dragMult;
        p.vel.z *= dragMult;
      }

      const x = this.posAttr.getX(p.idx) + p.vel.x * dt;
      const y = this.posAttr.getY(p.idx) + p.vel.y * dt - p.gravity * dt;
      const z = this.posAttr.getZ(p.idx) + p.vel.z * dt;
      this.posAttr.setXYZ(p.idx, x, y, z);

      // Size shrinks over life
      const lifeRatio = Math.max(0, p.life / this.maxLife);
      this.sizeAttr.setX(p.idx, p.initSize * lifeRatio);
    }
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.mat.opacity = Math.max(0, this.particles[0]?.life / this.maxLife || 0);

    if (allDead) {
      this.dead = true;
      this.scene.remove(this.points);
      this.geo.dispose();
      this.mat.dispose();
    }
  }
}

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.emitters = [];
  }

  spawnHitSparks(position, color = 0xffff88, direction = null) {
    // Bright directional sparks
    const e = new ParticleEmitter(this.scene, 20, color, 0.35, 8, 0.1, {
      direction: direction || { x: 0, y: 1, z: 0 },
      spread: 1.5,
      gravity: 6,
      additive: true,
    });
    e.init(position);
    this.emitters.push(e);

    // Lingering embers
    const e2 = new ParticleEmitter(this.scene, 8, color, 0.6, 3, 0.06, {
      gravity: 2,
      upBias: 1.5,
      drag: 3,
      additive: true,
    });
    e2.init(position);
    this.emitters.push(e2);
  }

  spawnSlashTrail(position, color) {
    // Quick burst of particles along the slash
    const e = new ParticleEmitter(this.scene, 12, color, 0.2, 4, 0.08, {
      gravity: 0,
      drag: 8,
      additive: true,
    });
    e.init(position);
    this.emitters.push(e);
  }

  spawnExplosion(position, color = 0xff8844, count = 30) {
    // Main burst
    const e = new ParticleEmitter(this.scene, count, color, 0.7, 12, 0.2, {
      upBias: 1.2,
      gravity: 8,
      additive: true,
    });
    e.init(position);
    this.emitters.push(e);

    // Bright core flash
    const e2 = new ParticleEmitter(this.scene, 8, 0xffffff, 0.15, 2, 0.35, {
      gravity: 0,
      drag: 10,
      additive: true,
    });
    e2.init(position);
    this.emitters.push(e2);

    // Smoke-like debris
    const e3 = new ParticleEmitter(this.scene, 10, 0x666666, 1.0, 4, 0.25, {
      upBias: 2,
      gravity: 1,
      drag: 3,
    });
    e3.init(position);
    this.emitters.push(e3);
  }

  spawnAlienDeath(position) {
    const e = new ParticleEmitter(this.scene, 25, 0x44ff44, 0.6, 10, 0.18, {
      upBias: 1.5,
      gravity: 6,
      additive: true,
    });
    e.init(position);
    this.emitters.push(e);
  }

  spawnAlienSpawn(position) {
    const e = new ParticleEmitter(this.scene, 15, 0x00ff44, 1.0, 3, 0.15, {
      gravity: 1,
      upBias: 2,
      additive: true,
    });
    e.init(position);
    this.emitters.push(e);
  }

  spawnPlayerDeath(position, color) {
    // Big dramatic death explosion
    const e = new ParticleEmitter(this.scene, 35, color, 1.0, 14, 0.2, {
      upBias: 1.3,
      gravity: 6,
      additive: true,
    });
    e.init(position);
    this.emitters.push(e);

    // White flash
    const e2 = new ParticleEmitter(this.scene, 12, 0xffffff, 0.3, 5, 0.3, {
      gravity: 0,
      drag: 8,
      additive: true,
    });
    e2.init(position);
    this.emitters.push(e2);
  }

  update(dt) {
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      this.emitters[i].update(dt);
      if (this.emitters[i].dead) {
        this.emitters.splice(i, 1);
      }
    }
  }
}
