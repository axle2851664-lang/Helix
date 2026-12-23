import { describe, expect, it } from 'vitest';
import { credentialActions, type CredentialView } from './credentials.js';

function view(configured: readonly string[]): CredentialView {
  return {
    providers: [
      { id: 'mistral', name: 'Mistral' },
      { id: 'gemini', name: 'Gemini' },
    ],
    has: (id) => configured.includes(id),
  };
}

const action = (configured: readonly string[]) => credentialActions(view(configured))[0]!;

describe('credentials.status', () => {
  it('says which are set and which are not', async () => {
    const result = await action(['mistral']).run({});
    expect(result.message).toContain('Set: Mistral.');
    expect(result.message).toContain('Not set: Gemini.');
  });

  it('reports booleans in its data', async () => {
    const result = await action(['mistral']).run({});
    expect(result.data).toEqual([
      { id: 'mistral', name: 'Mistral', configured: true },
      { id: 'gemini', name: 'Gemini', configured: false },
    ]);
  });

  it('handles none being set', async () => {
    const result = await action([]).run({});
    expect(result.message).toContain('Not set: Mistral, Gemini.');
    expect(result.message).not.toContain('Set: Mistral');
  });

  it('handles all being set', async () => {
    const result = await action(['mistral', 'gemini']).run({});
    expect(result.message).toContain('Set: Mistral, Gemini.');
    expect(result.message).not.toContain('Not set');
  });

  /*
    The guarantee is structural, not a matter of care: the action is
    only ever handed a yes/no question, so there is no value present to
    leak even by accident.
  */
  it('never receives a credential value in the first place', async () => {
    let askedFor: string[] = [];
    const action = credentialActions({
      providers: [{ id: 'mistral', name: 'Mistral' }],
      has: (id) => {
        askedFor.push(id);
        return true;
      },
    })[0]!;

    const result = await action.run({});
    expect(askedFor).toEqual(['mistral']);
    expect(JSON.stringify(result)).not.toMatch(/sk-|key[A-Za-z0-9]{8}/);
  });

  it('needs no permission, since it reveals nothing', () => {
    expect(action([]).permission).toBeNull();
  });

  it('asks for no parameters, so nothing can be smuggled in', () => {
    expect(action([]).parameters).toEqual({});
  });
});
