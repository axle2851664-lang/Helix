/**
 * When Victor last looked at the screen.
 *
 * Noted by whatever did the looking, at the moment it looked, so the light in
 * the corner is about something that happened.
 */
export class Glances {
  readonly #listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  note(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}
