import { describe, expect, it, vi } from 'vitest';
import { cameraActions } from './camera.js';
import { describeTools, toToolName } from '../agent/tools.js';
import type { CameraManager } from '../camera/CameraManager.js';
import type { ActionDefinition } from './action.js';

/**
 * Opening and closing the camera by asking for it.
 *
 * "if I tell it to open the camera, close the camera [...] I want it to
 * have access to do that."
 */

function fakeCamera(state: 'off' | 'live' = 'off', blocker: string | null = null) {
  const calls: string[] = [];
  const camera = {
    state,
    blocker: () => blocker,
    start: vi.fn(async () => {
      calls.push('start');
      return {} as MediaStream;
    }),
    stop: vi.fn((reason: string) => {
      calls.push(`stop:${reason}`);
    }),
  } as unknown as CameraManager;
  return { camera, calls };
}

function find(actions: readonly ActionDefinition[], id: string): ActionDefinition {
  const action = actions.find((a) => a.id === id);
  if (!action) throw new Error(`no action ${id}`);
  return action;
}

describe('opening the camera', () => {
  it('actually starts it', async () => {
    const { camera, calls } = fakeCamera('off');
    const result = await find(cameraActions(camera), 'camera.open').run({});
    expect(calls).toContain('start');
    expect(result.message).toBe('The camera is on.');
  });

  it('does not restart one that is already on', async () => {
    const { camera, calls } = fakeCamera('live');
    const result = await find(cameraActions(camera), 'camera.open').run({});
    expect(calls).toEqual([]);
    expect(result.message).toContain('already on');
  });

  /* The blocker names the real obstacle; a raw browser error does not. */
  it('says what is in the way instead of failing obscurely', async () => {
    const { camera } = fakeCamera('off', 'No camera is connected.');
    await expect(find(cameraActions(camera), 'camera.open').run({})).rejects.toThrow(
      'No camera is connected.',
    );
  });

  it('asks for the camera permission', () => {
    const { camera } = fakeCamera();
    expect(find(cameraActions(camera), 'camera.open').permission).toBe('CAMERA');
  });

  it('does not stop to confirm what was just asked for', () => {
    const { camera } = fakeCamera();
    expect(find(cameraActions(camera), 'camera.open').confirmation).toBe('none');
  });
});

describe('closing the camera', () => {
  it('actually stops it', async () => {
    const { camera, calls } = fakeCamera('live');
    const result = await find(cameraActions(camera), 'camera.close').run({});
    expect(calls).toEqual(['stop:asked']);
    expect(result.message).toBe('The camera is off.');
  });

  it('says so when it was already off, rather than pretending to act', async () => {
    const { camera, calls } = fakeCamera('off');
    const result = await find(cameraActions(camera), 'camera.close').run({});
    expect(calls).toEqual([]);
    expect(result.message).toContain('already off');
  });

  /* Needing permission to stop being filmed would be the wrong way round. */
  it('needs no permission', () => {
    const { camera } = fakeCamera();
    expect(find(cameraActions(camera), 'camera.close').permission).toBeNull();
  });
});

describe('the agent can actually reach them', () => {
  it('both are offered to the model as tools', () => {
    const { camera } = fakeCamera();
    const tools = describeTools(cameraActions(camera));
    const names = tools.map((tool) => tool.function.name);
    expect(names).toContain(toToolName('camera.open'));
    expect(names).toContain(toToolName('camera.close'));
  });

  it('the model is told what each one does', () => {
    const { camera } = fakeCamera();
    const open = describeTools(cameraActions(camera)).find(
      (tool) => tool.function.name === toToolName('camera.open'),
    );
    expect(open?.function.description).toContain('camera');
  });
});
