/**
 * Keeping a voice, when the words come from a model.
 *
 * An application composes its own scripted sentences, so those cannot drift. A
 * language model's sentences can, and on a small local model they do. The
 * measured case that produced this code: qwen2.5:7b, given a full persona
 * prompt, answered a greeting with
 *
 *     Affirmative, sir. Ready to assist.
 *
 * which was precisely the terminal register that persona ruled out. A 3B
 * follows a persona instruction less reliably still. **Prompting alone is
 * therefore not a mechanism - it is a request, and a small model is free to
 * decline it.** So the register is checked in code as well as asked for in the
 * prompt.
 *
 * The line this module does not cross: it deletes and substitutes from a
 * fixed, closed set of phrases, and it never adds a claim, a fact, a number or
 * a sentence of its own. Removing "Affirmative," from the front of a reply
 * changes how an assistant sounds. Writing a new sentence would change what it
 * said, and that is the one thing a personality layer must never do.
 *
 * When a repair would leave nothing behind, the original is kept. A reply
 * consisting only of "Acknowledged." is entirely fault, and returning an empty
 * string would turn a bad answer into no answer.
 *
 * ## Why the vocabulary is a parameter
 *
 * Two assistants share this machinery and must not share a character. The
 * mechanism - strip an opener, collapse a repeated address, drop a trailing
 * offer of service, never empty the reply - is the same for any voice. *Which*
 * phrases count as wrong is the whole of the difference between one assistant
 * and another, and the failure modes genuinely differ: one assistant's risk is
 * sounding like a console or a costume-drama butler, another's is sounding
 * like a cheerful service desk. A default vocabulary would be one character
 * leaking into the other, which is the exact failure the shared packages exist
 * to prevent.
 */

/** A way a voice went wrong. */
export type RegisterFault =
  | 'terminal'
  | 'archaic'
  | 'disclaimer'
  | 'address-repeat'
  | 'address-rate'
  | 'service-tag'
  | 'emoji';

export interface RegisterFinding {
  fault: RegisterFault;
  /** The text that triggered it, so a test failure names the actual phrase. */
  found: string;
}

export interface RepairedReply {
  text: string;
  /** What was corrected. Empty when the model got it right unaided. */
  findings: readonly RegisterFinding[];
  /** True when a repair was declined because it would have emptied the reply. */
  wholesale: boolean;
}

/**
 * Everything that makes one assistant's register its own.
 *
 * Required in full, with no defaults anywhere: a default here is one
 * character's phrasing appearing in another character's output the moment a
 * caller forgets a field.
 */
export interface RegisterVocabulary {
  /**
   * Every form this assistant uses to address the user.
   *
   * Used for matching as well as composing. Everything that has to *recognise*
   * an address - the rate limiter, the repair - must use the full list,
   * because recognising only one of two forms lets the other slip past the
   * rate rule entirely.
   */
  readonly addressForms: readonly string[];
  /** Openers that make this assistant sound like a machine rather than a person. */
  readonly terminalOpeners: readonly string[];
  /** Address to substitute rather than delete: it means something. */
  readonly archaicAddress: ReadonlyArray<readonly [RegExp, string]>;
  /** Flourishes with no content at all, so removing them removes nothing. */
  readonly archaicFlourishes: readonly RegExp[];
  /**
   * Trailing offers of further service, with `ADDRESS` where an address may
   * appear. The placeholder is substituted from `addressForms`, so the forms
   * stay defined in one place rather than being spelled out in four regexes.
   */
  readonly serviceTags: readonly RegExp[];
  /** The model talking about being a model. */
  readonly disclaimer: RegExp;
}

export interface Register {
  /** Everything wrong with this reply, without changing it. */
  inspect(text: string): RegisterFinding[];
  /** Bring a model's reply into this assistant's register. */
  repair(text: string, options?: RepairOptions): RepairedReply;
  /** Matches any form of address, with the comma that usually attaches it. */
  addressPattern(flags?: string): RegExp;
  /** True when a reply already carries an address in any of its forms. */
  carriesAddress(text: string): boolean;
}

export interface RepairOptions {
  /**
   * Whether this reply may carry the form of address.
   *
   * Defaults to true, which leaves the reply's own choice alone beyond the
   * one-per-reply rule. A caller that governs an address *rate* across replies
   * passes its own decision here, so that the rate is governed by one rolling
   * window rather than by the model's goodwill - a model given the rate in
   * words used the address in five replies out of six.
   */
  allowAddress?: boolean;
}

/**
 * Build a register checker for one assistant's vocabulary.
 *
 * A factory rather than free functions taking a vocabulary on every call: the
 * patterns are assembled once, and a caller cannot accidentally pass one
 * assistant's vocabulary to a function being used for the other.
 */
export function createRegister(vocabulary: RegisterVocabulary): Register {
  if (vocabulary.addressForms.length === 0) {
    throw new Error('A register needs at least one form of address to recognise.');
  }

  const ADDRESS_FORMS = vocabulary.addressForms;
  const TERMINAL_OPENERS = vocabulary.terminalOpeners;
  const ARCHAIC_ADDRESS = vocabulary.archaicAddress;
  const ARCHAIC_FLOURISHES = vocabulary.archaicFlourishes;
  const DISCLAIMER = vocabulary.disclaimer;

  function addressPattern(flags = 'gi'): RegExp {
    return new RegExp(`(,\\s*)?\\b(?:${ADDRESS_FORMS.join('|')})\\b([,.!?]?)`, flags);
  }

  function carriesAddress(text: string): boolean {
    return addressPattern('i').test(text);
  }

  /** The form named when a finding is about the address itself. */
  const primaryAddress = ADDRESS_FORMS[0] as string;

  function withTrailingAddress(pattern: RegExp): RegExp {
    return new RegExp(
      pattern.source.replace('ADDRESS', `(?:,?\\s*(?:${ADDRESS_FORMS.join('|')}))?`),
      pattern.flags,
    );
  }

  const SERVICE_TAGS = vocabulary.serviceTags.map(withTrailingAddress);

  const EMOJI = /\p{Extended_Pictographic}️?/gu;

  /**
   * Any form of address, with the comma that usually attaches it.
   *
   * Built from `ADDRESS_FORMS` rather than written out, because this file and
   * `voice.ts` disagreeing is a silent failure: a form the composer uses and the
   * checker does not recognise slips past the rate rule and the one-per-reply
   * rule together, and the only symptom is Victor saying it slightly too often.
   */
  const ADDRESS_OCCURRENCE = addressPattern();

  /**
   * Capitalise the opening word, but only when it is safely a word.
   *
   * Stripping an opener leaves the next word at the front of the sentence, and
   * that word should be capitalised - except when it is a filename. The first
   * version of this raised "report-q3.pdf" to "Report-q3.pdf", which is a
   * different filename, and a test caught it. Anything carrying a digit, a dot
   * or a slash is left exactly as the model wrote it.
   */
  function capitaliseFirst(text: string): string {
    const first = text.charAt(0);
    if (first === '' || first !== first.toLowerCase()) return text;

    const opening = /^\S+/.exec(text)?.[0] ?? '';
    if (!/^[a-z']+[,.!?:;]?$/i.test(opening)) return text;

    return first.toUpperCase() + text.slice(1);
  }

  /**
   * Strip a terminal opener, and the address that came with it.
   *
   * "Affirmative, sir. Ready to assist." loses the whole opening clause rather
   * than becoming ", sir. Ready to assist." - the address belongs to the phrase
   * being removed, and the rate rule in `voice.ts` would rather it were absent
   * than stranded.
   */
  function matchTerminalOpener(text: string): { remainder: string; found: string } | null {
    for (const opener of TERMINAL_OPENERS) {
      // The trailing boundary matters: without it "roger" matches the front of
      // a name, and the reply loses its first three letters.
      const pattern = new RegExp(
        `^\\s*${opener}\\b(?:,\\s*(?:${ADDRESS_FORMS.join('|')}))?\\s*[,.:!-]?\\s*`,
        'i',
      );
      const match = pattern.exec(text);
      if (match) {
        return { remainder: text.slice(match[0].length).trim(), found: match[0].trim() };
      }
    }
    return null;
  }

  /**
   * The opener removed, or null when there is nothing usable left without it.
   *
   * A reply of "Acknowledged." is still a fault - `matchTerminalOpener` reports
   * it - but there is no repair to make, only a whole reply that should not have
   * been sent. That case is flagged rather than blanked.
   */
  function stripTerminalOpener(text: string): { text: string; found: string } | null {
    const match = matchTerminalOpener(text);
    if (!match || match.remainder === '') return null;
    return { text: capitaliseFirst(match.remainder), found: match.found };
  }

  /**
   * Reduce the address to at most one occurrence per reply.
   *
   * The prompt asks for roughly a third of replies to carry it and never twice
   * in the same one; a small model reliably obliges on the first half of that
   * instruction and ignores the second. The first occurrence is the one kept,
   * because it is almost always the natural one.
   */
  function collapseAddress(text: string, keepFirst: boolean): { text: string } | null {
    const matches = [...text.matchAll(ADDRESS_OCCURRENCE)];
    if (matches.length === 0) return null;
    if (matches.length === 1 && keepFirst) return null;

    let seen = 0;
    const collapsed = text.replace(ADDRESS_OCCURRENCE, (whole: string, _lead: string, trail: string) => {
      seen += 1;
      if (seen === 1 && keepFirst) return whole;
      // Keep whatever punctuation ended the clause; only the address goes.
      return trail === ',' ? '' : trail;
    });

    return { text: collapsed.replace(/\s{2,}/g, ' ').trim() };
  }

  /**
   * A trailing offer of service, and what is left without it.
   *
   * Null when there is nothing before it. A reply that is only a service tag is
   * a bad reply, but deleting it leaves the user with silence, and silence is
   * worse than filler.
   */
  function matchServiceTag(text: string): { remainder: string; found: string } | null {
    for (const pattern of SERVICE_TAGS) {
      const match = pattern.exec(text);
      if (!match) continue;

      const remainder = text.slice(0, match.index).trim();
      if (remainder === '') return null;
      return { remainder, found: match[0].trim() };
    }
    return null;
  }

  /** Everything wrong with this reply, without changing it. */
  function inspect(text: string): RegisterFinding[] {
    const findings: RegisterFinding[] = [];

    const opener = matchTerminalOpener(text);
    if (opener) findings.push({ fault: 'terminal', found: opener.found });

    for (const [pattern] of ARCHAIC_ADDRESS) {
      const match = new RegExp(pattern.source, 'i').exec(text);
      if (match) findings.push({ fault: 'archaic', found: match[0] });
    }
    for (const pattern of ARCHAIC_FLOURISHES) {
      const match = new RegExp(pattern.source, 'i').exec(text);
      if (match) findings.push({ fault: 'archaic', found: match[0].trim() });
    }

    const disclaimer = new RegExp(DISCLAIMER.source, 'i').exec(text);
    if (disclaimer) findings.push({ fault: 'disclaimer', found: disclaimer[0].trim() });

    if ([...text.matchAll(ADDRESS_OCCURRENCE)].length > 1) {
      findings.push({ fault: 'address-repeat', found: primaryAddress });
    }

    const tag = matchServiceTag(text);
    if (tag) findings.push({ fault: 'service-tag', found: tag.found });

    const emoji = new RegExp(EMOJI.source, 'u').exec(text);
    if (emoji) findings.push({ fault: 'emoji', found: emoji[0] });

    return findings;
  }

  /**
   * Bring a model's reply into Victor's register.
   *
   * Deletion and fixed substitution only. Nothing here can invent a sentence,
   * and the findings are returned so the caller can see what the model needed
   * help with rather than being told everything was fine.
   */
  function repair(text: string, options: RepairOptions = {}): RepairedReply {
    const allowAddress = options.allowAddress ?? true;

    const findings = inspect(text);
    const hasAddress = ADDRESS_OCCURRENCE.test(text);
    ADDRESS_OCCURRENCE.lastIndex = 0;

    if (!allowAddress && hasAddress) {
      findings.push({ fault: 'address-rate', found: primaryAddress });
    }

    if (findings.length === 0) return { text, findings: [], wholesale: false };

    let working = text;
    let wholesale = false;

    const opener = stripTerminalOpener(working);
    if (opener) {
      working = opener.text;
    } else if (findings.some((finding) => finding.fault === 'terminal')) {
      // Only reachable when the opener was the entire reply.
      wholesale = true;
    }

    for (const [pattern, replacement] of ARCHAIC_ADDRESS) {
      working = working.replace(new RegExp(pattern.source, pattern.flags), replacement);
    }
    for (const pattern of ARCHAIC_FLOURISHES) {
      working = working.replace(new RegExp(pattern.source, pattern.flags), '');
    }

    working = working.replace(new RegExp(DISCLAIMER.source, DISCLAIMER.flags), '');
    working = working.replace(new RegExp(EMOJI.source, EMOJI.flags), '');

    const tag = matchServiceTag(working);
    if (tag) working = tag.remainder;

    const collapsed = collapseAddress(working, allowAddress);
    if (collapsed) working = collapsed.text;

    working = working
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,.!?])/g, '$1')
      .trim();
    working = capitaliseFirst(working);

    // The safeguard. A repaired reply that says nothing is worse than an
    // unrepaired one that says something badly.
    if (working === '') return { text, findings, wholesale: true };

    return { text: working, findings, wholesale };
  }

  return { inspect, repair, addressPattern, carriesAddress };
}
