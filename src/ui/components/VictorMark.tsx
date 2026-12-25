import type { VictorStatus } from '../../types/status.js';

interface VictorMarkProps {
  status: VictorStatus;
  /** Rendered size in pixels. */
  size?: number;
}

/**
 * The Victor V: the same letter the sphere wears, for the places the sphere
 * is not - starting up, and failing to.
 *
 * Status is conveyed by colour and motion rather than by adding chrome
 * around it.
 */
export function VictorMark({ status, size = 96 }: VictorMarkProps) {
  return (
    <svg
      className={`victor-mark victor-mark--${status.toLowerCase()}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={`Victor status: ${status}`}
    >
      <defs>
        <linearGradient id="victor-strand" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--victor-mark-top)" />
          <stop offset="100%" stopColor="var(--victor-mark-bottom)" />
        </linearGradient>
      </defs>

      <path
        className="victor-mark__strand"
        d="M24 20 L50 82"
        fill="none"
        stroke="url(#victor-strand)"
        strokeWidth="11"
        strokeLinecap="round"
      />
      {/* The arm that carries the status colour. */}
      <path
        className="victor-mark__bar"
        d="M76 20 L50 82"
        fill="none"
        stroke="var(--victor-accent)"
        strokeWidth="11"
        strokeLinecap="round"
      />
    </svg>
  );
}
