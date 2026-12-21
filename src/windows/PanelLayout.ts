import { placeWindow, scaleAbout, type Box, type Viewport } from './geometry.js';

/**
 * Where Victor's own floating panels are, and how big.
 *
 * Held outside the components because a panel now has more than one thing
 * moving it. A pointer dragging its title bar was the only one while this
 * lived in `useState`; a hand pinching it is another, and so is Victor being
 * asked to tidy the screen. State that only one of those can see is state the
 * others will fight with.
 *
 * Deliberately not `SpatialScene`. That models images on a stage - an asset
 * id, a source URL, a scale and a rotation, in normalised coordinates over a
 * camera view. A panel has content rather than a source, a size in pixels
 * rather than a scale, no rotation, and lives over the whole application.
 * The two were kept apart when the panel was written and the reason has not
 * changed.
 */

export interface PanelBox extends Box {
  name: string;
}

const DEFAULT_SIZE = { width: 320, height: 240 };

export class PanelLayout {
  #boxes = new Map<string, Box>();
  #focused: string | null = null;
  readonly #listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch {
        // A broken listener must not corrupt layout state.
      }
    }
  }

  /** The panel a gesture or a command acts on when none is named. */
  get focused(): string | null {
    return this.#focused;
  }

  focus(name: string | null): void {
    if (this.#focused === name) return;
    this.#focused = name;
    this.#notify();
  }

  get(name: string): Box | undefined {
    return this.#boxes.get(name);
  }

  get panels(): readonly PanelBox[] {
    return [...this.#boxes].map(([name, box]) => ({ name, ...box }));
  }

  /**
   * Register a panel's opening geometry, once.
   *
   * Opening a panel that is already open must not move it back to where it
   * started - that would undo wherever the user had put it, which is the one
   * thing a position is for.
   */
  open(name: string, initial: Partial<Box>, viewport: Viewport): Box {
    const existing = this.#boxes.get(name);
    if (existing) {
      this.focus(name);
      return existing;
    }

    const box = placeWindow(
      {
        x: initial.x ?? 120,
        y: initial.y ?? 120,
        width: initial.width ?? DEFAULT_SIZE.width,
        height: initial.height ?? DEFAULT_SIZE.height,
      },
      viewport,
    );
    this.#boxes.set(name, box);
    this.#focused = name;
    this.#notify();
    return box;
  }

  close(name: string): void {
    if (!this.#boxes.delete(name)) return;
    if (this.#focused === name) this.#focused = null;
    this.#notify();
  }

  /** Move and resize together, because a gesture often does both. */
  place(name: string, box: Box, viewport: Viewport): void {
    const existing = this.#boxes.get(name);
    if (!existing) return;
    const next = placeWindow(box, viewport);
    if (
      next.x === existing.x &&
      next.y === existing.y &&
      next.width === existing.width &&
      next.height === existing.height
    ) {
      return;
    }
    this.#boxes.set(name, next);
    this.#notify();
  }

  move(name: string, x: number, y: number, viewport: Viewport): void {
    const existing = this.#boxes.get(name);
    if (!existing) return;
    this.place(name, { ...existing, x, y }, viewport);
  }

  /** Scale about the centre, for the two-handed gesture. */
  scale(name: string, factor: number, viewport: Viewport): void {
    const existing = this.#boxes.get(name);
    if (!existing) return;
    this.place(name, scaleAbout(existing, factor, viewport), viewport);
  }

  /** The panel under a point, topmost last-opened first. */
  at(point: { x: number; y: number }): string | null {
    const entries = [...this.#boxes].reverse();
    for (const [name, box] of entries) {
      if (
        point.x >= box.x &&
        point.x <= box.x + box.width &&
        point.y >= box.y &&
        point.y <= box.y + box.height
      ) {
        return name;
      }
    }
    return null;
  }
}
