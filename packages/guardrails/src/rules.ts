/**
 * The shape of a standing rule, and the arithmetic over a list of them.
 * The
 * rules themselves belong to each application: Victor's are in
 * `src/guardrails/rules.ts`, and they name Victor's own features - outbound
 * messages, the relay, spending - which AXUM does not have.
 *
 * Writing rules into a file that the application itself renders is the point:
 * a rule that lives only in a conversation is a rule nobody can check, and a
 * rule nobody can check is indistinguishable from a rule that was quietly
 * dropped.
 *
 * The honesty that matters here is in `enforcement`. A rule can be:
 *
 * - `code`     - something actively refuses the violation, and a test proves it.
 * - `structure`- the violation is not expressible in this build. There is no
 *                network reach, no filesystem, no billing path. Nothing has to
 *                hold the line because the line cannot be crossed.
 * - `promise`  - nothing stops it. It is a rule that is followed, and a thing
 *                still to build.
 *
 * Marking everything `code` would be exactly the failure these rules exist to
 * prevent, so a `promise` stays a `promise` on screen until the code lands.
 */

export type Enforcement = 'code' | 'structure' | 'promise';

export interface Guardrail {
  id: string;
  /** Short name, for the checklist. */
  title: string;
  /** The rule itself, in the user's own terms. */
  rule: string;
  /** Why it exists. The cost of breaking it. */
  why: string;
  enforcement: Enforcement;
  /** What actually holds the line. A file, a mechanism, or an admission. */
  evidence: string;
  /**
   * What would weaken this, and when. Present wherever today's enforcement is
   * an accident of the build rather than a decision that survives the shell.
   */
  atRisk?: string;
}

/** A list of rules. Passed in rather than imported: see the header. */
export type GuardrailSet = readonly Guardrail[];

export function guardrail(rules: GuardrailSet, id: string): Guardrail | undefined {
  return rules.find((rule) => rule.id === id);
}

export interface GuardrailTally {
  code: number;
  structure: number;
  promise: number;
}

/**
 * Count by enforcement.
 *
 * Deliberately not reduced to a single score. "Nine of eleven" invites the
 * reading that the project is nine-elevenths safe, when the two that matter
 * most may be the ones held up by nothing but a missing feature.
 */
export function tallyEnforcement(rules: GuardrailSet): GuardrailTally {
  return rules.reduce<GuardrailTally>(
    (tally, rule) => ({ ...tally, [rule.enforcement]: tally[rule.enforcement] + 1 }),
    { code: 0, structure: 0, promise: 0 },
  );
}

/** Rules whose current enforcement does not survive the desktop shell. */
export function weakenedByShell(rules: GuardrailSet): Guardrail[] {
  return rules.filter((rule) => rule.atRisk !== undefined);
}
