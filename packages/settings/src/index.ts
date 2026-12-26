/**
 * @hx/settings — the settings machinery, not the settings.
 *
 * A settings key is a product decision: Victor has a camera, gestures and a
 * relay; AXUM will not have the same list. What both need is identical —
 * declare a field once and get a type, a default, validation of untrusted
 * persisted data, a migration seam, and somewhere for the interface to read
 * its label from.
 *
 * So the field descriptors, the coercion rules and the manager live here, and
 * each application declares its own schema and binds its own manager. The
 * schema is a parameter to everything in this package rather than a module
 * constant, which is precisely what it was before: a constant meant a second
 * product would have validated its settings against the first product's keys
 * and repaired every one of them to a default it never declared.
 */
export type {
  BooleanField,
  EnumField,
  NumberField,
  StringField,
  AnyField,
  AnySchema,
  KeyOf,
  FieldValue,
  ValuesOf,
} from './fields.js';

export { keysOf, getDefaults, coerceSetting, validateSettings } from './validate.js';
export type { ValidationReport } from './validate.js';

export { SettingsManager } from './SettingsManager.js';
export type { SettingsManagerOptions, SettingsListener } from './SettingsManager.js';
