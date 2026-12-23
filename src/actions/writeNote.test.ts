import { describe, expect, it, vi } from 'vitest';
import { builtinActions } from './builtin.js';
import { describeTools, toToolName } from '../agent/tools.js';
import type { ActionDefinition } from './action.js';

/**
 * Writing a note, title first.
 *
 * "If I tell it to write something in a notepad [...] it will ask me first
 * what to put in as a caption. And then as the note."
 *
 * The asking is not something this action does - it is something the model
 * is made to do, by both fields being required and the summary saying so.
 * A model handed an optional title writes its own, and a note filed under
 * a heading nobody chose is harder to find later than no note at all.
 */

function harness() {
  const saved: Array<{ title?: string; content: string }> = [];
  const notepad = {
    save: vi.fn(async (request: { title?: string; content: string }) => {
      saved.push(request);
      return { id: 'n1', title: request.title ?? '', content: request.content };
    }),
    get: vi.fn(async () => undefined),
    remove: vi.fn(async () => true),
  };

  const actions = builtinActions({
    settings: {} as never,
    knowledge: {} as never,
    memory: {} as never,
    notepad: notepad as never,
  });

  const write = actions.find((a: ActionDefinition) => a.id === 'notepad.write');
  if (!write) throw new Error('notepad.write was not registered');
  return { write, saved, notepad, actions };
}

describe('notepad.write', () => {
  it('saves the title and the note as given', async () => {
    const { write, saved } = harness();
    const result = await write.run({ title: 'Groceries', content: 'milk, bread' });
    expect(saved).toEqual([{ title: 'Groceries', content: 'milk, bread' }]);
    expect(result.message).toContain('Groceries');
  });

  it('trims what it is given rather than storing stray spacing', async () => {
    const { write, saved } = harness();
    await write.run({ title: '  Plans  ', content: '  call back  ' });
    expect(saved[0]).toEqual({ title: 'Plans', content: 'call back' });
  });

  /* A note with no body reads as Victor having lost the contents. */
  it('refuses an empty note instead of saving a bare title', async () => {
    const { write, saved } = harness();
    await expect(write.run({ title: 'Something', content: '   ' })).rejects.toThrow(
      'nothing to put in the note',
    );
    expect(saved).toEqual([]);
  });

  it('refuses a note with no title', async () => {
    const { write, saved } = harness();
    await expect(write.run({ title: '  ', content: 'the body' })).rejects.toThrow(
      'needs a title',
    );
    expect(saved).toEqual([]);
  });

  it('can be undone, so it does not stop to confirm', () => {
    const { write } = harness();
    expect(write.confirmation).toBe('none');
    expect(write.reversible).toBe(true);
  });
});

describe('the model is made to ask, rather than invent', () => {
  it('requires both the title and the note', () => {
    const { write } = harness();
    const tool = describeTools([write])[0];
    expect(tool?.function.parameters.required).toContain('title');
    expect(tool?.function.parameters.required).toContain('content');
  });

  it('tells the model in words to ask for them in order', () => {
    const { write } = harness();
    const said = describeTools([write])[0]?.function.description ?? '';
    expect(said).toContain('Ask the person what the title should be');
    expect(said).toContain('Do not invent');
  });

  it('is offered to the model as a tool', () => {
    const { actions } = harness();
    const names = describeTools(actions).map((tool) => tool.function.name);
    expect(names).toContain(toToolName('notepad.write'));
  });
});
