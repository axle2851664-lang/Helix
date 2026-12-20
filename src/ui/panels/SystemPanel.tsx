import { useEffect, useState } from 'react';
import { useVictor } from '../VictorProvider.js';
import type { HardwareProfile, VolumeStats } from '../../platform/PlatformAdapter.js';

/**
 * What this machine is doing, measured rather than estimated.
 *
 * Every figure comes from the platform adapter, which reports `null` where the
 * host cannot measure something - and `null` is shown as "unknown" rather than
 * as a zero or a plausible guess. In a browser the memory total is a coarse,
 * capped hint and says so; from the shell it is a real reading. That
 * distinction is the reason `memoryIsApproximate` exists, and hiding it would
 * make a guess look like a measurement.
 */

const REFRESH_MS = 2000;

function bytes(value: number | null): string {
  if (value === null) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function SystemPanel() {
  const { platform } = useVictor();
  const [hardware, setHardware] = useState<HardwareProfile | null>(null);
  const [volume, setVolume] = useState<VolumeStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    const read = () => {
      void platform.getHardwareProfile().then((profile) => {
        if (!cancelled) setHardware(profile);
      });
      void platform.getVolumeStats().then((stats) => {
        if (!cancelled) setVolume(stats);
      });
    };
    read();
    // Memory moves; cores and the GPU do not. Re-reading everything is one
    // call either way and keeps this to a single timer.
    const timer = window.setInterval(read, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [platform]);

  const used =
    hardware?.totalMemoryBytes != null && hardware.availableMemoryBytes != null
      ? hardware.totalMemoryBytes - hardware.availableMemoryBytes
      : null;
  const usedFraction =
    used !== null && hardware?.totalMemoryBytes
      ? Math.min(1, Math.max(0, used / hardware.totalMemoryBytes))
      : null;

  return (
    <div className="hx-sys">
      <div className="hx-sys__row">
        <span className="hx-sys__label">Memory</span>
        <span className="hx-sys__value">
          {used === null ? 'unknown' : `${bytes(used)} of ${bytes(hardware?.totalMemoryBytes ?? null)}`}
        </span>
      </div>

      {/* A bar only where there is a fraction to draw. A bar at zero width
          reads as "nothing used" rather than as "not measured". */}
      {usedFraction !== null && (
        <div className="hx-sys__bar" role="presentation">
          <div className="hx-sys__bar-fill" style={{ width: `${(usedFraction * 100).toFixed(1)}%` }} />
        </div>
      )}

      {hardware?.memoryIsApproximate === true && (
        <p className="hx-sys__caveat">
          This host reports memory as a capped approximation, not a reading.
        </p>
      )}

      <div className="hx-sys__row">
        <span className="hx-sys__label">Cores</span>
        <span className="hx-sys__value">{hardware?.logicalCores ?? 'unknown'}</span>
      </div>

      <div className="hx-sys__row">
        <span className="hx-sys__label">Graphics</span>
        <span className="hx-sys__value hx-sys__value--long">
          {hardware?.gpuRenderer ?? 'unknown'}
        </span>
      </div>

      <div className="hx-sys__row">
        <span className="hx-sys__label">Disk</span>
        <span className="hx-sys__value">
          {volume === null
            ? 'unknown'
            : `${bytes(volume.freeBytes)} free of ${bytes(volume.totalBytes)}`}
        </span>
      </div>

      {/* The difference between a disk and a browser's allowance, which this
          project has been careful never to present as one another. */}
      {volume?.source === 'origin-quota' && (
        <p className="hx-sys__caveat">
          That is this browser&rsquo;s storage allowance, not free disk space.
        </p>
      )}
    </div>
  );
}
