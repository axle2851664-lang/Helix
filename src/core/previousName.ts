/**
 * The name this assistant had before it was Victor.
 *
 * This is the only place in the TypeScript it still appears, and it is here so
 * that nothing saved under it is lost: the database it named, the speaker in
 * saved conversations, and the marker on exported backups. Nothing it is used
 * for is ever shown, and nothing new is written under it.
 *
 * Once no computer or backup file from before the change matters, this file
 * and what uses it can go.
 */
export const PREVIOUS_NAME = 'helix';

const BINARY = `__${PREVIOUS_NAME}Binary`;

/**
 * Rewrite one stored value from the old name to the new.
 *
 * Only fields Victor itself wrote. What a person typed is theirs, so a memory
 * or message that mentions the old name still says what they said.
 */
export function upgradeStored(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(upgradeStored);
  if (typeof value !== 'object' || value === null) return value;
  // Files and buffers are carried across as they are.
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, held]): [string, unknown] => {
      if (key === 'role' && held === PREVIOUS_NAME) return [key, 'victor'];
      if (key === 'format' && held === `${PREVIOUS_NAME}.backup`) return [key, 'victor.backup'];
      if (key === 'wakeWord' && String(held).trim().toLowerCase() === PREVIOUS_NAME) {
        return [key, 'Victor'];
      }
      return [key === BINARY ? '__victorBinary' : key, upgradeStored(held)];
    }),
  );
}
