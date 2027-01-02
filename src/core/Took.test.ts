import { describe, expect, it } from 'vitest';
import { asksHowLong, begin, sayTook } from './Took.js';

describe('how long it took', () => {
  it.each(['how long did that take', 'how long did it take you?', 'how fast was that', 'why was that so slow?', 'what took you so long', 'and how quick was it'])('is asked by %s', (said) => expect(asksHowLong(said)).toBe(true));
  it.each(['how long did the war take', 'how long does it take to boil an egg', 'how fast is light', 'how long did that film take to make'])('is not asked by %s', (said) => expect(asksHowLong(said)).toBe(false));
  it('is said as it was measured, and what it was spent on', () => { expect(sayTook({ ...begin(1_000), first: 2_400, ended: 4_000, searched: 900, asked: 1, model: 'Mistral 5 Flash', effort: 'none', given: 4_000, kept: 3_000 })).toBe('The first words were there after 1.4 seconds, and all of it after 3.0 seconds. Looking it up took 0.9 seconds of that. Mistral 5 Flash was asked once, and answered without thinking about it first. 75% of what it had to read it still knew from the last time.'); });
  it('without a model, and when it came all at once', () => { expect(sayTook({ ...begin(0), ended: 40 })).toBe('It took no time at all. I did not need a model for it.'); expect(sayTook({ ...begin(0), first: 950, ended: 1_000, asked: 2, model: null, effort: null })).toBe('It took 1.0 second. The model was asked twice. It was not told how hard to think, so it thought for as long as it liked.'); });
  it('nothing before it is nothing to tell', () => { expect(sayTook(undefined)).toBeNull(); expect(sayTook(begin(0))).toBeNull(); });
});
