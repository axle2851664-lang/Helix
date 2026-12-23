import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Commands that can stall must never run on the main thread.
 *
 * A synchronous `#[tauri::command]` is executed on Tauri's main thread -
 * the same thread that pumps the window's message loop. If one of them
 * blocks, Victor does not get slower. He freezes: Windows paints "Victor
 * is not responding", keystrokes are never delivered, the passcode cannot
 * be typed, and the close button does nothing.
 *
 * That is not hypothetical. `display_levels` queried WMI
 * (`WmiMonitorBrightness`) synchronously, the kernel polls brightness on a
 * timer from startup, and WMI brightness calls routinely take seconds and
 * can stall outright when a monitor's driver does not answer - an ordinary
 * desktop with an external display, not an exotic setup. Victor opened,
 * showed the lock screen and accepted nothing, every time.
 *
 * Nothing in 2810 tests could see it, because nothing was wrong with the
 * logic. So the shape is tested instead: these commands are known to reach
 * the platform, and each one must be `async` so its body can be handed to
 * a blocking pool. Marking a command `async` is invisible to the front
 * end, which already awaits every `invoke`, so there is no cost to it.
 */

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

/** Commands that reach the platform and must therefore be off the main thread. */
const MUST_BE_ASYNC: ReadonlyArray<readonly [file: string, command: string]> = [
  ['display.rs', 'display_levels'],
  ['display.rs', 'display_write'],
  ['display.rs', 'display_activity'],

  /*
    Added after the brightness freeze, by looking for the same shape
    elsewhere rather than waiting for each one to be reported.

    tailscale_address waits for the Tailscale CLI to exit, over several
    candidate paths in turn. screen_look and screen_grab capture the
    screen and query accessibility. The computer_* window commands read
    other windows' titles with GetWindowTextW, which sends WM_GETTEXT to
    the owning process and waits - so another application being hung
    would hang Victor. computer_launch and computer_reveal start
    processes; google_* read and delete a token file.
  */
  ['tailscale.rs', 'tailscale_address'],
  ['screen.rs', 'screen_look'],
  ['screen.rs', 'screen_grab'],
  ['computer.rs', 'computer_lock'],
  ['computer.rs', 'computer_launch'],
  ['computer.rs', 'computer_reveal'],
  ['computer.rs', 'computer_focus_window'],
  ['computer.rs', 'computer_list_windows'],
  ['computer.rs', 'computer_place_window'],
  ['computer.rs', 'computer_set_window_state'],
  ['google.rs', 'google_status'],
  ['google.rs', 'google_disconnect'],

  /*
    Both walk the disk. vault_documents was synchronous and I missed
    it in the first sweep - a small notes folder scans fast enough to
    hide it, and pointing Victor at Documents would not have.
  */
  ['vault.rs', 'vault_documents'],
  ['vault.rs', 'vault_catalogue'],
];

/** Commands that are allowed to stay synchronous, and why. */
const MAY_STAY_SYNC: ReadonlyArray<readonly [file: string, command: string, why: string]> = [
  ['display.rs', 'display_available', 'a compile-time constant'],
  ['screen.rs', 'screen_available', 'a compile-time constant'],
  ['computer.rs', 'computer_programs', 'maps a static list, touching nothing'],
];

function source(file: string): string {
  return readFileSync(join(ROOT, 'src-tauri', 'src', file), 'utf8');
}

/** The declaration line that follows the `#[tauri::command]` attribute. */
function declaration(text: string, command: string): string | null {
  const at = text.indexOf(`fn ${command}(`);
  if (at === -1) return null;
  const lineStart = text.lastIndexOf('\n', at) + 1;
  return text.slice(lineStart, text.indexOf('(', at));
}

describe('commands that reach the platform are off the main thread', () => {
  for (const [file, command] of MUST_BE_ASYNC) {
    it(`${command} is async`, () => {
      const line = declaration(source(file), command);
      expect(line, `${command} not found in ${file}`).not.toBeNull();
      expect(line).toContain('async');
    });
  }

  it('every one of them is actually a command, not just a function', () => {
    for (const [file, command] of MUST_BE_ASYNC) {
      const text = source(file);
      const at = text.indexOf(`fn ${command}(`);
      const before = text.slice(Math.max(0, at - 200), at);
      expect(before, `${command} is not a #[tauri::command]`).toContain('#[tauri::command]');
    }
  });

  /*
    The point is not the `async` keyword, which on its own only moves the
    block from the main thread to a runtime worker. The body has to reach
    a pool meant for blocking work.
  */
  it('every one of them hands its work to a blocking pool', () => {
    for (const [file, command] of MUST_BE_ASYNC) {
      const text = source(file);
      const at = text.indexOf(`fn ${command}(`);
      const body = text.slice(at, at + 500);
      expect(body, `${command} does not go off-thread`).toContain('off_thread');
    }
  });

  it('the offload helper really uses a blocking pool', () => {
    expect(source('offload.rs')).toContain('spawn_blocking');
  });

  for (const [file, command, why] of MAY_STAY_SYNC) {
    it(`${command} may stay synchronous, being ${why}`, () => {
      const line = declaration(source(file), command);
      expect(line, `${command} not found in ${file}`).not.toBeNull();
      expect(line).not.toContain('async');
    });
  }
});
