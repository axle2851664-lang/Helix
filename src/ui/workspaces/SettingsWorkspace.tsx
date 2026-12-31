import { PermissionsPanel } from '../settings/PermissionsPanel.js';
import { useState } from 'react';
import { useVictor, useSettings } from '../VictorProvider.js';
import { AddDevicePanel } from '../relay/AddDevicePanel.js';
import { PhoneListenerStatus } from '../relay/PhoneListenerStatus.js';
import { FoldersPanel } from '../settings/FoldersPanel.js';
import { LinkPanel } from '../settings/LinkPanel.js';
import { RelayPanel } from '../relay/RelayPanel.js';
import { KeysPanel } from '../settings/KeysPanel.js';
import { GeorgePanel } from '../settings/GeorgePanel.js';
import { ReportPanel } from '../settings/ReportPanel.js';
import { BrightnessPanel } from '../settings/BrightnessPanel.js';
import { ScreenPanel } from '../settings/ScreenPanel.js';
import { StartupPanel } from '../settings/StartupPanel.js';
import { VoicePanel } from '../settings/VoicePanel.js';
import { PasscodePanel } from '../settings/PasscodePanel.js';
import {
  SETTINGS_KEYS,
  SETTINGS_SCHEMA,
  type SettingsField,
  type SettingsKey,
  type SettingsSection,
} from '../../settings/schema.js';

/**
 * Settings, rendered directly from the schema (spec 15).
 *
 * Every control here is wired to real persisted state: changing one writes
 * through SettingsManager and survives a reload. Nothing on this screen is
 * decorative.
 */

const SECTION_ORDER: readonly SettingsSection[] = [
  'appearance',
  'voice',
  'camera',
  'vision',
  'gestures',
  'providers',
  'google',
  'relay',
  'storage',
  'privacy',
  'advanced',
];

const SECTION_LABELS: Record<SettingsSection, string> = {
  appearance: 'Appearance',
  voice: 'Voice',
  camera: 'Camera',
  vision: 'Vision',
  gestures: 'Hand tracking',
  providers: 'AI providers',
  google: 'Google account',
  relay: 'Phone',
  storage: 'Storage',
  privacy: 'Privacy',
  advanced: 'Advanced',
};

/**
 * Notes shown against sections whose settings describe capabilities that are
 * not built yet. Being explicit is the point: a user must not conclude from a
 * populated dropdown that the feature works.
 *
 * Which cuts both ways, and did. Voice and local inference were both still
 * described here as arriving in a later phase long after they started working,
 * so the screen was telling the user that a thing they could hear and read was
 * not built. A stale note is the same fault as an optimistic one - it just
 * fails in the direction nobody checks.
 */
const SECTION_NOTES: Partial<Record<SettingsSection, string>> = {
  voice:
    'Speech in and out both work. Which voice Victor speaks with depends on what is installed on this machine, and it will tell you which one it chose.',
  camera: 'The camera works, on the Gesture Control screen. It is only ever on while its indicator says so.',
  vision:
    'Give Victor a picture with the button beside the chat box, or paste one, and ask about it. With the camera on, ask him there what he sees. Whether he asks before sending one is under Privacy.',
  gestures: 'Hand tracking works, and runs on this machine. It is turned on from its own screen, with the camera. The provider below changes nothing yet.',
  providers:
    'Local inference works. Cloud providers need the desktop shell, because a key held in a web page is a leaked key.',
  google:
    'One connection, used by mail, calendar and documents. Victor asks for the narrowest scope that does each job - it cannot open documents you already have, and it has no way to delete mail. Needs the desktop app.',
  relay:
    'Your phone talks to Victor over Tailscale, on your own private network. Nothing is exposed to the internet, and pairing is a code you scan. Needs the desktop app.',
  storage: 'The ceiling is kept to when files are imported. What is used is on the Storage screen.',
};

/**
 * Which of the relay section's settings belong to the phone connection.
 *
 * The section holds two unrelated things - a phone on your own network, and a
 * mailbox Victor reads - and `relaySecret` is shared by both. It is listed here
 * because pairing writes it, and shown by the pairing panel rather than as a
 * field somebody is expected to fill in.
 */
function isPhoneSetting(key: SettingsKey): boolean {
  return (
    key === 'phoneListenerEnabled' ||
    key === 'phoneListenerPort' ||
    key === 'phoneAllowedRanges'
  );
}

export function SettingsWorkspace() {
  const { settings } = useVictor();
  const values = useSettings();
  const [busyKey, setBusyKey] = useState<SettingsKey | null>(null);

  const update = async (key: SettingsKey, value: unknown) => {
    setBusyKey(key);
    try {
      await settings.set(key, value as never);
    } finally {
      setBusyKey(null);
    }
  };

  const grouped = SECTION_ORDER.map((section) => ({
    section,
    // The ElevenLabs voice is edited beside its key, in the Keys panel. A second
    // box for it here would read as a second voice.
    keys: SETTINGS_KEYS.filter(
      (key) => SETTINGS_SCHEMA[key].section === section && key !== 'elevenLabsVoice1',
    ),
  })).filter((group) => group.keys.length > 0);

  return (
    <div className="victor-settings">
      {!settings.persistent && (
        <div className="victor-notice victor-notice--warn" role="alert">
          Victor cannot save settings right now. Changes will apply for this session only and will be
          lost when Victor closes.
        </div>
      )}

      {/*
        First, because it is what someone opens this screen to do - and
        because every "nothing happened" in this project so far has traced
        back to a key that never arrived.
      */}
      <KeysPanel />
      <GeorgePanel />
      <ReportPanel />
      <FoldersPanel />
      <StartupPanel />
      <BrightnessPanel />
      <ScreenPanel />
      <PermissionsPanel />
      <PasscodePanel />
      <VoicePanel />

      {grouped.map(({ section, keys }) => (
        <section className="victor-panel victor-settings__section" key={section}>
          <div className="victor-settings__head">
            <h2 className="victor-panel__title">{SECTION_LABELS[section]}</h2>
            <button
              type="button"
              className="victor-btn victor-btn--quiet"
              onClick={() => void settings.reset(section)}
            >
              Reset
            </button>
          </div>

          {SECTION_NOTES[section] && (
            <p className="victor-settings__note">{SECTION_NOTES[section]}</p>
          )}

          {(section === 'relay' ? keys.filter(isPhoneSetting) : keys).map((key) => (
            <SettingRow
              key={key}
              settingKey={key}
              field={SETTINGS_SCHEMA[key] as SettingsField}
              value={values[key]}
              busy={busyKey === key}
              onChange={(next) => void update(key, next)}
            />
          ))}

          {/*
            The relay needs an action, not just fields. Storing a client id
            does nothing on its own, and for a while nothing called the connect
            command at all - so a fully configured relay dead-ended in silence.

            Pairing over Tailscale is the way in, so it is the whole of what
            this section shows. Commands by email still work and are still
            configurable, but they are a second way in with a different threat
            model - a mailbox - and putting the two side by side asked the user
            to choose between them before they had connected anything at all.
          */}
          {section === 'google' && <RelayPanel />}

          {section === 'relay' && (
            <>
              <AddDevicePanel />
              <PhoneListenerStatus />
              <LinkPanelForPhone />

              <details className="victor-settings__other">
                <summary>Another way in: commands by email</summary>
                <p className="victor-settings__note">
                  A separate feature, not part of pairing a phone. Victor polls a mailbox for
                  instructions from your own address. It needs a Google account connected, and it
                  is off until you switch it on.
                </p>
                {keys.filter((key) => !isPhoneSetting(key)).map((key) => (
                  <SettingRow
                    key={key}
                    settingKey={key}
                    field={SETTINGS_SCHEMA[key] as SettingsField}
                    value={values[key]}
                    busy={busyKey === key}
                    onChange={(next) => void update(key, next)}
                  />
                ))}
              </details>
            </>
          )}
        </section>
      ))}
    </div>
  );
}

interface SettingRowProps {
  settingKey: SettingsKey;
  field: SettingsField;
  value: unknown;
  busy: boolean;
  onChange: (value: unknown) => void;
}

function SettingRow({ settingKey, field, value, busy, onChange }: SettingRowProps) {
  const id = `setting-${settingKey}`;
  // The camera indicator is a safety guarantee, not a preference (spec 18).
  const locked = settingKey === 'cameraIndicatorAlwaysVisible';

  return (
    <div className="victor-setting">
      <div className="victor-setting__text">
        <label className="victor-setting__label" htmlFor={id}>
          {field.label}
        </label>
        {field.description && <p className="victor-setting__desc">{field.description}</p>}
      </div>

      <div className="victor-setting__control">
        {field.kind === 'boolean' && (
          <label className="victor-switch">
            <input
              id={id}
              type="checkbox"
              checked={value as boolean}
              disabled={busy || locked}
              onChange={(event) => onChange(event.target.checked)}
            />
            <span className="victor-switch__track" aria-hidden="true" />
          </label>
        )}

        {field.kind === 'enum' && (
          <select
            id={id}
            className="victor-select"
            value={value as string}
            disabled={busy}
            onChange={(event) => onChange(event.target.value)}
          >
            {field.options.map((option) => (
              <option key={option} value={option}>
                {field.optionLabels?.[option] ?? option}
              </option>
            ))}
          </select>
        )}

        {field.kind === 'number' && (
          <div className="victor-number">
            <input
              id={id}
              type="range"
              min={field.min}
              max={field.max}
              step={field.step ?? 1}
              value={value as number}
              disabled={busy}
              onChange={(event) => onChange(Number(event.target.value))}
            />
            <span className="victor-number__value">
              {String(value)}
              {field.unit ?? ''}
            </span>
          </div>
        )}

        {field.kind === 'string' && (
          <input
            id={id}
            type="text"
            className="victor-input"
            value={value as string}
            maxLength={field.maxLength}
            placeholder={field.placeholder ?? ''}
            disabled={busy}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>
    </div>
  );
}

/**
 * The private-network panel, told which port Victor is listening on.
 *
 * Read from settings rather than fixed here: the phone listener's port
 * is configurable, and a helper forwarding to a port nobody is on would
 * fail in a way that looks like the network being broken.
 */
function LinkPanelForPhone() {
  const { phoneListenerPort } = useSettings(['phoneListenerPort']);
  return <LinkPanel localPort={phoneListenerPort} />;
}
