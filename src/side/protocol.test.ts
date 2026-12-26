import { describe, expect, it } from 'vitest';
import { readAsk } from './protocol.js';

describe('what the side chat may ask', () => {
  it('takes what it is meant to send', () => {
    expect(readAsk({ do: 'say', text: '  hello ' })).toEqual({ do: 'say', text: 'hello' });
    expect(readAsk({ do: 'answer', id: 3, allowed: true })).toEqual({ do: 'answer', id: 3, allowed: true });
    expect(readAsk({ do: 'answer', id: 3, allowed: true, always: true })).toMatchObject({ always: true });
    expect(readAsk({ do: 'answer', id: 3, allowed: true, always: 'yes' })).toEqual({ do: 'answer', id: 3, allowed: true });
    expect(readAsk({ do: 'hello', extra: 1 })).toEqual({ do: 'hello' });
  });

  it.each([null, 'say', {}, { do: 'say' }, { do: 'say', text: '  ' }, { do: 'say', text: 'x'.repeat(20_001) },
    { do: 'answer', id: '3', allowed: true }, { do: 'answer', id: 3, allowed: 'yes' }, { do: 'answer', id: 3 }, { do: 'quit' }])(
    'takes nothing from %j', (value) => expect(readAsk(value)).toBeNull());
});
