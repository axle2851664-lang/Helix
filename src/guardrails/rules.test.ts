import { describe, expect, it } from 'vitest';
import { GUARDRAILS, guardrail, tallyEnforcement, weakenedByShell } from './rules.js';

/**
 * Victor's own standing rules.
 *
 * These assert about the rule *content* — that sending is gated rather than
 * forbidden, that spending is still refused, where the line falls between a
 * call and a payment. All of that is Victor's, so it stays in the application;
 * the descriptor and the arithmetic it uses are tested in `@hx/guardrails`
 * against a list that belongs to nobody.
 */
describe('the guardrails themselves', () => {
  it('gives every rule a why and evidence', () => {
    for (const rule of GUARDRAILS) {
      expect(rule.why.length, rule.id).toBeGreaterThan(20);
      expect(rule.evidence.length, rule.id).toBeGreaterThan(20);
    }
  });

  it('has unique ids', () => {
    expect(new Set(GUARDRAILS.map((rule) => rule.id)).size).toBe(GUARDRAILS.length);
  });

  /**
   * The one that matters. Marking a rule as enforced by code when nothing
   * enforces it would be precisely the failure these rules exist to prevent,
   * so anything held up by the absence of a feature is labelled `structure`
   * and says what will weaken it.
   */
  it('admits when a rule is held up by absence rather than by code', () => {
    for (const rule of GUARDRAILS.filter((entry) => entry.enforcement === 'structure')) {
      expect(rule.evidence, rule.id).toMatch(/no |never |nothing |not /i);
    }

    // Anything currently held up by something the desktop shell removes must
    // say so, and so must the rule that replaced "never send".
    for (const id of ['no-invention', 'read-only', 'confirm-before-sending', 'never-spend']) {
      expect(guardrail(id)?.atRisk, id).toBeTruthy();
    }
  });

  it('names the rules the shell weakens', () => {
    const ids = weakenedByShell().map((rule) => rule.id);

    expect(ids).toContain('read-only');
    expect(ids).toContain('no-invention');
  });

  /**
   * The permission changed on the user's instruction: Victor may send and may
   * call. "Never send" is gone, and something stricter has to stand in its
   * place - the rule that nothing leaves unconfirmed.
   */
  it('no longer forbids sending, and gates it instead', () => {
    expect(guardrail('never-send')).toBeUndefined();

    const gate = guardrail('confirm-before-sending');
    expect(gate?.enforcement).toBe('code');
    expect(gate?.rule).toContain('confirming that specific draft');
  });

  // Sending and spending are separate permissions and only one was given.
  it('keeps spending refused even though sending is allowed', () => {
    const spend = guardrail('never-spend');

    expect(spend?.rule).toContain('never buy');
    expect(spend?.enforcement).toBe('code');
  });

  // A call is billable. The rule has to say where the line falls, or it reads
  // as forbidding the thing the user just asked for.
  it('says where the line falls between calling and paying', () => {
    expect(guardrail('never-spend')?.atRisk).toContain('will not fund it');
  });

  it('counts by enforcement without reducing it to a score', () => {
    const tally = tallyEnforcement();

    expect(tally.code + tally.structure + tally.promise).toBe(GUARDRAILS.length);
    expect(tally.code).toBeGreaterThan(0);
  });

  it('finds a rule by id, and admits when it does not exist', () => {
    expect(guardrail('never-spend')?.title).toBe('Never spend');
    expect(guardrail('nonexistent')).toBeUndefined();
  });
});
