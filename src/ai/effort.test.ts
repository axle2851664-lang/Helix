import { describe, expect, it } from 'vitest';
import { howHard, howHardToRead, nextEffort } from './effort.js';

describe('how hard to think', () => {
  it.each(['hello', 'hey victor', 'thanks', 'good morning', 'ok great', 'how are you'])('not at all about %s', (said) => expect(howHard(said)).toBe('none'));
  it.each(['who won the match last night', 'open my notes', 'what is the capital of Peru', 'why is the sky blue', 'remind me to call Sam at five', 'hello, can you tell me what the tallest building in the world is right now'])('a moment about %s', (said) => expect(howHard(said)).toBe('low'));
  it.each(['write a python script that renames files', 'compare these two phones', 'should I rent or buy', 'solve 3x + 4 = 19', 'what is 17 * 23', 'plan my week'])('longer about %s', (said) => expect(howHard(said)).toBe('medium'));
  it.each(['think hard about this one', 'prove that there are infinitely many primes', 'explain it step by step', 'take your time'])('as long as it takes when asked to: %s', (said) => expect(howHard(said)).toBe('high'));
  it('what has been found is read and not thought about, unless it is to be weighed', () => { expect(howHardToRead('who won the match')).toBe('none'); expect(howHardToRead('compare the two reviews')).toBe('low'); });
  it('one that will not be told so is told less, and then nothing', () => { expect(nextEffort('none')).toBe('low'); expect(nextEffort('low')).toBeUndefined(); expect(nextEffort('high')).toBeUndefined(); });
});
