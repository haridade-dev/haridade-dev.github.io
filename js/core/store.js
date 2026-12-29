export class Store {
  #state;
  #listeners = new Map();

  constructor(initialState = {}) {
    this.#state = { ...initialState };
  }

  get(key) {
    return this.#state[key];
  }

  set(key, value) {
    if (Object.is(this.#state[key], value)) return;
    this.#state[key] = value;
    for (const listener of this.#listeners.get(key) ?? []) listener(value);
  }

  update(key, updater) {
    this.set(key, updater(this.#state[key]));
  }

  subscribe(key, listener) {
    if (!this.#listeners.has(key)) this.#listeners.set(key, new Set());
    this.#listeners.get(key).add(listener);
    return () => this.#listeners.get(key)?.delete(listener);
  }
}
