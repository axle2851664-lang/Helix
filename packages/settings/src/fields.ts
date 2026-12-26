/**
 * Field descriptors: one declaration that yields a type, a default, runtime
 * validation and a place in the interface.
 *
 * These are the machinery, not the contents. Victor's own schema lives in
 * `src/settings/schema.ts` and AXUM will have its own; neither belongs here,
 * because a settings key is a product decision and the two products do not
 * have the same settings.
 *
 * `Section` is a type parameter rather than a fixed union for the same reason.
 * Victor groups settings under `appearance`, `voice`, `camera`, `vision`,
 * `gestures`, `providers`, `relay`, `storage`, `privacy` and `advanced`; those
 * are Victor's screens. An application passes its own union and keeps the
 * compile-time check that a field's section is one it actually renders.
 */

interface BaseField<T, Section extends string> {
  section: Section;
  label: string;
  description?: string;
  default: T;
}

export interface BooleanField<Section extends string = string>
  extends BaseField<boolean, Section> {
  kind: 'boolean';
}

export interface EnumField<T extends string, Section extends string = string>
  extends BaseField<T, Section> {
  kind: 'enum';
  options: readonly T[];
  /** Labels shown in the interface, keyed by option value. */
  optionLabels?: Readonly<Record<T, string>>;
}

export interface NumberField<Section extends string = string> extends BaseField<number, Section> {
  kind: 'number';
  min: number;
  max: number;
  step?: number;
  unit?: string;
}

export interface StringField<Section extends string = string> extends BaseField<string, Section> {
  kind: 'string';
  maxLength: number;
  placeholder?: string;
  /** Marks a field that names a location, for portability checks. */
  isPath?: boolean;
}

/** Any field, over any section vocabulary. */
export type AnyField<Section extends string = string> =
  | BooleanField<Section>
  | EnumField<string, Section>
  | NumberField<Section>
  | StringField<Section>;

/**
 * Any schema: keys to field descriptors.
 *
 * `Readonly<Record<...>>` rather than an interface constraint, because a real
 * schema is declared `as const satisfies` this and so arrives as a readonly
 * object type, not as an interface.
 */
export type AnySchema = Readonly<Record<string, AnyField>>;

/** The keys of a schema, as strings. */
export type KeyOf<Schema extends AnySchema> = Extract<keyof Schema, string>;

/** Derives a field's value type from its descriptor. */
export type FieldValue<F> = F extends { kind: 'boolean' }
  ? boolean
  : F extends { kind: 'number' }
    ? number
    : F extends { kind: 'enum'; options: readonly (infer O)[] }
      ? O
      : F extends { kind: 'string' }
        ? string
        : never;

/** The settings record a schema describes: every key, at its own value type. */
export type ValuesOf<Schema extends AnySchema> = {
  -readonly [K in keyof Schema]: FieldValue<Schema[K]>;
};
