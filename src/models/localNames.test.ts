import { describe, expect, it } from 'vitest';
import { explainLocalMiss, matchLocalModel, splitModelId } from './localNames.js';

const INSTALLED = ['llama3.1:8b', 'qwen2.5-coder:14b', 'deepseek-r1:7b'];

describe('splitModelId', () => {
  it('splits family, version and size', () => {
    expect(splitModelId('llama3.1:8b')).toEqual({
      id: 'llama3.1:8b',
      family: 'llama',
      version: '3.1',
      size: '8b',
    });
  });

  /*
    The family is the leading word, not the whole stem. Nobody says
    "qwen2.5-coder" out loud; they say qwen. A rule that kept the stem
    matched nothing a person would actually ask for.
  */
  it('takes the leading word as the family', () => {
    const parts = splitModelId('qwen2.5-coder:14b');
    expect(parts.family).toBe('qwen');
    expect(parts.version).toBe('2.5');
    expect(parts.size).toBe('14b');
  });

  it('does not read a name suffix as a version', () => {
    expect(splitModelId('deepseek-r1:7b')).toMatchObject({ family: 'deepseek', version: '' });
  });

  it('treats latest as no size, since nobody says it', () => {
    expect(splitModelId('mistral:latest').size).toBe('');
  });

  it('copes with no tag at all', () => {
    expect(splitModelId('phi3').size).toBe('');
  });
});

describe('matchLocalModel', () => {
  it('matches a family said on its own', () => {
    expect(matchLocalModel('use llama', INSTALLED)).toBe('llama3.1:8b');
  });

  it('matches the exact id', () => {
    expect(matchLocalModel('switch to llama3.1:8b', INSTALLED)).toBe('llama3.1:8b');
  });

  it('matches with the size said', () => {
    expect(matchLocalModel('use deepseek 7b', INSTALLED)).toBe('deepseek-r1:7b');
  });

  it('matches a family nowhere near the others', () => {
    expect(matchLocalModel('run qwen please', INSTALLED)).toBe('qwen2.5-coder:14b');
  });

  it('is unbothered by punctuation and case', () => {
    expect(matchLocalModel('Use LLAMA, please!', INSTALLED)).toBe('llama3.1:8b');
  });

  it('names nothing when nothing is installed', () => {
    expect(matchLocalModel('use llama', [])).toBeNull();
  });

  it('names nothing for a model that is not installed', () => {
    expect(matchLocalModel('use gemma', INSTALLED)).toBeNull();
  });

  it('does not match on an empty request', () => {
    expect(matchLocalModel('', INSTALLED)).toBeNull();
  });

  /*
    The important refusal. Two llamas installed and "use llama" picks
    out neither - guessing would commit gigabytes of memory on a coin
    flip with no way for the person to know it happened.
  */
  it('refuses to choose between two of the same family', () => {
    const both = ['llama3.1:8b', 'llama3.1:70b'];
    expect(matchLocalModel('use llama', both)).toBeNull();
  });

  it('picks between them once a size is said', () => {
    const both = ['llama3.1:8b', 'llama3.1:70b'];
    expect(matchLocalModel('use llama 70b', both)).toBe('llama3.1:70b');
    expect(matchLocalModel('use llama 8b', both)).toBe('llama3.1:8b');
  });

  it('picks between versions when one is said', () => {
    const both = ['llama3.1:8b', 'llama2.0:8b'];
    expect(matchLocalModel('use llama 3.1', both)).toBe('llama3.1:8b');
  });

  it('allows a space before the size, as speech transcribes it', () => {
    expect(matchLocalModel('use deepseek 7 b', INSTALLED)).toBe('deepseek-r1:7b');
  });

  it('refuses when the size said matches nothing', () => {
    expect(matchLocalModel('use llama 70b', INSTALLED)).toBeNull();
  });
});

describe('explainLocalMiss', () => {
  it('says so when nothing is installed', () => {
    expect(explainLocalMiss('use llama', [])).toContain('No local models are installed');
  });

  /* "Which one" and "you do not have that" send you to different places. */
  it('asks which one when several share the family', () => {
    const both = ['llama3.1:8b', 'llama3.1:70b'];
    const said = explainLocalMiss('use llama', both);
    expect(said).toContain('Which one?');
    expect(said).toContain('llama3.1:70b');
  });

  it('lists what is installed when the family is unknown', () => {
    const said = explainLocalMiss('use gemma', INSTALLED);
    expect(said).toContain('could not find that');
    expect(said).toContain('llama3.1:8b');
  });

  it('does not tell someone to install what they already have', () => {
    const both = ['llama3.1:8b', 'llama3.1:70b'];
    expect(explainLocalMiss('use llama', both)).not.toContain('Pull one');
  });
});
