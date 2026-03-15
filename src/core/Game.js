import * as THREE from 'three';
import { createScene } from '../scene/SceneSetup.js';
import { createArena } from '../scene/Arena.js';
import { createBackground } from '../scene/Background.js';
import { Player } from '../entities/Player.js';
import { ParticleSystem } from '../systems/ParticleSystem.js';
import { CombatSystem } from '../systems/CombatSystem.js';
import { SpawnSystem } from '../systems/SpawnSystem.js';
import { CollisionManager } from './CollisionManager.js';
import { AIController } from '../ai/AIController.js';
import { input } from './InputManager.js';
import {
  P1_KEYS, P2_KEYS, ROUNDS_TO_WIN,
  COUNTDOWN_DURATION, ROUND_END_DELAY, ARENA_SURFACE_Y
} from '../constants.js';

const STATES = { TITLE: 0, DIFFICULTY_SELECT: 1, COUNTDOWN: 2, PLAYING: 3, ROUND_OVER: 4, GAME_OVER: 5 };

export class Game {
  constructor(renderer) {
    this.renderer = renderer;
    const { scene, camera } = createScene();
    this.scene = scene;
    this.camera = camera;
    this.baseCameraPos = new THREE.Vector3(0, 18, 22);
    this._cameraTarget = new THREE.Vector3(0, 0, 0);
    this._cameraLookAt = new THREE.Vector3(0, 0, 0);

    this.clock = new THREE.Clock();
    this.arena = createArena(scene);
    this.background = createBackground(scene);

    // Systems
    this.particles = new ParticleSystem(scene);
    this.combat = new CombatSystem(this.particles);
    this.combat.setCameraShake((intensity) => {
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    });
    this.spawner = new SpawnSystem(scene, this.particles);
    this.collisions = new CollisionManager();

    // Players
    this.player1 = new Player(0, P1_KEYS, 0x00aaff);
    this.player2 = new Player(1, P2_KEYS, 0xff4400);
    scene.add(this.player1.group);
    scene.add(this.player2.group);
    // Add sword trails to scene root (they use world-space coords)
    scene.add(this.player1._swordTrail);
    scene.add(this.player2._swordTrail);
    this.players = [this.player1, this.player2];

    // AI
    this.ai = new AIController('intermediate');
    this.player2.inputSource = this.ai.input; // AI controls Player 2

    // Scores
    this.scores = [0, 0];

    // State
    this.state = STATES.TITLE;
    this.stateTimer = 0;
    this.roundWinner = -1;
    this.gameTime = 0;

    // Camera shake
    this.shakeIntensity = 0;
    this.shakeDecay = 0.88;

    // UI elements
    this.ui = {
      titleScreen: document.getElementById('title-screen'),
      difficultyScreen: document.getElementById('difficulty-screen'),
      gameoverScreen: document.getElementById('gameover-screen'),
      winnerText: document.getElementById('winner-text'),
      p1HealthFill: document.getElementById('p1-health-fill'),
      p2HealthFill: document.getElementById('p2-health-fill'),
      p1HealthContainer: document.getElementById('p1-health-container'),
      p2HealthContainer: document.getElementById('p2-health-container'),
      p1ScoreDots: document.querySelectorAll('#p1-score .score-dot'),
      p2ScoreDots: document.querySelectorAll('#p2-score .score-dot'),
      alertMessage: document.getElementById('alert-message'),
      countdown: document.getElementById('countdown'),
      difficultyButtons: document.querySelectorAll('.diff-btn'),
    };

    // Alert system
    this._alertTimer = 0;
    this.spawner.onAlert((msg) => this._showAlert(msg));

    // Difficulty button click handlers
    this.ui.difficultyButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.difficulty;
        this.ai.setDifficulty(diff);
        this.ui.difficultyScreen.classList.add('hidden');
        this.scores = [0, 0];
        this._updateScoreUI();
        this._startCountdown();
      });
    });

    // Hide health bars initially
    this._setHUDVisible(false);
  }

  start() {
    this.state = STATES.TITLE;
    this.ui.titleScreen.classList.remove('hidden');
    this.ui.difficultyScreen.classList.add('hidden');
    this.ui.gameoverScreen.style.display = 'none';
    this._hidePlayersForTitle();
    this._gameLoop();
  }

  _gameLoop() {
    requestAnimationFrame(() => this._gameLoop());
    const dt = Math.min(this.clock.getDelta(), 1 / 30);
    input.update();

    this.gameTime += dt;
    this.background.update(dt);
    this.arena.update(this.gameTime);

    switch (this.state) {
      case STATES.TITLE:
        if (input.isJustPressed(' ')) {
          this.ui.titleScreen.classList.add('hidden');
          this.ui.difficultyScreen.classList.remove('hidden');
          this.state = STATES.DIFFICULTY_SELECT;
        }
        break;

      case STATES.DIFFICULTY_SELECT:
        // Handled by button click events
        break;

      case STATES.COUNTDOWN:
        this.stateTimer -= dt;
        const count = Math.ceil(this.stateTimer);
        if (count > 0) {
          this.ui.countdown.textContent = count;
          this.ui.countdown.classList.add('visible');
        } else {
          this.ui.countdown.textContent = 'FIGHT!';
        }
        if (this.stateTimer <= -0.5) {
          this.ui.countdown.classList.remove('visible');
          this.state = STATES.PLAYING;
        }
        break;

      case STATES.PLAYING:
        this._updatePlaying(dt);
        break;

      case STATES.ROUND_OVER:
        this.stateTimer -= dt;
        this.particles.update(dt);
        if (this.stateTimer <= 0) {
          if (this.scores[0] >= ROUNDS_TO_WIN || this.scores[1] >= ROUNDS_TO_WIN) {
            this._showGameOver();
          } else {
            this._startCountdown();
          }
        }
        break;

      case STATES.GAME_OVER:
        if (input.isJustPressed(' ')) {
          this.ui.gameoverScreen.style.display = 'none';
          // Go back to difficulty select
          this.ui.difficultyScreen.classList.remove('hidden');
          this.state = STATES.DIFFICULTY_SELECT;
        }
        break;
    }

    // Dynamic camera
    this._updateCamera(dt);

    this.renderer.render(this.scene, this.camera);
  }

  _updateCamera(dt) {
    if (this.state === STATES.PLAYING || this.state === STATES.COUNTDOWN) {
      const mid = new THREE.Vector3()
        .addVectors(this.player1.position, this.player2.position)
        .multiplyScalar(0.5);

      const driftX = THREE.MathUtils.clamp(mid.x * 0.3, -3, 3);
      const driftZ = THREE.MathUtils.clamp(mid.z * 0.2, -2, 2);

      const playerDist = this.player1.position.distanceTo(this.player2.position);
      const zoomOffset = THREE.MathUtils.clamp((playerDist - 8) * 0.3, -2, 4);

      this._cameraTarget.set(
        this.baseCameraPos.x + driftX,
        this.baseCameraPos.y + zoomOffset * 0.5,
        this.baseCameraPos.z + zoomOffset
      );

      this.camera.position.lerp(this._cameraTarget, 3 * dt);
      this._cameraLookAt.set(driftX * 0.5, 0, driftZ * 0.5);
    } else {
      this.camera.position.lerp(this.baseCameraPos, 2 * dt);
      this._cameraLookAt.lerp(new THREE.Vector3(0, 0, 0), 2 * dt);
    }

    let shakeX = 0, shakeY = 0;
    if (this.shakeIntensity > 0) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= this.shakeDecay;
      if (this.shakeIntensity < 0.01) this.shakeIntensity = 0;
    }

    this.camera.lookAt(
      this._cameraLookAt.x + shakeX,
      this._cameraLookAt.y + shakeY,
      this._cameraLookAt.z
    );
  }

  _updatePlaying(dt) {
    // Update AI before players
    this.ai.update(dt, this.player2, this.player1, this.spawner.aliens, this.spawner.asteroids);

    // Update players
    for (const p of this.players) {
      p.update(dt);
    }

    // Collisions
    const allEntities = [...this.players.filter(p => p.isAlive), ...this.spawner.aliens.filter(a => a.isAlive)];
    this.collisions.pushApart(allEntities);

    // Combat
    this.combat.update(this.players, this.spawner.aliens);

    // Spawner
    this.spawner.update(dt, this.players, (intensity) => {
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    });

    // Particles
    this.particles.update(dt);

    // Update HUD
    this._updateHealthUI();

    // Check for round end
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (!p.isAlive) {
        this.particles.spawnPlayerDeath(
          p.position.clone().setY(Math.max(p.position.y, ARENA_SURFACE_Y)),
          p.color
        );
        const winner = i === 0 ? 1 : 0;
        this._endRound(winner);
        break;
      }
    }

    // Alert timer
    if (this._alertTimer > 0) {
      this._alertTimer -= dt;
      if (this._alertTimer <= 0) {
        this.ui.alertMessage.classList.remove('visible');
      }
    }
  }

  _startCountdown() {
    this.state = STATES.COUNTDOWN;
    this.stateTimer = COUNTDOWN_DURATION;
    this.spawner.reset();
    this.player1.reset(-6, 0);
    this.player2.reset(6, 0);
    this._setHUDVisible(true);
    this._updateHealthUI();
  }

  _endRound(winnerIdx) {
    this.scores[winnerIdx]++;
    this._updateScoreUI();
    this.roundWinner = winnerIdx;
    this.state = STATES.ROUND_OVER;
    this.stateTimer = ROUND_END_DELAY;

    const loserIdx = winnerIdx === 0 ? 1 : 0;
    const msg = this.players[loserIdx].position.y < -5
      ? 'RING OUT!' : `PLAYER ${winnerIdx + 1} WINS ROUND!`;
    this._showAlert(msg);
  }

  _showGameOver() {
    this.state = STATES.GAME_OVER;
    const winner = this.scores[0] >= ROUNDS_TO_WIN ? 0 : 1;
    const label = winner === 0 ? 'YOU WIN!' : 'AI WINS!';
    this.ui.winnerText.textContent = label;
    this.ui.winnerText.style.color = winner === 0 ? '#00ccff' : '#ff4444';
    this.ui.gameoverScreen.style.display = 'flex';
    this._setHUDVisible(false);
  }

  _hidePlayersForTitle() {
    this.player1.group.visible = false;
    this.player2.group.visible = false;
  }

  _setHUDVisible(visible) {
    const display = visible ? '' : 'none';
    this.ui.p1HealthContainer.style.display = display;
    this.ui.p2HealthContainer.style.display = display;
    document.getElementById('round-score').style.display = display;
  }

  _updateHealthUI() {
    const p1Pct = (this.player1.health / this.player1.maxHealth) * 100;
    const p2Pct = (this.player2.health / this.player2.maxHealth) * 100;
    this.ui.p1HealthFill.style.width = p1Pct + '%';
    this.ui.p2HealthFill.style.width = p2Pct + '%';

    this.ui.p1HealthContainer.classList.toggle('health-low', p1Pct < 30);
    this.ui.p2HealthContainer.classList.toggle('health-low', p2Pct < 30);
  }

  _updateScoreUI() {
    this.ui.p1ScoreDots.forEach((dot, i) => dot.classList.toggle('won', i < this.scores[0]));
    this.ui.p2ScoreDots.forEach((dot, i) => dot.classList.toggle('won', i < this.scores[1]));
  }

  _showAlert(msg) {
    this.ui.alertMessage.textContent = msg;
    this.ui.alertMessage.classList.add('visible');
    this._alertTimer = 2;
  }
}
