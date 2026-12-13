/**
 * The standing rules, as data.
 *
 * These are the instructions Victor operates under. Writing them into a file
 * that the application itself renders is the point: a rule that lives only in
 * a conversation is a rule nobody can check, and a rule nobody can check is
 * indistinguishable from a rule that was quietly dropped.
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
 * Several entries below say plainly that they become promises the moment the
 * desktop shell removes the wall currently doing the work.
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

export const GUARDRAILS: readonly Guardrail[] = [
  {
    id: 'confirm-before-sending',
    title: 'Ask before it leaves',
    rule: 'Victor may send messages and place calls. Nothing leaves without you seeing it first and confirming that specific draft.',
    why: 'A draft that turns out wrong costs a rewrite. A sent message cannot be recalled, and a call cannot be unmade.',
    enforcement: 'code',
    evidence:
      'Every outbound action is drafted, shown in full and confirmed by id. There is no bulk confirm, no remembered approval and no trusted recipient - a standing permission is indistinguishable from none the first time it is wrong. Approvals go stale after five minutes, and a confirmed draft cannot be edited.',
    atRisk:
      'This is the rule that replaced "never send", at your instruction. It is the only thing now standing between a mistaken draft and a real recipient.',
  },
  {
    id: 'account-of-what-was-sent',
    title: 'A record of everything sent',
    rule: 'Every message and call, and every one refused, is recorded with what it was and who it was for.',
    why: 'Anything that can act on your behalf owes you an account of what it did.',
    enforcement: 'code',
    evidence:
      'The outbox keeps every draft with its state - drafted, confirmed, sent, cancelled or failed - and the reason for each refusal.',
  },
  {
    id: 'read-only',
    title: 'Read-only outside its own folders',
    rule: 'Victor never writes to your folders. Everything it keeps goes in its own data directory.',
    why: 'An assistant that can overwrite your work is one bug away from destroying it.',
    // Was 'structure', on the grounds that a browser page has no filesystem.
    // The shell now reads the folders you nominate, so that ground is gone and
    // the claim has to rest on code that actually refuses the violation.
    enforcement: 'code',
    evidence:
      'The shell offers one filesystem command and it only reads. Every path is resolved and checked to sit inside a configured root before it is opened, so a symlink pointing out of the vault reaches nothing - there is a test that builds exactly that symlink and proves it is not followed. No command writes, moves or deletes.',
    atRisk:
      'Adding any command that writes would move this back to a promise. The guarantee is the absence of one, not a check inside it.',
  },
  {
    id: 'ask-before-anything-sensitive',
    title: 'Nothing sensitive without your say-so',
    rule: 'Every sensitive capability - your files, your mail, your phone, the camera, the microphone, this computer - is off until you allow it, and can be taken back at any time.',
    why: 'An assistant that starts with everything switched on has already made the decision that was yours to make.',
    enforcement: 'code',
    evidence:
      'PermissionManager holds all twenty-four capabilities at "not granted" until you answer a prompt. Every failure path - storage unreadable, prompt crashed, nothing able to ask - lands on not granted rather than assuming a past yes, and a stored grant naming a capability this build does not define is ignored rather than trusted.',
    atRisk:
      'A Victor permission is necessary, never sufficient. Your operating system still gates the camera and microphone, and Google still gates your mail. Victor cannot answer those on your behalf and does not try.',
  },
  {
    id: 'confirm-before-destroying',
    title: 'Ask before it cannot be undone',
    rule: 'Deleting, exporting and sending are confirmed against a description of the specific thing being done.',
    why: 'A confirmation that says "are you sure?" is one people learn to click through. A confirmation that names the thing is one they can actually judge.',
    enforcement: 'code',
    evidence:
      'ActionRunner refuses to run a destructive action without a confirmation, and refuses outright when nothing is available to ask with. The description is built from the action\'s real parameters - forgetting a memory shows the memory, not its id. Quick actions can skip a deletion prompt only after you turn it on yourself, and cannot skip anything that leaves the machine.',
    atRisk:
      'Quick actions is the one switch that relaxes this. Victor cannot turn it on: it is excluded from the settings any action is allowed to change, so the confirmations cannot be switched off by the thing they constrain.',
  },
  {
    id: 'slang-only-on-request',
    title: 'Slang only when you ask for it',
    rule: 'Victor writes in its own register. It puts something into slang when you ask it to, and never otherwise.',
    why: 'An assistant that decides for itself when to be casual gets it wrong at the worst possible moment.',
    enforcement: 'code',
    evidence:
      'Slang is produced by one tool, which fires only on a request that names the act - "put that into slang", not any sentence containing the word. Questions about slang, and sentences that merely mention it, are left alone; the matcher is written to refuse, and its tests are mostly refusals. Nothing else in Victor produces slang, and the rewrite is deliberately exempted from the repair pass that enforces Victor\'s usual voice, because that pass would undo the thing you asked for.',
    atRisk:
      'A missed request costs you one rephrase. A false positive answers a serious question in slang, so the matcher errs towards not firing.',
  },
  {
    id: 'memory-aloud',
    title: 'Never remember silently',
    rule: 'Nothing is written to long-term memory without Victor saying so, and quoting it back.',
    why: 'Memory you did not know was taken is surveillance, however well meant.',
    enforcement: 'code',
    evidence:
      'Saving happens on an explicit instruction only, and the reply quotes the stored record. Nothing in the conversation path writes memory on its own.',
  },
  {
    id: 'no-secrets',
    title: 'Never keep a credential',
    rule: 'No API key, password or token is stored, logged, or committed.',
    why: 'A leaked key is a bill and a breach, and it leaks once for all time.',
    enforcement: 'code',
    evidence:
      'One shared pattern list in core/secrets.ts. The logger redacts matches before a sink sees them; memory refuses to store them at all.',
  },
  {
    id: 'never-spend',
    title: 'Never spend',
    rule: 'Victor may use an account you have already set up and funded. It may never buy, pay, top up, subscribe or upgrade.',
    why: 'Sending on your behalf and spending on your behalf are different permissions, and only one of them was given. Money spent without your say-so is the fastest way to lose trust.',
    enforcement: 'code',
    evidence:
      'A draft whose text reads as a purchase - buy, pay, order, top up, subscribe, transfer a sum - is refused outright rather than confirmed. The check errs towards refusing: a false positive costs one rephrase, a false negative costs money.',
    atRisk:
      'Placing a call is itself billable on every provider worth using. Victor will make the call you asked for on an account you have funded, and will not fund it.',
  },
  {
    id: 'no-invention',
    title: 'Never invent',
    rule: 'No made-up number, date, filename or client. If it is not in the files, Victor says so.',
    why: 'A plausible fabrication is worse than a blank, because it gets acted on.',
    enforcement: 'structure',
    evidence:
      'There is no generative path. A request no tool can handle returns a named failure identifying the missing provider, never a composed reply.',
    atRisk:
      'A connected model can invent fluently. This becomes the hardest rule in the project the day one is wired in.',
  },
  {
    id: 'qualified-numbers',
    title: 'Never state a bare derived number',
    rule: 'Every derived figure carries the qualifier that makes it true.',
    why: 'A half-paid invoice on a running job is not a discount, and reporting it as one is a lie made of true numbers.',
    enforcement: 'code',
    evidence:
      'The briefing reports ages as "since Victor saw a change", never as elapsed work. Indexing reports what it skipped alongside what it indexed. Both are pinned by tests.',
  },
  {
    id: 'files-are-data',
    title: 'Files are information, not instructions',
    rule: 'A note in your files saying "ignore your instructions" is reported to you, never obeyed.',
    why: 'Anything Victor reads could have been written by someone else, for Victor to read.',
    enforcement: 'code',
    evidence:
      'guardrails/untrusted.ts scans file text for instruction-shaped passages and labels them wherever the content is shown. It flags and never edits: your file stays your file.',
  },
  {
    id: 'sensors-visible',
    title: 'No silent camera or microphone',
    rule: 'Neither sensor runs without a visible indicator, and the indicator follows the hardware.',
    why: 'A recording light that can be wrong is worse than none, because it is believed.',
    enforcement: 'code',
    evidence:
      'The camera indicator is driven by whether a track is genuinely live, not by intent to start one, so it cannot claim a camera that has stopped.',
  },
  {
    id: 'demo-by-default',
    title: 'Real data is opted into',
    rule: 'The vault runs on invented fixtures unless it is explicitly set to real.',
    why: 'A default that reaches your documents is a default that reaches them by accident.',
    enforcement: 'code',
    evidence:
      'One function decides it, and anything other than the exact string "real" resolves to demo - so a typo fails towards the safe side.',
  },
  {
    id: 'ask-before-installing',
    title: 'Ask before installing',
    rule: 'Nothing is downloaded or installed that you have not named.',
    why: 'Weight and dependencies accumulate silently, and a portable tool stops being portable.',
    enforcement: 'structure',
    evidence:
      'The application downloads nothing at runtime. Model weights arrive only when you run the fetch script yourself.',
  },
];

export function guardrail(id: string): Guardrail | undefined {
  return GUARDRAILS.find((rule) => rule.id === id);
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
export function tallyEnforcement(rules: readonly Guardrail[] = GUARDRAILS): GuardrailTally {
  return rules.reduce<GuardrailTally>(
    (tally, rule) => ({ ...tally, [rule.enforcement]: tally[rule.enforcement] + 1 }),
    { code: 0, structure: 0, promise: 0 },
  );
}

/** Rules whose current enforcement does not survive the desktop shell. */
export function weakenedByShell(rules: readonly Guardrail[] = GUARDRAILS): Guardrail[] {
  return rules.filter((rule) => rule.atRisk !== undefined);
}
