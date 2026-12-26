import { SettingsManager as SchemaSettingsManager } from '@hx/settings';
import type { Logger } from '@hx/core';
import type { KeyValueStore } from '@hx/storage';
import type { EventBus } from '../core/EventBus.js';
import { SETTINGS_SCHEMA, type VictorSettings, type SettingsKey, type SettingsSchema } from './schema.js';

export interface SettingsManagerOptions {
  store: KeyValueStore;
  logger: Logger;
  bus?: EventBus;
}

/**
 * Victor's settings manager: the shared machinery bound to Victor's schema.
 *
 * A subclass rather than a type alias, for the same reason `EventBus` is one:
 * `SettingsManager` is used both as a value (`new SettingsManager(...)`) and as
 * a type annotation across the application, and a subclass satisfies both. That
 * is what let the extraction change no call site — `settings.get('theme')` is
 * still checked against Victor's keys, and a key AXUM adds to its own schema is
 * still a compile error here.
 *
 * It also translates between the two announcement shapes. The package takes an
 * `onChanged` callback, because a shared package should not have to know an
 * event name that both applications' catalogues must then carry; Victor wires
 * that callback to `SETTINGS_CHANGED` on its own bus, which is what the rest of
 * the application already listens to.
 */
export class SettingsManager extends SchemaSettingsManager<SettingsSchema> {
  constructor(options: SettingsManagerOptions) {
    const bus = options.bus;
    super({
      schema: SETTINGS_SCHEMA,
      appName: 'Victor',
      store: options.store,
      logger: options.logger,
      ...(bus ? { onChanged: (keys: string[]) => bus.emit('SETTINGS_CHANGED', { keys }) } : {}),
    });
  }
}

export type SettingsListener = (settings: VictorSettings, changed: SettingsKey[]) => void;
