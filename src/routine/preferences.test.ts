import { describe, expect, it } from 'vitest';

import { detectPreferences, readAnswer } from './preferences.js';

const kinds = (text: string) => detectPreferences(text).map((p) => p.kind);

describe('catching a stated preference', () => {
  it('catches a plain one', () => {
    const found = detectPreferences('I prefer short answers.');
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe('preference');
    expect(found[0]!.text).toBe('I prefer short answers');
    expect(found[0]!.trigger).toBe('i prefer');
  });

  it('catches a dislike as a dislike, not as a preference', () => {
    expect(kinds("I don't like being asked twice.")).toEqual(['dislike']);
    expect(kinds('I hate the notepad opening on its own.')).toEqual(['dislike']);
  });

  it('catches an instruction not to do something', () => {
    expect(kinds('Stop reading my notes aloud.')).toEqual(['prohibition']);
    expect(kinds("Don't open the sidebar unless I ask.")).toEqual(['prohibition']);
  });

  it('catches what to be called', () => {
    const found = detectPreferences('Call me Alex, not sir.');
    expect(found[0]!.kind).toBe('address');
  });

  it('catches a habit the person states about themselves', () => {
    expect(kinds('I usually work in the evenings.')).toEqual(['preference']);
  });
});

describe('what it must not fire on', () => {
  /**
   * "Do you prefer dark mode?" contains "prefer" and states nothing. The
   * single most obvious false positive.
   */
  it('ignores a question that contains the word', () => {
    expect(detectPreferences('Do you prefer dark mode?')).toEqual([]);
    expect(detectPreferences('Which one do I like better')).toEqual([]);
  });

  it('ignores a preference held by somebody else', () => {
    expect(detectPreferences('She always does it that way.')).toEqual([]);
    expect(detectPreferences('They prefer the other one.')).toEqual([]);
    expect(detectPreferences('My brother hates that.')).toEqual([]);
  });

  it('ignores a hypothetical that opens the clause', () => {
    expect(detectPreferences("If I wanted it louder I'd say so.")).toEqual([]);
    expect(detectPreferences('Unless I always need it, leave it off.')).toEqual([]);
  });

  it('ignores a counterfactual that opens with something else', () => {
    expect(detectPreferences("I'd prefer it louder if that were possible.")).toEqual([]);
  });

  /**
   * The other side of that rule. A conditional that trails qualifies an
   * assertion which still stands, and an earlier version of the hypothetical
   * guard matched "unless" anywhere and threw this away.
   */
  it('keeps a prohibition that carries a trailing condition', () => {
    expect(kinds("Don't open the sidebar unless I ask.")).toEqual(['prohibition']);
    expect(kinds('I prefer short answers unless I say otherwise.')).toEqual(['preference']);
  });

  /**
   * The three commonest phrases in the language that a naive /i don't/ rule
   * reads as dislikes. Every one of them states nothing.
   */
  it("does not read 'I don't know' as a dislike", () => {
    expect(detectPreferences("I don't know.")).toEqual([]);
    expect(detectPreferences("I don't think so.")).toEqual([]);
    expect(detectPreferences("I don't understand what you mean.")).toEqual([]);
    expect(detectPreferences("I don't remember.")).toEqual([]);
    expect(detectPreferences("I don't mind either way.")).toEqual([]);
  });

  it('finds nothing in an ordinary request', () => {
    expect(detectPreferences('Open the notepad.')).toEqual([]);
    expect(detectPreferences('What is the weather today')).toEqual([]);
    expect(detectPreferences('Add milk to the shopping list.')).toEqual([]);
  });
});

describe('two preferences in one breath', () => {
  /**
   * "I like the dark theme but I hate the red" is two, and reading it as one
   * gets the second one backwards.
   */
  it('splits on "but" and keeps each the right way round', () => {
    const found = detectPreferences('I like the dark theme but I hate the red.');
    expect(found).toHaveLength(2);
    expect(found[0]!.kind).toBe('preference');
    expect(found[0]!.text).toContain('dark theme');
    expect(found[1]!.kind).toBe('dislike');
    expect(found[1]!.text).toContain('red');
  });

  it('does not split on a comma inside one preference', () => {
    const found = detectPreferences('I prefer short, direct answers.');
    expect(found).toHaveLength(1);
    expect(found[0]!.text).toBe('I prefer short, direct answers');
  });

  it('splits two sentences', () => {
    expect(kinds("Call me Alex. I don't like nicknames.")).toEqual(['address', 'dislike']);
  });
});

/* Each has the shape of a preference and is about this moment only. */
describe('what is not worth remembering', () => {
  it.each([
    'stop', 'never mind', 'never mind that', "don't open that", 'I like that', "I don't want that",
    'I want you to write me an essay', 'I want a picture of a dog', 'make sure you save it',
    'call me back later', 'stop the timer', 'stop the music please',
  ])('does not ask about %j', (text) => expect(detectPreferences(text)).toEqual([]));

  it.each([
    'I always want short answers', 'from now on use metric', 'never open the sidebar unless I ask',
    'I always work late', 'I prefer short meetings', 'Call me Vice',
  ])('still asks about %j', (text) => expect(detectPreferences(text)).toHaveLength(1));
});

describe('reading a yes or a no', () => {
  it.each(['yes', 'yes please', 'yeah remember that', 'go ahead', 'do it'])('%j is a yes', (text) =>
    expect(readAnswer(text)).toBe(true));
  it.each(['no', 'no thanks', 'nah', "don't"])('%j is a no', (text) =>
    expect(readAnswer(text)).toBe(false));
  // These used to save, or refuse for good, and then run the request as well.
  it.each(['ok open the notepad', 'no open the notepad', 'right what time'])(
    '%j is a new request',
    (text) => expect(readAnswer(text)).toBeNull(),
  );
});
