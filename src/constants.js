export const PLAYER_HEALTH = 100;
export const PLAYER_SPEED = 8;
export const PLAYER_SPEED_ATTACKING = 2.4;
export const PLAYER_COLLISION_RADIUS = 0.5;
export const PLAYER_ACCELERATION = 40;
export const PLAYER_FRICTION = 12;

// Jump
export const JUMP_FORCE = 14;
export const MAX_JUMPS = 2; // double jump
export const AIR_CONTROL = 0.6; // reduced control in air

// Dash
export const DASH_SPEED = 25;
export const DASH_DURATION = 0.15;
export const DASH_COOLDOWN = 0.8;
export const DASH_IFRAMES = 0.12;

// Light attack combo
export const SWORD_DAMAGE = 12;
export const SWORD_DAMAGE_2 = 14;
export const SWORD_DAMAGE_3 = 20; // combo finisher
export const SWORD_RANGE = 2.5;
export const SWORD_ARC_DEGREES = 120;
export const SWORD_WINDUP = 0.12;
export const SWORD_SWING = 0.16;
export const SWORD_RECOVERY = 0.18;
export const SWORD_COOLDOWN = 0.08;
export const COMBO_WINDOW = 0.4; // time to press next attack for combo
export const MAX_COMBO = 3;

// Heavy attack
export const HEAVY_CHARGE_TIME = 0.6;
export const HEAVY_DAMAGE = 35;
export const HEAVY_KNOCKBACK_MULT = 2.5;
export const HEAVY_RANGE = 3.0;

// Air attack
export const AIR_ATTACK_DAMAGE = 18;
export const GROUND_POUND_DAMAGE = 22;
export const GROUND_POUND_RADIUS = 2.5;
export const GROUND_POUND_SPEED = 30;

export const KNOCKBACK_BASE = 5;
export const KNOCKBACK_DAMAGE_SCALE = 0.1;
export const KNOCKBACK_DECAY = 0.92;
export const INVULNERABILITY_TIME = 0.3;
export const FLINCH_DURATION = 0.3;
export const HIT_STOP_FRAMES = 3;

export const ASTEROID_DAMAGE = 25;
export const ASTEROID_KNOCKBACK = 8;
export const ASTEROID_SPAWN_MIN = 3;
export const ASTEROID_SPAWN_MAX = 6;
export const ASTEROID_SPEED = 15;
export const ASTEROID_RADIUS = 0.8;
export const ASTEROID_IMPACT_RADIUS = 3;
export const ASTEROID_WARNING_TIME = 1.5;

export const ALIEN_HEALTH = 40;
export const ALIEN_DAMAGE = 10;
export const ALIEN_SPEED = 3;
export const ALIEN_ATTACK_RANGE = 1.8;
export const ALIEN_ATTACK_COOLDOWN = 1.5;
export const ALIEN_SPAWN_INTERVAL = 8;
export const ALIEN_FIRST_SPAWN = 5;
export const ALIEN_MAX_COUNT = 3;
export const ALIEN_COLLISION_RADIUS = 0.5;

export const ARENA_RADIUS = 12;
export const ARENA_HEIGHT = 1.5;
export const ARENA_SURFACE_Y = ARENA_HEIGHT / 2;

export const GRAVITY = 30;
export const FALL_DEATH_Y = -20;
export const TEETER_DISTANCE = 1.5;

export const ROUNDS_TO_WIN = 3;
export const COUNTDOWN_DURATION = 3;
export const ROUND_END_DELAY = 2;

// Key bindings
export const P1_KEYS = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  attack: 'z', heavy: 'x', jump: ' ', dash: 'c'
};
// P2 keys are only used as virtual input identifiers for the AI
export const P2_KEYS = {
  up: 'ai_up', down: 'ai_down', left: 'ai_left', right: 'ai_right',
  attack: 'ai_attack', heavy: 'ai_heavy', jump: 'ai_jump', dash: 'ai_dash'
};
