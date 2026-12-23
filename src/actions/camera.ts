import { VictorError } from '../core/VictorError.js';
import type { CameraManager } from '../camera/CameraManager.js';
import type { ActionDefinition } from './action.js';

/**
 * Turning the camera on and off by asking.
 *
 * You said: "if I tell it to open the camera, close the camera [...] I want
 * it to have access to do that." Until now the camera could only be reached
 * by finding the control in the interface.
 *
 * No confirmation on either. You asked for it in the same breath, so a
 * dialog would only be asking whether you meant what you just said. The
 * indicator is the honest safeguard here and it already exists: it is driven
 * by CAMERA_STARTED, which is emitted only once a live stream exists, so it
 * cannot claim the camera is off while it is running.
 *
 * `camera.open` still declares the CAMERA permission, so the normal grant
 * applies. Closing declares none: nobody should need permission to stop
 * being filmed.
 */

function openCamera(camera: CameraManager): ActionDefinition {
  return {
    id: 'camera.open',
    label: 'Open the camera',
    group: 'media',
    summary: 'Turn the camera on. The camera indicator appears while it is live.',
    parameters: {},
    permission: 'CAMERA',
    confirmation: 'none',
    reversible: true,
    appliesTo: ['none'],
    describe: () => 'Turn the camera on.',
    run: async () => {
      // Said rather than attempted. Starting a camera that is blocked fails
      // with a browser error nobody can act on; the blocker names the actual
      // obstacle.
      const blocker = camera.blocker();
      if (blocker !== null) {
        throw new VictorError('CAPABILITY_UNAVAILABLE', blocker, {
          technical: `CameraManager.blocker(): ${blocker}`,
        });
      }

      if (camera.state === 'live') {
        return { message: 'The camera is already on.' };
      }

      await camera.start();
      return { message: 'The camera is on.' };
    },
  };
}

function closeCamera(camera: CameraManager): ActionDefinition {
  return {
    id: 'camera.close',
    label: 'Close the camera',
    group: 'media',
    summary: 'Turn the camera off.',
    parameters: {},
    // Stopping needs no permission. Requiring one to stop being filmed
    // would be the wrong way round.
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: ['none'],
    describe: () => 'Turn the camera off.',
    run: async () => {
      if (camera.state === 'off') {
        return { message: 'The camera is already off.' };
      }

      camera.stop('asked');
      return { message: 'The camera is off.' };
    },
  };
}

export function cameraActions(camera: CameraManager): ActionDefinition[] {
  return [openCamera(camera), closeCamera(camera)];
}
