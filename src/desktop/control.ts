import type { PermissionManager } from '../security/PermissionManager.js';
import type { SettingsManager } from '../settings/SettingsManager.js';

/** What "Allow computer control" covers. */
const HANDS = ['DESKTOP_CONTROL', 'BROWSER_CONTROL'] as const;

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
