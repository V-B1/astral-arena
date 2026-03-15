import * as THREE from 'three';
import { Sword } from './Sword.js';
import {
  PLAYER_HEALTH, PLAYER_SPEED, PLAYER_SPEED_ATTACKING,
  PLAYER_COLLISION_RADIUS, ARENA_RADIUS, ARENA_SURFACE_Y,
  GRAVITY, FALL_DEATH_Y, TEETER_DISTANCE, INVULNERABILITY_TIME,
  KNOCKBACK_DECAY, JUMP_FORCE, MAX_JUMPS, AIR_CONTROL, FLINCH_DURATION,
  DASH_SPEED, DASH_DURATION, DASH_COOLDOWN, DASH_IFRAMES,
  PLAYER_ACCELERATION, PLAYER_FRICTION,
  SWORD_DAMAGE, SWORD_DAMAGE_2, SWORD_DAMAGE_3,
  HEAVY_DAMAGE, HEAVY_KNOCKBACK_MULT,
  AIR_ATTACK_DAMAGE, GROUND_POUND_DAMAGE, GROUND_POUND_SPEED, GROUND_POUND_RADIUS
} from '../constants.js';
import { input } from '../core/InputManager.js';

export class Player {
  constructor(playerIndex, keys, colorHex) {
    this.index = playerIndex;
    this.keys = keys;
    this.color = colorHex;
    this.collisionRadius = PLAYER_COLLISION_RADIUS;
    this.inputSource = input; // default: keyboard. Can be swapped to AI virtual input

    // State
    this.health = PLAYER_HEALTH;
    this.maxHealth = PLAYER_HEALTH;
    this.isAlive = true;
    this.moveVelocity = new THREE.Vector3();
    this.knockbackVelocity = new THREE.Vector3();
    this.verticalVelocity = 0;
    this.facingAngle = 0;
    this.isGrounded = true;
    this.isTeetering = false;
    this.invulnTimer = 0;
    this.hitStopTimer = 0;

    // Jump
    this.jumpsRemaining = MAX_JUMPS;
    this.jumpCoyoteTime = 0; // grace period after leaving edge

    // Dash
    this.isDashing = false;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashDirection = new THREE.Vector3();

    // Ground pound
    this.isGroundPounding = false;
    this.groundPoundLanded = false;

    // Animation state
    this._walkCycle = 0;
    this._idleBob = 0;
    this._landSquash = 0;

    // Flinch / hit reaction state
    this._flinchTimer = 0;
    this._flinchIntensity = 0;
    this._flinchDirection = 1;
    this._hitFlashTimer = 0;

    // Build mesh
    this.group = new THREE.Group();
    this._parts = {};
    this._buildSciFiModel(colorHex);

    // Store original colors for hit flash (after _buildSciFiModel creates _bodyMat)
    this._originalColor = new THREE.Color(colorHex);
    this._originalEmissive = new THREE.Color(colorHex);

    // Sword — energy blade
    this.sword = new Sword(colorHex);
    this.sword.group.position.set(0, -0.85, 0.1);
    this._parts.rightArm.add(this.sword.group);
    // Trail will be added to scene (world space) by Game
    this._swordTrail = this.sword._trail;
  }

  _buildSciFiModel(color) {
    const armorColor = color;
    const darkArmor = new THREE.Color(color).multiplyScalar(0.3).getHex();
    const visorColor = 0xffffff;

    const armorMat = new THREE.MeshStandardMaterial({
      color: armorColor,
      metalness: 0.7,
      roughness: 0.25,
      emissive: armorColor,
      emissiveIntensity: 0.1,
    });
    this._bodyMat = armorMat;

    const darkMat = new THREE.MeshStandardMaterial({
      color: darkArmor,
      metalness: 0.8,
      roughness: 0.3,
    });

    const underMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a2e,
      metalness: 0.4,
      roughness: 0.6,
    });

    // === TORSO — armored chest plate ===
    const torso = new THREE.Group();
    // Main chest
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.55), armorMat);
    chest.castShadow = true;
    torso.add(chest);
    // Chest plate detail — center ridge
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.8, 0.58), darkMat);
    torso.add(ridge);
    // Collar/neck guard
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.15, 0.45), armorMat);
    collar.position.y = 0.55;
    torso.add(collar);
    torso.position.y = 1.2;
    this.group.add(torso);
    this._parts.torso = torso;

    // === HELMET — sci-fi with visor ===
    const helmet = new THREE.Group();
    // Base helmet
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), armorMat);
    head.scale.set(1, 1.1, 1);
    head.castShadow = true;
    helmet.add(head);
    // Visor — glowing strip
    const visorGeo = new THREE.BoxGeometry(0.5, 0.1, 0.35);
    const visorMat = new THREE.MeshStandardMaterial({
      color: visorColor,
      emissive: armorColor,
      emissiveIntensity: 1.2,
      metalness: 0.1,
      roughness: 0.1,
      transparent: true,
      opacity: 0.85,
    });
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 0.02, 0.2);
    helmet.add(visor);
    this._visorMat = visorMat;
    // Helmet crest
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.5), armorMat);
    crest.position.set(0, 0.28, -0.05);
    helmet.add(crest);
    helmet.position.y = 2.0;
    this.group.add(helmet);
    this._parts.helmet = helmet;

    // === SHOULDER PADS ===
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2),
        armorMat
      );
      shoulder.rotation.z = side * 0.3;
      shoulder.position.set(side * 0.55, 1.6, 0);
      shoulder.castShadow = true;
      this.group.add(shoulder);
    }

    // === ARMS ===
    // Left arm (static)
    const leftArm = new THREE.Group();
    const lUpper = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.2), underMat);
    lUpper.position.y = -0.25;
    leftArm.add(lUpper);
    const lForearm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.45, 0.22), armorMat);
    lForearm.position.y = -0.6;
    lForearm.castShadow = true;
    leftArm.add(lForearm);
    // Gauntlet glow strip
    const lGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.08, 0.24),
      new THREE.MeshStandardMaterial({ color: armorColor, emissive: armorColor, emissiveIntensity: 0.6 })
    );
    lGlow.position.y = -0.45;
    leftArm.add(lGlow);
    leftArm.position.set(-0.6, 1.45, 0);
    this.group.add(leftArm);
    this._parts.leftArm = leftArm;

    // Right arm (sword arm — pivots)
    const rightArm = new THREE.Group();
    const rUpper = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.2), underMat);
    rUpper.position.y = -0.25;
    rightArm.add(rUpper);
    const rForearm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.45, 0.22), armorMat);
    rForearm.position.y = -0.6;
    rForearm.castShadow = true;
    rightArm.add(rForearm);
    const rGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.08, 0.24),
      new THREE.MeshStandardMaterial({ color: armorColor, emissive: armorColor, emissiveIntensity: 0.6 })
    );
    rGlow.position.y = -0.45;
    rightArm.add(rGlow);
    rightArm.position.set(0.6, 1.45, 0);
    this.group.add(rightArm);
    this._parts.rightArm = rightArm;

    // === LEGS ===
    for (const [side, name] of [[-1, 'leftLeg'], [1, 'rightLeg']]) {
      const leg = new THREE.Group();
      // Thigh
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.45, 0.25), underMat);
      thigh.position.y = -0.22;
      leg.add(thigh);
      // Shin (armored)
      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.45, 0.27), armorMat);
      shin.position.y = -0.6;
      shin.castShadow = true;
      leg.add(shin);
      // Boot
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.15, 0.35), darkMat);
      boot.position.set(0, -0.85, 0.04);
      leg.add(boot);
      // Knee pad glow
      const kneePad = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.1, 0.3),
        new THREE.MeshStandardMaterial({ color: armorColor, emissive: armorColor, emissiveIntensity: 0.4 })
      );
      kneePad.position.set(0, -0.42, 0.14);
      leg.add(kneePad);

      leg.position.set(side * 0.22, 0.6, 0);
      this.group.add(leg);
      this._parts[name] = leg;
    }

    // === JETPACK / BACK DETAIL ===
    const jetpack = new THREE.Group();
    const jpBody = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.25), darkMat);
    jetpack.add(jpBody);
    // Thruster nozzles
    for (const side of [-1, 1]) {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.2, 8), darkMat);
      nozzle.position.set(side * 0.18, -0.35, 0);
      jetpack.add(nozzle);
      // Thruster glow
      const thrusterGlow = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.1, 0.08, 8),
        new THREE.MeshBasicMaterial({ color: armorColor, transparent: true, opacity: 0.6 })
      );
      thrusterGlow.position.set(side * 0.18, -0.45, 0);
      jetpack.add(thrusterGlow);
    }
    jetpack.position.set(0, 1.2, -0.38);
    this.group.add(jetpack);
    this._parts.jetpack = jetpack;

    // === BODY GLOW LIGHT ===
    const bodyLight = new THREE.PointLight(armorColor, 0.3, 4);
    bodyLight.position.set(0, 1.2, 0.3);
    this.group.add(bodyLight);
    this._bodyLight = bodyLight;
  }

  reset(x, z) {
    this.health = PLAYER_HEALTH;
    this.isAlive = true;
    this.moveVelocity.set(0, 0, 0);
    this.knockbackVelocity.set(0, 0, 0);
    this.verticalVelocity = 0;
    this.isGrounded = true;
    this.isTeetering = false;
    this.invulnTimer = 0;
    this.hitStopTimer = 0;
    this.jumpsRemaining = MAX_JUMPS;
    this.jumpCoyoteTime = 0;
    this.isDashing = false;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.isGroundPounding = false;
    this.groundPoundLanded = false;
    this._walkCycle = 0;
    this._landSquash = 0;
    this._flinchTimer = 0;
    this._flinchIntensity = 0;
    this._hitFlashTimer = 0;
    this._bodyMat.color.set(this._originalColor);
    this._bodyMat.emissive.set(this._originalEmissive);
    this.group.position.set(x, ARENA_SURFACE_Y, z);
    this.facingAngle = x < 0 ? 0 : Math.PI;
    this.group.rotation.set(0, this.facingAngle, 0);
    this.group.scale.set(1, 1, 1);
    this.group.visible = true;
  }

  get position() {
    return this.group.position;
  }

  get isInvulnerable() {
    return this.invulnTimer > 0 || (this.isDashing && this.dashTimer < DASH_IFRAMES);
  }

  get currentDamage() {
    if (this.sword.isHeavyAttack) return HEAVY_DAMAGE;
    if (!this.isGrounded && this.isGroundPounding) return GROUND_POUND_DAMAGE;
    if (!this.isGrounded) return AIR_ATTACK_DAMAGE;
    const combo = this.sword.comboCount;
    if (combo >= 3) return SWORD_DAMAGE_3;
    if (combo >= 2) return SWORD_DAMAGE_2;
    return SWORD_DAMAGE;
  }

  get currentKnockbackMult() {
    if (this.sword.isHeavyAttack) return HEAVY_KNOCKBACK_MULT;
    if (this.sword.comboCount >= 3) return 1.6;
    return 1;
  }

  applyDamage(amount) {
    if (this.isInvulnerable || !this.isAlive) return;
    this.health = Math.max(0, this.health - amount);
    this.invulnTimer = INVULNERABILITY_TIME;

    // Flinch reaction
    this._flinchTimer = FLINCH_DURATION;
    this._flinchIntensity = Math.min(1, amount / 20);
    this._flinchDirection = Math.random() > 0.5 ? 1 : -1;

    // Hit flash
    this._hitFlashTimer = 0.12;

    if (this.health <= 0) {
      this.die();
    }
  }

  applyKnockback(direction, magnitude) {
    this.knockbackVelocity.x += direction.x * magnitude;
    this.knockbackVelocity.z += direction.z * magnitude;
    this.verticalVelocity += magnitude * 0.4;
    // Cancel dash on hit
    this.isDashing = false;
    this.isGroundPounding = false;
  }

  die() {
    this.isAlive = false;
  }

  update(dt) {
    if (!this.isAlive) return;

    // Hit-stop
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dt;
      return;
    }

    // Invulnerability
    if (this.invulnTimer > 0) {
      this.invulnTimer -= dt;
      this.group.visible = Math.floor(this.invulnTimer * 20) % 2 === 0;
    } else {
      this.group.visible = true;
    }

    // Sword update
    this.sword.update(dt);

    // === DASH ===
    if (this.dashCooldown > 0) this.dashCooldown -= dt;

    if (this.isDashing) {
      this.dashTimer += dt;
      this.position.x += this.dashDirection.x * DASH_SPEED * dt;
      this.position.z += this.dashDirection.z * DASH_SPEED * dt;
      // Dash visual — lean forward
      this.group.rotation.x = 0.3;
      if (this.dashTimer >= DASH_DURATION) {
        this.isDashing = false;
        this.group.rotation.x = 0;
      }
      this._applyGravityAndGround(dt);
      this.group.rotation.y = this.facingAngle;
      this._animateIdle(dt);
      return;
    }

    // === INPUT ===
    const inp = this.inputSource;
    const moveDir = new THREE.Vector3();
    if (inp.isDown(this.keys.left)) moveDir.x -= 1;
    if (inp.isDown(this.keys.right)) moveDir.x += 1;
    if (inp.isDown(this.keys.up)) moveDir.z -= 1;
    if (inp.isDown(this.keys.down)) moveDir.z += 1;
    const hasInput = moveDir.lengthSq() > 0;
    if (hasInput) moveDir.normalize();

    // Jump
    if (inp.isJustPressed(this.keys.jump)) {
      if (this.isGrounded || this.jumpCoyoteTime > 0 || this.jumpsRemaining > 0) {
        this.verticalVelocity = JUMP_FORCE;
        this.isGrounded = false;
        this.jumpsRemaining--;
        this.jumpCoyoteTime = 0;
        this._landSquash = 0;
        // Cancel ground pound
        this.isGroundPounding = false;
      }
    }

    // Dash
    if (inp.isJustPressed(this.keys.dash) && this.dashCooldown <= 0 && !this.isGroundPounding) {
      this.isDashing = true;
      this.dashTimer = 0;
      this.dashCooldown = DASH_COOLDOWN;
      if (hasInput) {
        this.dashDirection.copy(moveDir);
      } else {
        // Dash in facing direction
        this.dashDirection.set(Math.sin(this.facingAngle), 0, Math.cos(this.facingAngle));
      }
      return;
    }

    // Attack
    if (inp.isJustPressed(this.keys.attack)) {
      if (!this.isGrounded && !this.isGroundPounding && inp.isDown(this.keys.down)) {
        // Ground pound!
        this.isGroundPounding = true;
        this.verticalVelocity = 0;
      } else {
        this.sword.startAttack();
      }
    }

    // Heavy attack
    if (inp.isDown(this.keys.heavy) && this.sword.phase === 0 && !this.sword.isCharging) {
      this.sword.startHeavyAttack();
    }
    if (!inp.isDown(this.keys.heavy) && this.sword.isCharging) {
      this.sword.releaseHeavy();
    }

    // === MOVEMENT ===
    const speed = this.sword.isAttacking ? PLAYER_SPEED_ATTACKING : PLAYER_SPEED;
    const control = this.isGrounded ? 1 : AIR_CONTROL;

    if (hasInput) {
      // Accelerate toward target velocity
      const targetVx = moveDir.x * speed;
      const targetVz = moveDir.z * speed;
      this.moveVelocity.x += (targetVx - this.moveVelocity.x) * Math.min(1, PLAYER_ACCELERATION * control * dt);
      this.moveVelocity.z += (targetVz - this.moveVelocity.z) * Math.min(1, PLAYER_ACCELERATION * control * dt);

      // Face movement direction
      const targetAngle = Math.atan2(moveDir.x, moveDir.z);
      this.facingAngle = lerpAngle(this.facingAngle, targetAngle, 0.15);
    } else {
      // Friction
      const friction = Math.min(1, PLAYER_FRICTION * dt);
      this.moveVelocity.x *= (1 - friction);
      this.moveVelocity.z *= (1 - friction);
    }

    // Apply movement
    this.position.x += this.moveVelocity.x * dt;
    this.position.z += this.moveVelocity.z * dt;

    // Apply knockback
    this.position.x += this.knockbackVelocity.x * dt;
    this.position.z += this.knockbackVelocity.z * dt;

    // Decay knockback
    const decay = Math.pow(KNOCKBACK_DECAY, dt * 60);
    this.knockbackVelocity.x *= decay;
    this.knockbackVelocity.z *= decay;

    // Ground pound
    if (this.isGroundPounding) {
      this.verticalVelocity = -GROUND_POUND_SPEED;
    }

    // Gravity and grounding
    this._applyGravityAndGround(dt);

    // Face direction
    this.group.rotation.y = this.facingAngle;

    // === ANIMATIONS ===
    this._animateWalk(dt, hasInput);
    this._animateAttack();
    this._animateIdle(dt);
    this._animateJump();
    this._animateLanding(dt);
    this._animateFlinch(dt);

    // Hit flash (white flash on damage, runs before low-health effects)
    if (this._hitFlashTimer > 0) {
      this._hitFlashTimer -= dt;
      this._bodyMat.color.set(0xffffff);
      this._bodyMat.emissive.set(0xffffff);
      this._bodyMat.emissiveIntensity = 2.0;
      this._bodyLight.intensity = 1.5;
    } else {
      // Restore original color
      this._bodyMat.color.set(this._originalColor);
      this._bodyMat.emissive.set(this._originalEmissive);

      // Low health effects
      if (this.health < this.maxHealth * 0.3) {
        this._bodyMat.emissiveIntensity = 0.1 + 0.4 * Math.abs(Math.sin(Date.now() * 0.005));
        this._bodyLight.intensity = 0.3 + 0.4 * Math.abs(Math.sin(Date.now() * 0.005));
      } else {
        this._bodyMat.emissiveIntensity = 0.1;
        this._bodyLight.intensity = 0.3;
      }
    }

    // Visor glow pulse
    this._visorMat.emissiveIntensity = 1.0 + 0.4 * Math.sin(Date.now() * 0.004);
  }

  _applyGravityAndGround(dt) {
    // Vertical movement
    this.verticalVelocity -= GRAVITY * dt;
    this.position.y += this.verticalVelocity * dt;

    const distFromCenter = Math.sqrt(this.position.x ** 2 + this.position.z ** 2);
    const onPlatform = distFromCenter <= ARENA_RADIUS;

    if (onPlatform && this.position.y <= ARENA_SURFACE_Y) {
      const wasAirborne = !this.isGrounded;
      this.position.y = ARENA_SURFACE_Y;
      this.isGrounded = true;
      this.jumpsRemaining = MAX_JUMPS;
      this.jumpCoyoteTime = 0;

      if (wasAirborne) {
        this._landSquash = 0.3; // landing squash animation
        if (this.isGroundPounding) {
          this.groundPoundLanded = true;
          this.isGroundPounding = false;
        }
      }
      this.verticalVelocity = 0;
    } else if (!onPlatform && this.isGrounded) {
      // Just left the platform — coyote time
      this.isGrounded = false;
      this.jumpCoyoteTime = 0.1;
    }

    if (this.jumpCoyoteTime > 0) {
      this.jumpCoyoteTime -= dt;
    }

    // Teetering
    this.isTeetering = onPlatform && distFromCenter > ARENA_RADIUS - TEETER_DISTANCE;
    if (this.isTeetering && this.isGrounded) {
      this.group.rotation.z = Math.sin(Date.now() * 0.01) * 0.1;
    } else {
      this.group.rotation.z = 0;
    }

    // Death by falling
    if (this.position.y < FALL_DEATH_Y) {
      this.die();
    }
  }

  _animateWalk(dt, hasInput) {
    if (hasInput && this.isGrounded && !this.sword.isAttacking) {
      this._walkCycle += dt * 10;
      const swing = Math.sin(this._walkCycle);
      // Legs swing
      this._parts.leftLeg.rotation.x = swing * 0.5;
      this._parts.rightLeg.rotation.x = -swing * 0.5;
      // Arms counter-swing
      this._parts.leftArm.rotation.x = -swing * 0.3;
      this._parts.rightArm.rotation.x = swing * 0.3;
      // Slight torso bob
      this._parts.torso.position.y = 1.2 + Math.abs(Math.sin(this._walkCycle * 2)) * 0.05;
      // Reset torso twist from attacks
      this._parts.torso.rotation.y *= 0.85;
    } else if (this.isGrounded && !this.sword.isAttacking) {
      // Return to idle
      this._parts.leftLeg.rotation.x *= 0.85;
      this._parts.rightLeg.rotation.x *= 0.85;
      this._parts.leftArm.rotation.x *= 0.85;
      this._parts.rightArm.rotation.x *= 0.85;
      this._parts.torso.rotation.y *= 0.85;
    }
  }

  _animateAttack() {
    if (!this.sword.isAttacking) return;

    const sword = this.sword;
    const combo = sword.comboCount;

    // Torso twists into the swing direction
    if (sword.windupProgress > 0) {
      // Windup: torso winds back opposite to swing direction
      const windDir = combo % 2 === 1 ? -1 : 1;
      this._parts.torso.rotation.y = windDir * sword.windupProgress * 0.4;
      // Lean back slightly during windup
      this._parts.torso.rotation.x = -sword.windupProgress * 0.1;
      // Right arm raises during windup
      this._parts.rightArm.rotation.x = -sword.windupProgress * 0.6;
      this._parts.rightArm.rotation.z = sword.windupProgress * 0.3 * windDir;
      // Left arm braces
      this._parts.leftArm.rotation.x = -sword.windupProgress * 0.2;

      // Legs brace — back leg steps back
      if (this.isGrounded) {
        this._parts.leftLeg.rotation.x = sword.windupProgress * 0.15 * windDir;
        this._parts.rightLeg.rotation.x = -sword.windupProgress * 0.15 * windDir;
      }
    }

    if (sword.swingProgress > 0) {
      // Swing: torso rotates into the strike
      const swingDir = combo % 2 === 1 ? 1 : -1;
      const t = sword.swingProgress;
      const eased = 1 - Math.pow(1 - t, 3);
      this._parts.torso.rotation.y = swingDir * eased * 0.5;
      // Lean forward into the swing
      this._parts.torso.rotation.x = eased * 0.15;
      // Right arm follows through
      this._parts.rightArm.rotation.x = -0.6 + eased * 1.0;
      this._parts.rightArm.rotation.z = 0.3 * (combo % 2 === 1 ? 1 : -1) * (1 - eased);

      // Combo 3 overhead slam — body dips down
      if (combo === 3) {
        this._parts.torso.rotation.x = eased * 0.3;
        this._parts.torso.rotation.y = 0;
        this._parts.rightArm.rotation.x = -0.8 + eased * 1.6;
        // Legs bend on impact
        if (this.isGrounded && t > 0.6) {
          const dip = (t - 0.6) / 0.4;
          this._parts.leftLeg.rotation.x = -dip * 0.2;
          this._parts.rightLeg.rotation.x = -dip * 0.2;
        }
      }

      // Weight shifts forward
      if (this.isGrounded) {
        const stepFwd = Math.min(t * 2, 1) * 0.15;
        this._parts.rightLeg.rotation.x = stepFwd * 0.3;
        if (combo !== 3) {
          this._parts.leftLeg.rotation.x = -stepFwd * 0.15;
        }
      }

      // Left arm counterbalances
      this._parts.leftArm.rotation.x = -0.2 + eased * 0.4;
      this._parts.leftArm.rotation.z = -eased * 0.2;
    }

    // Heavy attack — more dramatic body language
    if (sword.isHeavyAttack || sword.isCharging) {
      const chargeT = sword.windupProgress;
      // Deep stance during charge
      if (this.isGrounded) {
        this._parts.leftLeg.rotation.x = -chargeT * 0.3;
        this._parts.rightLeg.rotation.x = chargeT * 0.2;
      }
      // Both arms raised
      this._parts.leftArm.rotation.x = -chargeT * 0.4;
      this._parts.rightArm.rotation.x = -chargeT * 0.8;
      this._parts.torso.rotation.y = chargeT * 0.5;
      this._parts.torso.rotation.x = -chargeT * 0.15;
    }
  }

  _animateIdle(dt) {
    if (this.isGrounded && !this.sword.isAttacking
      && Math.abs(this.moveVelocity.x) < 0.5 && Math.abs(this.moveVelocity.z) < 0.5) {
      this._idleBob += dt * 2;
      const bob = Math.sin(this._idleBob) * 0.03;
      this._parts.torso.position.y = 1.2 + bob;
      this._parts.helmet.position.y = 2.0 + bob;
    }
  }

  _animateJump() {
    if (!this.isGrounded) {
      if (this.sword.isAttacking) {
        // Air attack pose — more dynamic
        this._parts.leftLeg.rotation.x = -0.5;
        this._parts.rightLeg.rotation.x = 0.2;
      } else if (this.isGroundPounding) {
        // Ground pound pose — tucked in
        this._parts.leftLeg.rotation.x = -0.3;
        this._parts.rightLeg.rotation.x = -0.3;
        this._parts.leftArm.rotation.x = 0.3;
        this._parts.rightArm.rotation.x = 0.3;
        this._parts.torso.rotation.x = 0.2;
      } else {
        // Normal air — legs tucked, arms out
        this._parts.leftLeg.rotation.x = -0.4;
        this._parts.rightLeg.rotation.x = -0.4;
        this._parts.leftArm.rotation.x = -0.3;
        this._parts.rightArm.rotation.x = -0.3;
      }
    }
  }

  _animateLanding(dt) {
    if (this._landSquash > 0) {
      this._landSquash -= dt * 2;
      const squash = Math.max(0, this._landSquash);
      this.group.scale.set(1 + squash * 0.3, 1 - squash * 0.3, 1 + squash * 0.3);
    } else if (!this.sword.isAttacking) {
      this.group.scale.set(1, 1, 1);
    }
  }

  _animateFlinch(dt) {
    if (this._flinchTimer <= 0) return;

    this._flinchTimer -= dt;
    const t = Math.max(0, this._flinchTimer / FLINCH_DURATION);
    // Sharp onset, smooth recovery
    const flinch = t > 0.6 ? 1 : t / 0.6;
    const intensity = this._flinchIntensity;
    const dir = this._flinchDirection;

    // Torso bends backward and twists
    this._parts.torso.rotation.x -= flinch * intensity * 0.35;
    this._parts.torso.rotation.y += flinch * intensity * 0.2 * dir;

    // Head snaps back
    this._parts.helmet.rotation.x -= flinch * intensity * 0.3;

    // Arms fling outward
    this._parts.leftArm.rotation.z -= flinch * intensity * 0.5;
    this._parts.rightArm.rotation.z += flinch * intensity * 0.5;
    this._parts.leftArm.rotation.x -= flinch * intensity * 0.3;
    this._parts.rightArm.rotation.x -= flinch * intensity * 0.3;

    // Stumble step — legs stagger backward
    if (this.isGrounded) {
      this._parts.leftLeg.rotation.x += flinch * intensity * 0.3 * dir;
      this._parts.rightLeg.rotation.x -= flinch * intensity * 0.25 * dir;
    }
  }
}

function lerpAngle(a, b, t) {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
