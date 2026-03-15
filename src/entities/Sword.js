import * as THREE from 'three';
import {
  SWORD_WINDUP, SWORD_SWING, SWORD_RECOVERY, SWORD_COOLDOWN,
  COMBO_WINDOW, MAX_COMBO, HEAVY_CHARGE_TIME
} from '../constants.js';

const PHASES = { IDLE: 0, WINDUP: 1, SWING: 2, RECOVERY: 3, COOLDOWN: 4, HEAVY_CHARGE: 5, HEAVY_SWING: 6 };

// Easing helpers
function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeOutQuart(t) { return 1 - Math.pow(1 - t, 4); }
function easeInQuad(t) { return t * t; }
function easeOutBack(t) { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }

// Per-combo-hit animation data: [windupRot, swingEndRot] as {x, y, z}
const COMBO_ANIMS = [
  // Hit 1: Right horizontal slash — wind up right, sweep left
  {
    windup: { x: -0.2, y: Math.PI * 0.55, z: 0.3 },
    swing:  { x: 0.1, y: -Math.PI * 0.5, z: -0.15 },
  },
  // Hit 2: Left upward diagonal — wind up low-left, sweep up-right
  {
    windup: { x: 0.4, y: -Math.PI * 0.45, z: -0.25 },
    swing:  { x: -0.5, y: Math.PI * 0.55, z: 0.2 },
  },
  // Hit 3: Overhead slam — raise high, slam down
  {
    windup: { x: -Math.PI * 0.65, y: 0.0, z: 0 },
    swing:  { x: Math.PI * 0.35, y: 0.0, z: 0 },
  },
];

const HEAVY_ANIM = {
  windup: { x: -0.3, y: Math.PI * 0.75, z: 0.2 },
  swing:  { x: 0.3, y: -Math.PI * 0.85, z: -0.1 },
};

// Guard stance rotation (idle pose — sword held in front)
const GUARD_ROT = { x: -0.4, y: 0.3, z: 0 };

// Trail ribbon config
const TRAIL_SEGMENTS = 16;
const TRAIL_LIFETIME = 0.12; // seconds each segment lives

export class Sword {
  constructor(playerColor) {
    this.group = new THREE.Group();
    this.playerColor = playerColor;

    // Energy blade — glowing flat blade with beveled edges
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.04, 0);
    bladeShape.lineTo(-0.03, 1.6);
    bladeShape.lineTo(0, 1.75);  // pointed tip
    bladeShape.lineTo(0.03, 1.6);
    bladeShape.lineTo(0.04, 0);
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.02, bevelEnabled: true, bevelThickness: 0.01,
      bevelSize: 0.01, bevelSegments: 1
    });
    bladeGeo.rotateX(Math.PI / 2);
    bladeGeo.translate(0, 0, 0.1);

    this._bladeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: playerColor,
      emissiveIntensity: 0.8,
      metalness: 0.2,
      roughness: 0.15,
      transparent: true,
      opacity: 0.92,
    });
    const blade = new THREE.Mesh(bladeGeo, this._bladeMat);
    blade.castShadow = true;
    this.group.add(blade);
    this._blade = blade;

    // Inner glow core — thinner, brighter
    const coreGeo = new THREE.BoxGeometry(0.02, 0.02, 1.6);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.z = 0.9;
    this.group.add(core);
    this._coreMat = coreMat;

    // Blade outer glow
    const glowGeo = new THREE.BoxGeometry(0.18, 0.18, 1.85);
    const glowMat = new THREE.MeshBasicMaterial({
      color: playerColor,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.position.z = 0.95;
    this.group.add(glow);
    this._glowMat = glowMat;
    this._glowMesh = glow;

    // Guard — angular sci-fi cross guard
    const guardGeo = new THREE.BoxGeometry(0.55, 0.1, 0.08);
    const guardMat = new THREE.MeshStandardMaterial({
      color: 0x444455,
      metalness: 0.9,
      roughness: 0.2,
      emissive: playerColor,
      emissiveIntensity: 0.3,
    });
    const guard = new THREE.Mesh(guardGeo, guardMat);
    guard.position.z = 0.08;
    this.group.add(guard);

    // Guard wing tips
    for (const side of [-1, 1]) {
      const wingGeo = new THREE.BoxGeometry(0.06, 0.06, 0.12);
      const wing = new THREE.Mesh(wingGeo, guardMat);
      wing.position.set(side * 0.3, 0, 0.14);
      wing.rotation.z = side * 0.4;
      this.group.add(wing);
    }

    // Handle
    const handleGeo = new THREE.CylinderGeometry(0.04, 0.035, 0.35, 8);
    const handleMat = new THREE.MeshStandardMaterial({
      color: 0x222233,
      metalness: 0.8,
      roughness: 0.3,
    });
    const handle = new THREE.Mesh(handleGeo, handleMat);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = -0.1;
    this.group.add(handle);

    // Pommel
    const pommelGeo = new THREE.SphereGeometry(0.05, 6, 6);
    const pommel = new THREE.Mesh(pommelGeo, guardMat);
    pommel.position.z = -0.28;
    this.group.add(pommel);

    // Blade tip light
    this._tipLight = new THREE.PointLight(playerColor, 0.5, 4);
    this._tipLight.position.z = 1.9;
    this.group.add(this._tipLight);

    // === Ribbon trail ===
    this._trailPoints = []; // world-space positions of blade tip
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      this._trailPoints.push({
        tipPos: new THREE.Vector3(),
        basePos: new THREE.Vector3(),
        age: 999
      });
    }
    this._trail = this._createRibbonTrail(playerColor);

    // State
    this.phase = PHASES.IDLE;
    this.timer = 0;
    this.hitTargets = new Set();
    this.comboCount = 0;
    this.comboTimer = 0;
    this.queuedAttack = false;
    this.heavyChargeTime = 0;
    this.isHeavyAttack = false;

    // Animation state exposed for Player body animation
    this.swingProgress = 0;   // 0-1 during swing
    this.windupProgress = 0;  // 0-1 during windup
    this.currentAnim = null;  // current combo anim data
    this._chargeGlow = 0;
  }

  _createRibbonTrail(color) {
    const vertexCount = TRAIL_SEGMENTS * 2;
    const indexCount = (TRAIL_SEGMENTS - 1) * 6;

    const positions = new Float32Array(vertexCount * 3);
    const alphas = new Float32Array(vertexCount);
    const indices = new Uint16Array(indexCount);

    // Build triangle strip indices
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const idx = i * 6;
      const v = i * 2;
      indices[idx]     = v;
      indices[idx + 1] = v + 1;
      indices[idx + 2] = v + 2;
      indices[idx + 3] = v + 1;
      indices[idx + 4] = v + 3;
      indices[idx + 5] = v + 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(color) },
      },
      vertexShader: `
        attribute float alpha;
        varying float vAlpha;
        void main() {
          vAlpha = alpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(uColor + vec3(0.3), vAlpha * 0.7);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this._trailGeo = geo;
    this._trailMat = mat;
    return mesh;
  }

  get isAttacking() {
    return this.phase !== PHASES.IDLE;
  }

  get isInSwingPhase() {
    return this.phase === PHASES.SWING || this.phase === PHASES.HEAVY_SWING;
  }

  get canAttack() {
    return this.phase === PHASES.IDLE || (this.phase === PHASES.RECOVERY && this.comboCount < MAX_COMBO);
  }

  get isCharging() {
    return this.phase === PHASES.HEAVY_CHARGE;
  }

  startAttack() {
    if (this.phase === PHASES.RECOVERY && this.comboCount < MAX_COMBO) {
      this.queuedAttack = true;
      return;
    }
    if (this.phase !== PHASES.IDLE) return;
    this._beginSwing();
  }

  startHeavyAttack() {
    if (this.phase !== PHASES.IDLE) return;
    this.phase = PHASES.HEAVY_CHARGE;
    this.timer = 0;
    this.heavyChargeTime = 0;
    this.hitTargets.clear();
    this.isHeavyAttack = true;
    this.currentAnim = HEAVY_ANIM;
  }

  releaseHeavy() {
    if (this.phase !== PHASES.HEAVY_CHARGE) return;
    this.phase = PHASES.HEAVY_SWING;
    this.timer = 0;
  }

  _beginSwing() {
    this.phase = PHASES.WINDUP;
    this.timer = 0;
    this.hitTargets.clear();
    this.comboCount++;
    this.isHeavyAttack = false;
    this.queuedAttack = false;
    // Pick animation for this combo hit
    this.currentAnim = COMBO_ANIMS[(this.comboCount - 1) % COMBO_ANIMS.length];
  }

  _lerpRot(from, to, t) {
    this.group.rotation.x = THREE.MathUtils.lerp(from.x, to.x, t);
    this.group.rotation.y = THREE.MathUtils.lerp(from.y, to.y, t);
    this.group.rotation.z = THREE.MathUtils.lerp(from.z, to.z, t);
  }

  update(dt) {
    // Combo window timer
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
      }
    }

    // Blade pulse effect
    const pulse = 0.7 + 0.3 * Math.sin(Date.now() * 0.008);
    const chargeBoost = this._chargeGlow;
    this._bladeMat.emissiveIntensity = pulse + chargeBoost;
    this._glowMat.opacity = 0.12 + 0.1 * pulse + chargeBoost * 0.3;
    this._coreMat.opacity = 0.4 + 0.2 * pulse + chargeBoost * 0.4;
    this._tipLight.intensity = 0.3 + 0.2 * pulse + chargeBoost;

    // Glow mesh scales up during charge
    const glowScale = 1 + chargeBoost * 0.5;
    this._glowMesh.scale.set(glowScale, glowScale, 1 + chargeBoost * 0.2);

    this.swingProgress = 0;
    this.windupProgress = 0;

    if (this.phase === PHASES.IDLE) {
      // Guard stance: sword held angled forward
      this.group.rotation.x = GUARD_ROT.x;
      this.group.rotation.y = GUARD_ROT.y;
      this.group.rotation.z = GUARD_ROT.z;
      this._chargeGlow = Math.max(0, this._chargeGlow - dt * 4);
      this._updateTrail(dt, false);
      return;
    }

    this.timer += dt;
    const anim = this.currentAnim || COMBO_ANIMS[0];

    switch (this.phase) {
      case PHASES.WINDUP: {
        const t = Math.min(this.timer / SWORD_WINDUP, 1);
        const eased = easeInQuad(t);
        this.windupProgress = t;
        this._lerpRot(GUARD_ROT, anim.windup, eased);

        // Blade glows brighter as windup completes
        this._bladeMat.emissiveIntensity = pulse + t * 0.4;

        if (this.timer >= SWORD_WINDUP) {
          this.phase = PHASES.SWING;
          this.timer = 0;
        }
        this._updateTrail(dt, false);
        break;
      }

      case PHASES.SWING: {
        const t = Math.min(this.timer / SWORD_SWING, 1);
        const eased = easeOutBack(Math.min(t * 1.1, 1)); // overshoot for snappy feel
        this.swingProgress = t;
        this._lerpRot(anim.windup, anim.swing, eased);

        // Flash the blade bright white at start of swing
        const flash = Math.max(0, 1 - t * 4);
        this._bladeMat.emissiveIntensity = pulse + flash * 2;
        this._coreMat.opacity = 0.6 + flash * 0.4;

        this._updateTrail(dt, true);

        if (this.timer >= SWORD_SWING) {
          this.phase = PHASES.RECOVERY;
          this.timer = 0;
        }
        break;
      }

      case PHASES.RECOVERY: {
        const t = Math.min(this.timer / SWORD_RECOVERY, 1);
        const eased = easeOutCubic(t);
        this._lerpRot(anim.swing, GUARD_ROT, eased);

        // Check for queued combo
        if (this.queuedAttack && t > 0.25) {
          this._beginSwing();
          break;
        }
        if (this.timer >= SWORD_RECOVERY) {
          this.phase = PHASES.COOLDOWN;
          this.timer = 0;
          this.comboTimer = COMBO_WINDOW;
        }
        this._updateTrail(dt, false);
        break;
      }

      case PHASES.COOLDOWN: {
        // Lerp toward guard stance
        this.group.rotation.x += (GUARD_ROT.x - this.group.rotation.x) * 0.15;
        this.group.rotation.y += (GUARD_ROT.y - this.group.rotation.y) * 0.15;
        this.group.rotation.z += (GUARD_ROT.z - this.group.rotation.z) * 0.15;
        if (this.timer >= SWORD_COOLDOWN) {
          this.phase = PHASES.IDLE;
          this.timer = 0;
        }
        this._updateTrail(dt, false);
        break;
      }

      case PHASES.HEAVY_CHARGE: {
        this.heavyChargeTime += dt;
        const chargeT = Math.min(this.heavyChargeTime / HEAVY_CHARGE_TIME, 1);
        const eased = easeOutCubic(chargeT);
        this._lerpRot(GUARD_ROT, anim.windup, eased);
        this.windupProgress = chargeT;

        // Charge glow builds up
        this._chargeGlow = chargeT * 2;

        // Blade vibrates during charge
        const shake = chargeT * 0.04;
        this.group.rotation.x += (Math.random() - 0.5) * shake;
        this.group.rotation.z += (Math.random() - 0.5) * shake;

        // Scale blade
        this._blade.scale.set(1 + chargeT * 0.15, 1 + chargeT * 0.15, 1 + chargeT * 0.25);

        this._updateTrail(dt, false);
        break;
      }

      case PHASES.HEAVY_SWING: {
        const t = Math.min(this.timer / 0.22, 1);
        const eased = easeOutQuart(t);
        this.swingProgress = t;
        this._lerpRot(anim.windup, anim.swing, eased);

        // Massive flash
        const flash = Math.max(0, 1 - t * 3);
        this._bladeMat.emissiveIntensity = pulse + flash * 3;
        this._chargeGlow = (1 - t) * 2;
        this._blade.scale.set(
          1 + (1 - t) * 0.15,
          1 + (1 - t) * 0.15,
          1 + (1 - t) * 0.25
        );

        this._updateTrail(dt, true);

        if (this.timer >= 0.22) {
          this._blade.scale.set(1, 1, 1);
          this._chargeGlow = 0;
          this.phase = PHASES.COOLDOWN;
          this.timer = 0;
          this.comboCount = 0;
          this.isHeavyAttack = false;
        }
        break;
      }
    }
  }

  _updateTrail(dt, emitting) {
    // Shift all points forward (age them)
    for (let i = TRAIL_SEGMENTS - 1; i > 0; i--) {
      const dst = this._trailPoints[i];
      const src = this._trailPoints[i - 1];
      dst.tipPos.copy(src.tipPos);
      dst.basePos.copy(src.basePos);
      dst.age = src.age + dt;
    }

    if (emitting) {
      // Get blade tip and base world positions
      const tipLocal = new THREE.Vector3(0, 0, 1.85);
      const baseLocal = new THREE.Vector3(0, 0, 0.15);
      const tipWorld = tipLocal.clone();
      const baseWorld = baseLocal.clone();
      this.group.localToWorld(tipWorld);
      this.group.localToWorld(baseWorld);

      this._trailPoints[0].tipPos.copy(tipWorld);
      this._trailPoints[0].basePos.copy(baseWorld);
      this._trailPoints[0].age = 0;
    } else {
      this._trailPoints[0].age += dt;
    }

    // Update trail geometry
    const posAttr = this._trailGeo.getAttribute('position');
    const alphaAttr = this._trailGeo.getAttribute('alpha');

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const pt = this._trailPoints[i];
      const v = i * 2;
      const alpha = Math.max(0, 1 - pt.age / TRAIL_LIFETIME);

      posAttr.setXYZ(v, pt.tipPos.x, pt.tipPos.y, pt.tipPos.z);
      posAttr.setXYZ(v + 1, pt.basePos.x, pt.basePos.y, pt.basePos.z);
      alphaAttr.setX(v, alpha);
      alphaAttr.setX(v + 1, alpha * 0.5);
    }

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    this._trail.visible = emitting || this._trailPoints.some(p => p.age < TRAIL_LIFETIME);
  }
}
