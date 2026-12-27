import type { ActionDefinition } from './action.js';

/**
 * Victor knowing which of his own credentials are set, without knowing
 * any of them.
 *
 * The other half of "not the passwords, but at least know they are
 * filled out". Without this, asked "is my Mistral key set?", Victor
 * either guesses or tries a request and reads the failure - and a
 * failure means "no key" and "wrong key" and "no network" all at once.
 *
 * Returns booleans. There is no shape of this action that returns a
 * value, no parameter that asks for one, and nothing here ever reads
 * one: it asks `has(id)`, which answers yes or no. A credential cannot
 * leak through an interface that cannot express it.
 */
export interface CredentialView {
  providers: ReadonlyArray<{ id: string; name: string }>;
  /** Whether a credential is stored. Never what it is. */
  has(id: string): boolean;
  /** Every key there can be, voice and search among them. Null where they cannot be seen. */
  all?(): Promise<ReadonlyArray<{ id: string; name: string; configured: boolean }> | null>;
}

export function credentialActions(view: CredentialView): ActionDefinition[] {
  return [
    {
      id: 'credentials.status',
      label: 'Check which credentials are set',
      group: 'settings',
      summary:
        'Report which AI providers have an API key saved and which do not. Returns only whether each key is present, never the key itself.',
      parameters: {},
      permission: null,
      confirmation: 'none',
      reversible: true,
      appliesTo: ['none', 'panel'],
      describe: () => 'Check which AI providers have a key saved.',
      run: async () => {
        const rows = (await view.all?.()) ?? view.providers.map((provider) => ({
          id: provider.id,
          name: provider.name,
          configured: view.has(provider.id),
        }));

        const set = rows.filter((row) => row.configured);
        const missing = rows.filter((row) => !row.configured);

        const parts: string[] = [];
        if (set.length > 0) parts.push(`Set: ${set.map((row) => row.name).join(', ')}.`);
        if (missing.length > 0) {
          parts.push(`Not set: ${missing.map((row) => row.name).join(', ')}.`);
        }

        return {
          message: parts.length === 0 ? 'No providers are configured at all.' : parts.join(' '),
          data: rows,
        };
      },
    },
  ];
}
