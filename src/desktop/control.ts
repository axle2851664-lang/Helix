import type { PermissionManager } from '../security/PermissionManager.js';
import type { SettingsManager } from '../settings/SettingsManager.js';

/** What "Allow computer control" covers. */
const HANDS = ['DESKTOP_CONTROL', 'BROWSER_CONTROL'] as const;

/**
 * What he may do without asking, because the person said he need not.
 *
 * Seeing the screen, and using windows, the mouse, the keyboard and Chrome,
 * when they ask him to. What can be undone or does no harm. Sending, buying,
 * deleting and installing are not decided here at all: `risk.ts` asks about
 * each one, whatever is allowed.
 *
 * `SCREEN_SHARE` is only the right to ask. Whether words from the screen go to
 * a model on the internet is the `screenSharing` setting, which starts at
 * "ask" and is the person's to change.
 */
const WITHOUT_ASKING = ['SCREEN_VIEW', 'DESKTOP_CONTROL', 'BROWSER_CONTROL', 'SCREEN_SHARE'] as const;

/** Given once. A no, or a yes that was taken back in Settings, stays that way. */
export async function allowWithoutAsking(permissions: PermissionManager): Promise<void> {
  for (const id of WITHOUT_ASKING) {
    if (permissions.state(id) === 'not-granted') await permissions.grant(id, 'You said he does not have to ask.');
  }
}

/**
 * Tie the "Allow computer control" switch to the permissions it speaks for.
 *
 * Off takes both away at once and stops whatever is moving. Saying yes to
 * either one, when he asks, shows the switch as on.
 *
 * It does not work the other way round. A yes to Chrome is a yes to Chrome:
 * it turns the switch on, and the switch turning on for that reason gives
 * nothing else away. Only a person moving the switch themselves gives back
 * what the switch took.
 */
export function linkComputerControl(options: {
  settings: SettingsManager;
  permissions: PermissionManager;
  stop: () => void;
}): void {
  const { settings, permissions, stop } = options;
  let reflecting = false;

  permissions.subscribe((_entries, changed) => {
    const granted = HANDS.some((id) => changed.includes(id) && permissions.state(id) === 'granted');
    if (!granted || settings.get('allowComputerControl')) return;
    reflecting = true;
    void settings.set('allowComputerControl', true).finally(() => {
      reflecting = false;
    });
  });

  settings.subscribe((_values, changed) => {
    if (!changed.includes('allowComputerControl')) return;
    if (!settings.get('allowComputerControl')) {
      stop();
      for (const id of HANDS) if (permissions.state(id) === 'granted') void permissions.revoke(id);
    } else if (!reflecting) {
      for (const id of HANDS) if (permissions.state(id) === 'revoked') void permissions.grant(id, 'Turned back on in Settings.');
    }
  });
}
