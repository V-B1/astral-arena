import * as THREE from 'three';
import {
  ARENA_RADIUS, SWORD_RANGE, ALIEN_ATTACK_RANGE,
  DASH_COOLDOWN, HEAVY_CHARGE_TIME
} from '../constants.js';

// Virtual input that mimics InputManager interface
class VirtualInput {
  constructor() {
    this._down = new Set();
    this._justPressed = new Set();
  }

  reset() {
    this._down.clear();
    this._justPressed.clear();
  }

  press(key) {
    this._down.add(key);
    this._justPressed.add(key);
  }

  hold(key) {
    this._down.add(key);
  }

  isDown(key) {
    return this._down.has(key);
  }

  isJustPressed(key) {
    return this._justPressed.has(key);
  }
}

// Difficulty profiles — tuned for strategic play
const DIFFICULTY = {
  beginner: {
    reactionTime: 0.8,
    attackChance: 0.01,
    approachSpeed: 0.4,
    retreatHealthPct: 0.15,
    dodgeChance: 0.02,
    useCombo: false,
    useHeavy: false,
    useJump: false,
    useDash: false,
    useGroundPound: false,
    edgeAwareness: 0.5,
    alienAwareness: 0.2,
    asteroidDodge: 0.3,
    wanderAmount: 0.6,
    aggressionRange: 4,
    // Strategic params
    circleChance: 0.2,
    counterChance: 0.05,
    baitChance: 0.05,
    edgePressureChance: 0.05,
    patience: 0.3,        // how long AI waits before committing (0-1)
    postHitReset: false,   // back off after landing a hit
  },
  intermediate: {
    reactionTime: 0.35,
    attackChance: 0.035,
    approachSpeed: 0.65,
    retreatHealthPct: 0.25,
    dodgeChance: 0.15,
    useCombo: true,
    useHeavy: true,
    useJump: true,
    useDash: true,
    useGroundPound: false,
    edgeAwareness: 0.8,
    alienAwareness: 0.6,
    asteroidDodge: 0.65,
    wanderAmount: 0.15,
    aggressionRange: 6,
    // Strategic params
    circleChance: 0.4,
    counterChance: 0.3,
    baitChance: 0.2,
    edgePressureChance: 0.2,
    patience: 0.5,
    postHitReset: true,
  },
  advanced: {
    reactionTime: 0.12,
    attackChance: 0.06,
    approachSpeed: 0.85,
    retreatHealthPct: 0.3,
    dodgeChance: 0.4,
    useCombo: true,
    useHeavy: true,
    useJump: true,
    useDash: true,
    useGroundPound: true,
    edgeAwareness: 1.0,
    alienAwareness: 0.9,
    asteroidDodge: 0.9,
    wanderAmount: 0.05,
    aggressionRange: 8,
    // Strategic params
    circleChance: 0.55,
    counterChance: 0.5,
    baitChance: 0.35,
    edgePressureChance: 0.4,
    patience: 0.7,
    postHitReset: true,
  },
};

export class AIController {
  constructor(difficulty = 'intermediate') {
    this.input = new VirtualInput();
    this.setDifficulty(difficulty);

    // AI internal state
    this._thinkTimer = 0;
    this._currentAction = 'idle';
    this._actionTimer = 0;
    this._wanderDir = new THREE.Vector3();
    this._wanderTimer = 0;
    this._comboStep = 0;
    this._comboTimer = 0;
    this._heavyCharging = false;
    this._heavyTimer = 0;
    this._lastEnemyPos = new THREE.Vector3();
    this._dodgeDir = new THREE.Vector3();

    // Strategic state
    this._circleDir = 1;          // 1 = clockwise, -1 = counter-clockwise
    this._circleTimer = 0;
    this._baitPhase = 0;          // 0 = approach, 1 = retreat
    this._baitTimer = 0;
    this._postHitTimer = 0;       // cooldown after landing a hit
    this._lastAttackLanded = false;
    this._humanWasAttacking = false;  // track human attack state for counter-attacks
    this._humanAttackEndTime = 0;     // when human's last attack ended
    this._patienceTimer = 0;          // wait before committing to attack
    this._engagementCooldown = 0;     // time between engagements
  }

  setDifficulty(name) {
    this.difficulty = name;
    this.config = DIFFICULTY[name] || DIFFICULTY.intermediate;
  }

  update(dt, aiPlayer, humanPlayer, aliens, asteroids) {
    this.input.reset();

    if (!aiPlayer.isAlive || !humanPlayer.isAlive) return;

    const keys = aiPlayer.keys;
    const cfg = this.config;
    const aiPos = aiPlayer.position;
    const humanPos = humanPlayer.position;

    // Distance to human
    const toHuman = new THREE.Vector3().subVectors(humanPos, aiPos);
    toHuman.y = 0;
    const distToHuman = toHuman.length();
    const dirToHuman = toHuman.clone().normalize();

    // Distance from center (edge awareness)
    const distFromCenter = Math.sqrt(aiPos.x ** 2 + aiPos.z ** 2);
    const nearEdge = distFromCenter > ARENA_RADIUS - 2.5;

    // Human's distance from center (for edge pressure)
    const humanDistFromCenter = Math.sqrt(humanPos.x ** 2 + humanPos.z ** 2);
    const humanNearEdge = humanDistFromCenter > ARENA_RADIUS - 3;

    // Track human attack state for counter-attacks
    const humanAttacking = humanPlayer.sword.isAttacking || humanPlayer.sword.isInSwingPhase;
    const humanInRecovery = humanPlayer.sword.phase > 0 && !humanPlayer.sword.isInSwingPhase;
    if (this._humanWasAttacking && !humanAttacking) {
      this._humanAttackEndTime = 0.4; // window to punish
    }
    this._humanWasAttacking = humanAttacking;
    if (this._humanAttackEndTime > 0) this._humanAttackEndTime -= dt;

    // Timers
    this._thinkTimer -= dt;
    this._actionTimer -= dt;
    this._postHitTimer -= dt;
    this._engagementCooldown -= dt;
    this._patienceTimer -= dt;

    // Check if our last attack landed (sword hit something)
    if (cfg.postHitReset && aiPlayer.sword.hitTargets.size > 0 && aiPlayer.sword.isInSwingPhase) {
      this._postHitTimer = 0.6 + Math.random() * 0.4;
    }

    // === THREAT ASSESSMENT ===

    // Check for nearby asteroids
    let nearestAsteroid = null;
    let asteroidDist = Infinity;
    if (asteroids) {
      for (const ast of asteroids) {
        if (!ast.isAlive) continue;
        const dx = ast.targetX - aiPos.x;
        const dz = ast.targetZ - aiPos.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < asteroidDist) {
          asteroidDist = d;
          nearestAsteroid = ast;
        }
      }
    }

    // Check for nearby aliens
    let nearestAlien = null;
    let alienDist = Infinity;
    if (aliens) {
      for (const alien of aliens) {
        if (!alien.isAlive) continue;
        const d = alien.position.distanceTo(aiPos);
        if (d < alienDist) {
          alienDist = d;
          nearestAlien = alien;
        }
      }
    }

    // === DECISION MAKING ===
    if (this._thinkTimer <= 0) {
      this._thinkTimer = cfg.reactionTime * (0.5 + Math.random());

      // Priority 1: Dodge asteroid
      if (nearestAsteroid && asteroidDist < 4 && Math.random() < cfg.asteroidDodge) {
        this._currentAction = 'evade_asteroid';
        this._actionTimer = 0.6;
        this._dodgeDir.set(
          aiPos.x - nearestAsteroid.targetX,
          0,
          aiPos.z - nearestAsteroid.targetZ
        ).normalize();
      }
      // Priority 2: Edge danger — move toward center
      else if (nearEdge && Math.random() < cfg.edgeAwareness) {
        this._currentAction = 'retreat_center';
        this._actionTimer = 0.5;
      }
      // Priority 3: Deal with aliens if close
      else if (nearestAlien && alienDist < 3 && Math.random() < cfg.alienAwareness) {
        this._currentAction = 'fight_alien';
        this._actionTimer = 1.0;
      }
      // Priority 4: Post-hit reset — back off after landing a hit
      else if (this._postHitTimer > 0) {
        this._currentAction = 'reset';
        this._actionTimer = this._postHitTimer;
      }
      // Priority 5: Counter-attack — human just whiffed an attack
      else if (this._humanAttackEndTime > 0 && distToHuman < SWORD_RANGE * 2
        && Math.random() < cfg.counterChance) {
        this._currentAction = 'counter';
        this._actionTimer = 0.5;
      }
      // Priority 6: Dodge incoming attack
      else if (humanAttacking && distToHuman < SWORD_RANGE * 1.5
        && Math.random() < cfg.dodgeChance) {
        this._currentAction = 'dodge_back';
        this._actionTimer = 0.4;
      }
      // Priority 7: Low health — play defensive with more spacing
      else if (aiPlayer.health < aiPlayer.maxHealth * cfg.retreatHealthPct) {
        const roll = Math.random();
        if (roll < 0.4) {
          this._currentAction = 'circle';
          this._actionTimer = 1.0 + Math.random() * 0.5;
        } else if (roll < 0.7) {
          this._currentAction = 'retreat';
          this._actionTimer = 0.8;
        } else {
          this._currentAction = 'bait';
          this._actionTimer = 1.2;
          this._baitPhase = 0;
          this._baitTimer = 0.4 + Math.random() * 0.3;
        }
      }
      // Priority 8: Strategic play based on distance
      else if (distToHuman < cfg.aggressionRange) {
        const roll = Math.random();

        if (distToHuman < SWORD_RANGE * 1.2) {
          // In attack range — decide between attack, circle, or back off
          if (this._engagementCooldown > 0) {
            // Recently engaged — circle or back off
            this._currentAction = roll < 0.6 ? 'circle' : 'retreat';
            this._actionTimer = 0.5 + Math.random() * 0.4;
          } else if (roll < 0.35) {
            // Commit to attack
            this._currentAction = 'attack';
            this._actionTimer = 0.3;
            this._engagementCooldown = 0.8 + Math.random() * cfg.patience;
          } else if (roll < 0.6) {
            // Circle to find opening
            this._currentAction = 'circle';
            this._actionTimer = 0.6 + Math.random() * 0.6;
          } else if (roll < 0.8) {
            // Bait — approach then retreat
            this._currentAction = 'bait';
            this._actionTimer = 1.0;
            this._baitPhase = 0;
            this._baitTimer = 0.3 + Math.random() * 0.2;
          } else {
            // Spacing — back off slightly
            this._currentAction = 'retreat';
            this._actionTimer = 0.3 + Math.random() * 0.3;
          }
        } else if (distToHuman < SWORD_RANGE * 2.5) {
          // Mid-range — the strategic sweet spot
          if (roll < cfg.circleChance) {
            this._currentAction = 'circle';
            this._actionTimer = 0.8 + Math.random() * 0.8;
          } else if (roll < cfg.circleChance + cfg.baitChance) {
            this._currentAction = 'bait';
            this._actionTimer = 1.0;
            this._baitPhase = 0;
            this._baitTimer = 0.4 + Math.random() * 0.3;
          } else if (humanNearEdge && roll < cfg.circleChance + cfg.baitChance + cfg.edgePressureChance) {
            // Human is near edge — pressure them
            this._currentAction = 'pressure_edge';
            this._actionTimer = 0.8;
          } else {
            // Patient approach
            this._currentAction = 'approach';
            this._actionTimer = 0.4 + Math.random() * 0.3;
          }
        } else {
          // Far within aggression range — approach with occasional circling
          if (roll < 0.3) {
            this._currentAction = 'circle';
            this._actionTimer = 0.5 + Math.random() * 0.5;
          } else {
            this._currentAction = 'approach';
            this._actionTimer = 0.5 + Math.random() * 0.4;
          }
        }
      }
      // Priority 9: Far away — approach or wander
      else {
        this._currentAction = Math.random() < (1 - cfg.wanderAmount) ? 'approach' : 'wander';
        this._actionTimer = 0.8 + Math.random() * 0.5;
      }
    }

    // === EXECUTE ACTION ===
    switch (this._currentAction) {
      case 'approach':
        this._moveToward(keys, dirToHuman, cfg.approachSpeed * 0.7);
        // Only attack when very close and with patience check
        if (distToHuman < SWORD_RANGE * 1.1 && Math.random() < cfg.attackChance
          && this._patienceTimer <= 0) {
          this._startAttack(keys, cfg, aiPlayer, distToHuman);
          this._patienceTimer = cfg.patience * 0.5;
        }
        // Dodge if human is attacking and close
        if (humanPlayer.sword.isInSwingPhase && distToHuman < SWORD_RANGE * 1.5) {
          if (Math.random() < cfg.dodgeChance && cfg.useDash && aiPlayer.dashCooldown <= 0) {
            const perpDir = Math.random() < 0.5 ? 1 : -1;
            if (perpDir > 0) this.input.press(keys.right);
            else this.input.press(keys.left);
            this.input.press(keys.dash);
            this._currentAction = 'dodge';
            this._actionTimer = 0.3;
          }
        }
        break;

      case 'attack':
        // Close in and attack
        this._moveToward(keys, dirToHuman, 0.4);
        if (distToHuman < SWORD_RANGE * 1.3) {
          this._startAttack(keys, cfg, aiPlayer, distToHuman);
          this._engagementCooldown = 0.6 + Math.random() * cfg.patience;
        }
        break;

      case 'circle': {
        // Strafe around the opponent at mid-range
        this._circleTimer -= dt;
        if (this._circleTimer <= 0) {
          this._circleDir = Math.random() < 0.5 ? 1 : -1;
          this._circleTimer = 0.8 + Math.random() * 1.0;
        }

        // Perpendicular direction for circling
        const perpX = -dirToHuman.z * this._circleDir;
        const perpZ = dirToHuman.x * this._circleDir;

        // Blend: mostly strafe, slight approach/retreat to maintain ideal range
        const idealDist = SWORD_RANGE * 1.6;
        const rangeDelta = distToHuman - idealDist;
        const approachBlend = Math.min(1, Math.max(-1, rangeDelta / 2));

        const moveX = perpX * 0.7 + dirToHuman.x * approachBlend * 0.3;
        const moveZ = perpZ * 0.7 + dirToHuman.z * approachBlend * 0.3;
        const circleDir = new THREE.Vector3(moveX, 0, moveZ).normalize();

        this._moveToward(keys, circleDir, 0.6);

        // Opportunistic attack if opponent whiffs during circle
        if (this._humanAttackEndTime > 0 && distToHuman < SWORD_RANGE * 1.5
          && Math.random() < cfg.counterChance) {
          this._currentAction = 'counter';
          this._actionTimer = 0.4;
        }
        break;
      }

      case 'counter':
        // Rush in and punish the whiff
        this._moveToward(keys, dirToHuman, 1.0);
        if (distToHuman < SWORD_RANGE * 1.2) {
          this._startAttack(keys, cfg, aiPlayer, distToHuman);
          this._currentAction = 'reset';
          this._actionTimer = 0.5;
          this._engagementCooldown = 0.5;
        }
        // Use dash to close gap for punish
        if (cfg.useDash && distToHuman > SWORD_RANGE * 1.5 && distToHuman < SWORD_RANGE * 3
          && aiPlayer.dashCooldown <= 0) {
          this._moveToward(keys, dirToHuman, 1.0);
          this.input.press(keys.dash);
        }
        break;

      case 'bait': {
        // Phase 0: approach toward the human
        // Phase 1: quickly back off to bait a whiff
        this._baitTimer -= dt;
        if (this._baitPhase === 0) {
          this._moveToward(keys, dirToHuman, 0.8);
          if (this._baitTimer <= 0 || distToHuman < SWORD_RANGE * 1.0) {
            this._baitPhase = 1;
            this._baitTimer = 0.3 + Math.random() * 0.3;
          }
        } else {
          // Retreat quickly
          const awayDir = dirToHuman.clone().negate();
          this._moveToward(keys, awayDir, 0.9);
          if (this._baitTimer <= 0) {
            // If human attacked during our bait, punish
            if (this._humanAttackEndTime > 0 && Math.random() < cfg.counterChance) {
              this._currentAction = 'counter';
              this._actionTimer = 0.5;
            } else {
              this._currentAction = 'circle';
              this._actionTimer = 0.5;
            }
          }
        }
        break;
      }

      case 'pressure_edge': {
        // Position between the human and the center to keep them on the edge
        const centerDir = new THREE.Vector3(-humanPos.x, 0, -humanPos.z).normalize();
        // We want to be between the human and center
        const idealPos = new THREE.Vector3(
          humanPos.x + centerDir.x * SWORD_RANGE * 1.5,
          0,
          humanPos.z + centerDir.z * SWORD_RANGE * 1.5
        );
        const toIdeal = new THREE.Vector3().subVectors(idealPos, aiPos).setY(0).normalize();
        this._moveToward(keys, toIdeal, 0.7);

        // If close enough and opportunity, attack to push them further
        if (distToHuman < SWORD_RANGE * 1.3 && Math.random() < cfg.attackChance * 1.5) {
          this._startAttack(keys, cfg, aiPlayer, distToHuman);
        }
        break;
      }

      case 'reset':
        // Back off after landing a hit — create space
        this._moveToward(keys, dirToHuman.clone().negate(), 0.7);
        // Transition to circling after reset
        if (this._actionTimer <= 0) {
          this._currentAction = 'circle';
          this._actionTimer = 0.5 + Math.random() * 0.5;
        }
        break;

      case 'dodge_back':
        // Step back from incoming attack
        this._moveToward(keys, dirToHuman.clone().negate(), 0.9);
        if (cfg.useDash && aiPlayer.dashCooldown <= 0 && distToHuman < SWORD_RANGE) {
          // Dash backward
          const backDir = dirToHuman.clone().negate();
          if (backDir.x < -0.3) this.input.hold(keys.left);
          else if (backDir.x > 0.3) this.input.hold(keys.right);
          if (backDir.z < -0.3) this.input.hold(keys.up);
          else if (backDir.z > 0.3) this.input.hold(keys.down);
          this.input.press(keys.dash);
        }
        break;

      case 'retreat':
        this._moveToward(keys, dirToHuman.clone().negate(), 0.7);
        break;

      case 'retreat_center': {
        const toCenter = new THREE.Vector3(-aiPos.x, 0, -aiPos.z).normalize();
        this._moveToward(keys, toCenter, 1.0);
        break;
      }

      case 'evade_asteroid':
        this._moveToward(keys, this._dodgeDir, 1.0);
        if (cfg.useDash && aiPlayer.dashCooldown <= 0 && asteroidDist < 2.5) {
          this.input.press(keys.dash);
        }
        break;

      case 'fight_alien':
        if (nearestAlien && nearestAlien.isAlive) {
          const toAlien = new THREE.Vector3()
            .subVectors(nearestAlien.position, aiPos).setY(0).normalize();
          this._moveToward(keys, toAlien, 0.8);
          if (alienDist < SWORD_RANGE * 1.2) {
            this.input.press(keys.attack);
          }
        } else {
          this._currentAction = 'circle';
          this._actionTimer = 0.5;
        }
        break;

      case 'dodge':
        // Already dashing, just wait
        break;

      case 'wander':
        this._wanderTimer -= dt;
        if (this._wanderTimer <= 0) {
          this._wanderDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
          this._wanderTimer = 0.5 + Math.random() * 1.0;
        }
        this._moveToward(keys, this._wanderDir, 0.4);
        break;
    }

    // === COMBO CONTINUATION ===
    if (this._comboTimer > 0) {
      this._comboTimer -= dt;
      if (this._comboTimer <= 0 && this._comboStep < 3 && cfg.useCombo) {
        this.input.press(keys.attack);
        this._comboStep++;
        if (this._comboStep < 3) {
          this._comboTimer = 0.25 + Math.random() * 0.1;
        }
      }
    }

    // === HEAVY ATTACK RELEASE ===
    if (this._heavyCharging) {
      this.input.hold(keys.heavy);
      this._heavyTimer -= dt;
      if (this._heavyTimer <= 0) {
        this._heavyCharging = false;
      }
    }

    // === JUMP BEHAVIOR ===
    if (cfg.useJump) {
      // Jump to dodge when enemy is close and attacking
      if (humanPlayer.sword.isInSwingPhase && distToHuman < SWORD_RANGE * 1.2
        && Math.random() < cfg.dodgeChance * 0.3 && aiPlayer.isGrounded) {
        this.input.press(keys.jump);
      }

      // Ground pound from air — only when well positioned
      if (cfg.useGroundPound && !aiPlayer.isGrounded && distToHuman < 2.5
        && aiPlayer.position.y > humanPos.y + 1.5 && Math.random() < 0.15) {
        this.input.hold(keys.down);
        this.input.press(keys.attack);
      }
    }

    // === EDGE SAFETY (always active) ===
    if (distFromCenter > ARENA_RADIUS - 1.5) {
      const toCenter = new THREE.Vector3(-aiPos.x, 0, -aiPos.z).normalize();
      this._moveToward(keys, toCenter, cfg.edgeAwareness);
    }

    this._lastEnemyPos.copy(humanPos);
  }

  _moveToward(keys, direction, strength) {
    const noise = (1 - strength) * (Math.random() - 0.5) * 0.5;

    if (direction.x + noise < -0.3) this.input.hold(keys.left);
    else if (direction.x + noise > 0.3) this.input.hold(keys.right);

    if (direction.z + noise < -0.3) this.input.hold(keys.up);
    else if (direction.z + noise > 0.3) this.input.hold(keys.down);
  }

  _startAttack(keys, cfg, aiPlayer, distToHuman) {
    const roll = Math.random();

    // Heavy attack — use at mid-range for big punish, less frequent
    if (cfg.useHeavy && roll < 0.1 && !aiPlayer.sword.isAttacking && !this._heavyCharging
      && distToHuman < SWORD_RANGE * 1.0) {
      this._heavyCharging = true;
      this._heavyTimer = HEAVY_CHARGE_TIME * (0.7 + Math.random() * 0.5);
      this.input.hold(keys.heavy);
      return;
    }

    // Dash attack — only when gap needs closing
    if (cfg.useDash && roll < 0.2 && distToHuman > SWORD_RANGE * 1.2
      && distToHuman < SWORD_RANGE * 2.5 && aiPlayer.dashCooldown <= 0) {
      this.input.press(keys.dash);
      this.input.press(keys.attack);
      return;
    }

    // Jump attack — occasional mix-up
    if (cfg.useJump && roll < 0.25 && aiPlayer.isGrounded && Math.random() < 0.3) {
      this.input.press(keys.jump);
      this._comboTimer = 0.15;
      this._comboStep = 0;
      return;
    }

    // Normal attack / combo starter — only commit to combos sometimes
    this.input.press(keys.attack);
    if (cfg.useCombo && Math.random() < 0.45) {
      this._comboStep = 1;
      this._comboTimer = 0.2 + Math.random() * 0.15;
    }
  }
}
