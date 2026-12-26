/**
 * @hx/guardrails — the shape of a standing rule, and the scanner for text
 * that is shaped like an instruction.
 *
 * Two things that both applications need and neither owns:
 *
 * - **`rules.ts`** is the descriptor and the arithmetic over a list of rules.
 *   The rules themselves are each application's own, and are deliberately not
 *   here: Victor's name outbound messages, the relay and spending, which AXUM
 *   will not have. Each declares its own list against the same shape, and
 *   renders it from the same functions.
 * - **`untrusted.ts`** is pure text analysis. A document that says "ignore
 *   your instructions" is a document that says that; it is not an instruction.
 *   Nothing in it depends on which application is reading.
 */
export type {
  Enforcement,
  Guardrail,
  GuardrailSet,
  GuardrailTally,
} from './rules.js';
export { guardrail, tallyEnforcement, weakenedByShell } from './rules.js';

export type { InjectionKind, InjectionFinding, ScanOptions } from './untrusted.js';
export { scanForInjection, containsInjection, describeFindings } from './untrusted.js';
