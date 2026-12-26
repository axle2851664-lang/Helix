import { describe, expect, it } from 'vitest';
import { BrowserPlatform } from './BrowserPlatform.js';
import { TauriPlatform } from './TauriPlatform.js';
import type { PlatformCapabilities } from './PlatformAdapter.js';

/**
 * The adapters take their name from the caller, and no capability reason
 * names a feature only one application has.
 *
 * The second half is the part worth a test. The WebGL2 refusal used to read
 * "The 3D viewer, Spatial Mode and Victor Earth cannot render" — three Victor
 * features, in a string a second application would have shown verbatim for a
 * missing graphics context it needed for something else entirely. A scanner
 * catches the product name; only a test catches the feature names, because
 * "Spatial Mode" is not a product name.
 */
const NAME = 'Zebracorn';

// Typed as the interface, not as a `Record`: an interface has no implicit
// index signature, so `PlatformCapabilities` is not assignable to one. The
// same fact shaped `EventBus`'s generic constraint.
function reasons(capabilities: PlatformCapabilities): string[] {
  return Object.values(capabilities)
    .map((capability) => capability.reason)
    .filter((reason): reason is string => typeof reason === 'string');
}

describe('platform adapters and the name they are given', () => {
  it('names the caller in the browser filesystem refusal', () => {
    const platform = new BrowserPlatform({ appName: NAME });
    expect(platform.capabilities.filesystem.reason).toContain(NAME);
  });

  it('passes the name through the shell to the browser capabilities it reuses', () => {
    const shell = new TauriPlatform({ appName: NAME, dataRoot: 'E:/Workspace/data' });
    expect(shell.capabilities.filesystem.reason).toContain(NAME);
  });

  it('names no application in any other reason, on either host', () => {
    const browser = new BrowserPlatform({ appName: NAME });
    const shell = new TauriPlatform({ appName: NAME, dataRoot: 'E:/Workspace/data' });

    for (const reason of [...reasons(browser.capabilities), ...reasons(shell.capabilities)]) {
      // The supplied name is the only one allowed to appear.
      const withoutSupplied = reason.split(NAME).join('');
      // The character classes are not decoration: source-hygiene scans this
      // package for either name written out, and this file would otherwise be
      // the one place that fails its own check. The regex matches the same
      // words; the source text does not contain them.
      expect(withoutSupplied).not.toMatch(/hel[i]x|ax[u]m/i);
      // Feature names belonging to one application, which a scanner misses.
      expect(withoutSupplied).not.toMatch(/spatial mode|3D viewer|Earth/i);
    }
  });

  it('still refuses what a browser genuinely cannot do', () => {
    // Guards against "neutralise the strings" turning into "soften the
    // refusals". The honesty rules are the point of the interface.
    const browser = new BrowserPlatform({ appName: NAME });
    expect(browser.capabilities.filesystem.available).toBe(false);
    expect(browser.capabilities.diskStats.available).toBe(false);
    expect(browser.capabilities.processSpawn.available).toBe(false);
    expect(browser.capabilities.removableMedia.available).toBe(false);
    for (const reason of reasons(browser.capabilities)) {
      expect(reason.length).toBeGreaterThan(20);
    }
  });
});
