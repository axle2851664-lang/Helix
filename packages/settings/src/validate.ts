import { VictorError } from '@hx/core';
import type { AnyField, AnySchema, KeyOf, ValuesOf } from './fields.js';

/**
 * Validation and coercion against a schema.
 *
 * Persisted settings are untrusted input: they can be stale, hand-edited, or
 * written by an older build. Every value is checked on load, and a value that
 * cannot be used degrades to the field's default rather than breaking startup.
 *
 * The schema is a parameter to every function here. It used to be a module
 * constant, which is what made this file one application's rather than shared:
 * a second product would have validated its settings against the first
 * product's keys and repaired every one of them to a default it had never
 * declared.
 */

export function keysOf<Schema extends AnySchema>(schema: Schema): KeyOf<Schema>[] {
  return Object.keys(schema) as KeyOf<Schema>[];
}

export function getDefaults<Schema extends AnySchema>(schema: Schema): ValuesOf<Schema> {
  const out = {} as Record<string, unknown>;
  for (const key of keysOf(schema)) {
    out[key] = schema[key]?.default;
  }
  return out as ValuesOf<Schema>;
}

/**
 * Validate and coerce one value against its field descriptor.
 *
 * `valid` reports whether the stored value was usable as it stood, which is
 * what lets a caller log a repair rather than apply it silently.
 */
export function coerceSetting<Schema extends AnySchema, K extends KeyOf<Schema>>(
  schema: Schema,
  key: K,
  value: unknown,
): { value: ValuesOf<Schema>[K]; valid: boolean } {
  // A key the schema does not define is a programming error, and it used to
  // surface as "Cannot read properties of undefined (reading 'default')" from
  // inside this function. The key type makes it unreachable from typed call
  // sites; it is reachable from a cast, from JavaScript, and from a key read
  // off persisted data by a caller that skipped validateSettings.
  const field = schema[key] as AnyField | undefined;
  if (!field) {
    throw new VictorError('VALIDATION_FAILED', 'That setting does not exist.', {
      technical: 'coerceSetting: no field named "' + String(key) + '" in this schema.',
    });
  }
  const fallback = field.default as ValuesOf<Schema>[K];

  switch (field.kind) {
    case 'boolean':
      return typeof value === 'boolean'
        ? { value: value as ValuesOf<Schema>[K], valid: true }
        : { value: fallback, valid: false };

    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { value: fallback, valid: false };
      }
      // Out-of-range values clamp rather than reset: someone who stored 900 GB
      // means "as much as possible", not "back to default".
      const clamped = Math.min(field.max, Math.max(field.min, value));
      return { value: clamped as ValuesOf<Schema>[K], valid: clamped === value };
    }

    case 'enum':
      return typeof value === 'string' && (field.options as readonly string[]).includes(value)
        ? { value: value as ValuesOf<Schema>[K], valid: true }
        : { value: fallback, valid: false };

    case 'string': {
      if (typeof value !== 'string') return { value: fallback, valid: false };
      if (value.length > field.maxLength) {
        return { value: value.slice(0, field.maxLength) as ValuesOf<Schema>[K], valid: false };
      }
      return { value: value as ValuesOf<Schema>[K], valid: true };
    }

    default: {
      // Exhaustiveness guard: a new field kind must be handled above.
      const never: never = field;
      void never;
      return { value: fallback, valid: false };
    }
  }
}

export interface ValidationReport<Schema extends AnySchema> {
  settings: ValuesOf<Schema>;
  /** Keys whose stored value was missing, invalid, clamped or truncated. */
  repaired: KeyOf<Schema>[];
  /** Keys present in stored data that the schema no longer defines. */
  unknown: string[];
}

/** Validate an arbitrary persisted object into a complete settings record. */
export function validateSettings<Schema extends AnySchema>(
  schema: Schema,
  input: unknown,
): ValidationReport<Schema> {
  const source = (typeof input === 'object' && input !== null ? input : {}) as Record<
    string,
    unknown
  >;
  const settings = {} as Record<string, unknown>;
  const repaired: KeyOf<Schema>[] = [];
  const keys = keysOf(schema);

  for (const key of keys) {
    if (!(key in source)) {
      // A key absent from an older file is filled in, not treated as damage.
      settings[key] = schema[key]?.default;
      continue;
    }
    const result = coerceSetting(schema, key, source[key]);
    settings[key] = result.value;
    if (!result.valid) repaired.push(key);
  }

  const known = new Set<string>(keys);
  const unknown = Object.keys(source).filter((key) => !known.has(key));

  return { settings: settings as ValuesOf<Schema>, repaired, unknown };
}
