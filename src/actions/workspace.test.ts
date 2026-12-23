import { describe, expect, it } from 'vitest';
import { workspaceActions } from './workspace.js';
import { describeTools, toToolName } from '../agent/tools.js';
import { EventBus } from '../core/EventBus.js';
import { WORKSPACE_LIST } from '../ui/workspaces/registry.js';
import type { ActionDefinition } from './action.js';

/**
 * Opening and closing Victor's own screens.
 *
 * "open up anything, close anything, I want it to have access to do that."
 */

function harness() {
  const bus = new EventBus();
  const asked: string[] = [];
  bus.on('WORKSPACE_REQUESTED', ({ workspace }) => asked.push(workspace));
  const actions = workspaceActions({ bus });
  const find = (id: string): ActionDefinition => {
    const action = actions.find((a) => a.id === id);
    if (!action) throw new Error(`no action ${id}`);
    return action;
  };
  return { bus, asked, actions, find };
}

describe('opening a screen', () => {
  it('asks for the screen by its id', async () => {
    const { find, asked } = harness();
    const result = await find('workspace.open').run({ name: 'settings' });
    expect(asked).toEqual(['settings']);
    expect(result.message).toContain('Settings');
  });

  /* The sidebar and the router already share these names. */
  it('understands the names a person would say', async () => {
    const { find, asked } = harness();
    await find('workspace.open').run({ name: 'open the settings screen please' });
    expect(asked).toEqual(['settings']);
  });

  it('refuses a screen that does not exist, rather than going somewhere', async () => {
    const { find, asked } = harness();
    await expect(find('workspace.open').run({ name: 'the pancake room' })).rejects.toThrow(
      'no "the pancake room" screen',
    );
    expect(asked).toEqual([]);
  });

  /*
    A declared-but-unbuilt screen opens blank, which reads as Victor
    having broken rather than as the screen not existing yet.
  */
  it('refuses a screen that is declared but not built', async () => {
    const unbuilt = WORKSPACE_LIST.find((entry) => !entry.implemented);
    if (!unbuilt) return; // Everything is built; nothing to guard.
    const { find, asked } = harness();
    await expect(find('workspace.open').run({ name: unbuilt.id })).rejects.toThrow('not built yet');
    expect(asked).toEqual([]);
  });

  it('does not stop to confirm a screen change', () => {
    const { find } = harness();
    expect(find('workspace.open').confirmation).toBe('none');
    expect(find('workspace.open').permission).toBeNull();
  });
});

describe('closing a screen', () => {
  it('goes back to the home screen', async () => {
    const { find, asked } = harness();
    const result = await find('workspace.close').run({});
    expect(asked).toEqual(['home']);
    expect(result.message).toContain('home');
  });
});

describe('saying what there is', () => {
  it('lists only screens that are actually built', async () => {
    const { find } = harness();
    const result = await find('workspace.list').run({});
    const unbuilt = WORKSPACE_LIST.filter((entry) => !entry.implemented);
    for (const entry of unbuilt) {
      expect(result.message).not.toContain(entry.title);
    }
    expect(result.message).toContain('Settings');
  });
});

describe('the agent can actually reach them', () => {
  it('all three are offered to the model', () => {
    const { actions } = harness();
    const names = describeTools(actions).map((tool) => tool.function.name);
    expect(names).toContain(toToolName('workspace.open'));
    expect(names).toContain(toToolName('workspace.close'));
    expect(names).toContain(toToolName('workspace.list'));
  });

  it('the open tool requires a name', () => {
    const { find } = harness();
    const tool = describeTools([find('workspace.open')])[0];
    expect(tool?.function.parameters.required).toContain('name');
  });
});
