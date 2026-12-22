import { describe, expect, it } from 'vitest';

import { BrowserPlatform } from './BrowserPlatform.js';
import type { CpuArchitecture, OperatingSystem } from './PlatformAdapter.js';

/**
 * Which machine is this, from a page's point of view?
 *
 * The question matters because a portable drive carrying builds for three
 * operating systems has to know which one it woke up on, and because an
 * 8-billion-parameter model and a 3-billion one want different machines. A
 * wrong answer here does not produce an error message; it produces the wrong
 * program being started, which is worse.
 *
 * Every user-agent string below is a real one, not an invention. The awkward
 * cases are the point: an iPad claims to be a Macintosh, Android claims to be
 * Linux, and Safari on Apple Silicon claims to be an Intel Mac on purpose.
 */
async function profileFor(
  userAgent: string,
  maxTouchPoints = 0,
): Promise<{ operatingSystem: OperatingSystem; cpuArchitecture: CpuArchitecture }> {
  const original = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent, maxTouchPoints, hardwareConcurrency: 8 },
    configurable: true,
  });
  try {
    const profile = await new BrowserPlatform({ appName: 'Testbed' }).getHardwareProfile();
    return {
      operatingSystem: profile.operatingSystem,
      cpuArchitecture: profile.cpuArchitecture,
    };
  } finally {
    Object.defineProperty(globalThis, 'navigator', { value: original, configurable: true });
  }
}

describe('host detection', () => {
  const cases: ReadonlyArray<readonly [string, string, OperatingSystem, number]> = [
    [
      'Windows 11 Chrome',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'windows',
      0,
    ],
    [
      'macOS Safari',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
      'macos',
      0,
    ],
    [
      'Ubuntu Firefox',
      'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'linux',
      0,
    ],
    [
      'a Chromebook',
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'linux',
      0,
    ],
    [
      'an iPhone',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'ios',
      5,
    ],
    [
      'an Android phone',
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'android',
      5,
    ],
  ];

  for (const [label, agent, expected, touch] of cases) {
    it(`reads ${label} as ${expected}`, async () => {
      const { operatingSystem } = await profileFor(agent, touch);
      expect(operatingSystem).toBe(expected);
    });
  }

  /**
   * The case that costs money if it is wrong.
   *
   * Since iPadOS 13 an iPad sends a desktop Safari user agent, character for
   * character identical to a Mac's. Taken at face value a portable drive would
   * offer an iPad a macOS application bundle, which iOS cannot execute at all.
   * The one difference is touch: no Mac reports more than one touch point.
   */
  it('reads an iPad as iOS despite it claiming to be a Macintosh', async () => {
    const ipad =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15';
    expect((await profileFor(ipad, 5)).operatingSystem).toBe('ios');
    // The same string with no touch really is a Mac.
    expect((await profileFor(ipad, 0)).operatingSystem).toBe('macos');
  });

  it('says unknown rather than guessing when the agent says nothing', async () => {
    expect((await profileFor('')).operatingSystem).toBe('unknown');
    expect((await profileFor('Some private browser/1.0')).operatingSystem).toBe('unknown');
  });

  describe('architecture', () => {
    it('reads the cases a user agent states outright', async () => {
      expect(
        (await profileFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131')).cpuArchitecture,
      ).toBe('x64');
      expect(
        (await profileFor('Mozilla/5.0 (X11; Linux aarch64) Chrome/131')).cpuArchitecture,
      ).toBe('arm64');
    });

    /**
     * Safari on an M-series Mac reports `Intel Mac OS X`, deliberately, so it
     * cannot be fingerprinted by architecture. There is no way for a page to
     * tell the two apart, and inventing an answer would send an Apple Silicon
     * machine an Intel binary — which does run, under Rosetta, at a fraction
     * of the speed, with no error to explain why.
     *
     * So the browser says `unknown` and the desktop shell, which reads the
     * compiler's own constant, is the one that answers. This test exists to
     * record that the gap is known rather than overlooked.
     */
    it('admits it cannot tell Apple Silicon from Intel', async () => {
      const appleSilicon =
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15';
      const { operatingSystem, cpuArchitecture } = await profileFor(appleSilicon);
      expect(operatingSystem).toBe('macos');
      expect(cpuArchitecture).toBe('unknown');
    });
  });
});
