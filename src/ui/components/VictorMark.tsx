import type { VictorStatus } from '../../types/status.js';

interface VictorMarkProps {
  status: VictorStatus;
  /** Rendered size in pixels. */
  size?: number;
}

/**
 * The Victor V: the central identity and status indicator (spec 25).
 *
 * An original mark - two strands drawn down to a single point, bowed slightly
 * so it reads as a mark rather than a letter. Status is conveyed by colour and
 * motion rather than by adding chrome around it.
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

      {/* Left strand, bowed */}
      <path
        className="victor-mark__strand"
        d="M24 16 C 27 42, 40 60, 50 84"
        fill="none"
        stroke="url(#victor-strand)"
        strokeWidth="7"
        strokeLinecap="round"
      />
      {/* Right strand, bowed in mirror */}
      <path
        className="victor-mark__strand victor-mark__strand--mirror"
        d="M76 16 C 73 42, 60 60, 50 84"
        fill="none"
        stroke="url(#victor-strand)"
        strokeWidth="7"
        strokeLinecap="round"
      />
      {/* The point where they meet */}
      <path
        className="victor-mark__bar"
        d="M50 84 L50 84"
        stroke="var(--victor-accent)"
        strokeWidth="11"
        strokeLinecap="round"
      />
    </svg>
  );
}
