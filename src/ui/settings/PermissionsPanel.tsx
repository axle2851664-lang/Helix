import { useEffect, useState } from 'react';
import type { PermissionEntry } from '../../security/PermissionManager.js';
import { useVictor } from '../VictorProvider.js';

/**
 * What Victor has been allowed and refused, and changing either.
 *
 * Without this a "Not now" was for good: he never asks twice about something
 * he was told no to, and there was nowhere to say otherwise.
 */
const SAYS: Readonly<Record<string, string>> = { granted: 'Allowed', denied: 'Not allowed', revoked: 'Taken back', requested: 'Asking now' };

export function PermissionsPanel() {
  const { permissions } = useVictor();
  const [entries, setEntries] = useState<readonly PermissionEntry[]>(() => permissions.list());
  useEffect(() => permissions.subscribe((next) => setEntries(next)), [permissions]);

  const decided = entries.filter((entry) => entry.record.state !== 'not-granted');
  return (
    <section className="victor-panel victor-settings__section">
      <div className="victor-settings__head">
        <h2 className="victor-panel__title">Permissions</h2>
      </div>
      <p className="victor-settings__note">
        {decided.length === 0
          ? 'You have not been asked for anything yet. Victor asks the first time he needs something.'
          : 'What you have answered so far. Victor asks about the rest the first time he needs it.'}
      </p>
      {decided.map(({ descriptor, record }) => {
        const allowed = record.state === 'granted';
        return (
          <div className="victor-setting" key={descriptor.id}>
            <div className="victor-setting__text">
              <span className="victor-setting__label">{descriptor.label}</span>
              <p className="victor-setting__desc">{descriptor.description}</p>
            </div>
            <div className="victor-setting__control victor-permission">
              <span className={`victor-permission__is${allowed ? ' victor-permission__is--yes' : ''}`}>{SAYS[record.state]}</span>
              <button
                type="button"
                className="hx-btn"
                aria-label={`${allowed ? 'Take back' : 'Allow'}: ${descriptor.label}`}
                onClick={() => void (allowed ? permissions.revoke(descriptor.id) : permissions.grant(descriptor.id, 'Allowed in Settings.'))}
              >
                {allowed ? 'Take back' : 'Allow'}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
