const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'z', 'x', 'c', ' ',
]);

class InputManager {
  constructor() {
    this.keys = new Map();
    this.justPressed = new Set();
    this._prevKeys = new Set();

    window.addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.key)) e.preventDefault();
      this.keys.set(e.key, true);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.set(e.key, false);
    });
  }

  isDown(key) {
    return this.keys.get(key) === true;
  }

  isJustPressed(key) {
    return this.justPressed.has(key);
  }

  update() {
    this.justPressed.clear();
    for (const [key, pressed] of this.keys) {
      if (pressed && !this._prevKeys.has(key)) {
        this.justPressed.add(key);
      }
    }
    this._prevKeys.clear();
    for (const [key, pressed] of this.keys) {
      if (pressed) this._prevKeys.add(key);
    }
  }
}

export const input = new InputManager();
