import { EventBus as TypedEventBus } from '@hx/core';
import type { VictorEventMap } from './events.js';

/**
 * Victor's event bus: the shared mechanism, bound to Victor's own catalogue.
 *
 * The bus itself lives in `@hx/core` and knows nothing about Victor. This file
 * is where the two meet, and it exists so that the catalogue stays here, with
 * the application that owns it. AXUM binds the same class to its own map and
 * the two cannot see each other's events — adding an AXUM event is not an edit
 * to Victor's catalogue, and a Victor event name is not in scope inside AXUM.
 *
 * Declared as a subclass rather than a type alias because `EventBus` is used
 * both as a value (`new EventBus()`) and as a type annotation across twenty-odd
 * files. A subclass satisfies both, so the extraction changed no call site.
 */
export class EventBus extends TypedEventBus<VictorEventMap> {}

export type { EventBusLogger, EventBusOptions, Unsubscribe } from '@hx/core';

/** Victor-bound handler type, for modules that name it explicitly. */
export type VictorEventHandler<K extends keyof VictorEventMap> = (
  payload: VictorEventMap[K],
) => void;
