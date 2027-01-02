import { describe, expect, it } from 'vitest';

import { describeSelection, rankVoices, scoreVoice, selectVoice } from './rank.js';
import type { SelectionWords, SpeechVoice, VoicePreference } from './types.js';

const voice = (name: string, lang = 'en-GB'): SpeechVoice => ({ id: name, name, lang });

const LOOKING_FOR_ADA: VoicePreference = {
  languageTags: ['en-gb'],
  preferredNames: ['ada'],
  againstNames: ['grace'],
};

describe('ranking voices against what was asked for', () => {
  it('puts the asked-for language first', () => {
    expect(scoreVoice(voice('x', 'en-GB'), LOOKING_FOR_ADA)).toBeGreaterThan(
      scoreVoice(voice('x', 'en-US'), LOOKING_FOR_ADA),
    );
  });

  it('counts a related region above an unrelated language', () => {
    expect(scoreVoice(voice('x', 'en-US'), LOOKING_FOR_ADA)).toBeGreaterThan(
      scoreVoice(voice('x', 'fr-FR'), LOOKING_FOR_ADA),
    );
  });

  it('treats an underscore tag as the same thing', () => {
    expect(scoreVoice(voice('x', 'en_GB'), LOOKING_FOR_ADA)).toBe(
      scoreVoice(voice('x', 'en-GB'), LOOKING_FOR_ADA),
    );
  });

  it('ranks a name it was told to prefer above one it was told to avoid', () => {
    expect(selectVoice([voice('Grace'), voice('Ada')], LOOKING_FOR_ADA)?.name).toBe('Ada');
  });

  it('still returns a voice it was told to avoid when there is nothing else', () => {
    expect(selectVoice([voice('Grace')], LOOKING_FOR_ADA)?.name).toBe('Grace');
  });

  it('returns every voice, best first', () => {
    const ranked = rankVoices([voice('Grace'), voice('Ada')], LOOKING_FOR_ADA);
    expect(ranked.map((entry) => entry.voice.name)).toEqual(['Ada', 'Grace']);
  });

  it('has nothing to offer when nothing is installed', () => {
    expect(selectVoice([], LOOKING_FOR_ADA)).toBeNull();
  });

  /**
   * The reason this takes a preference rather than holding one. Two callers,
   * one list of voices, opposite answers - and neither had to know about the
   * other.
   */
  it('gives opposite answers to opposite preferences', () => {
    const installed = [voice('Grace'), voice('Ada')];
    const mirrored: VoicePreference = {
      languageTags: ['en-gb'],
      preferredNames: ['grace'],
      againstNames: ['ada'],
    };
    expect(selectVoice(installed, LOOKING_FOR_ADA)?.name).toBe('Ada');
    expect(selectVoice(installed, mirrored)?.name).toBe('Grace');
  });
});

describe('saying what was actually chosen', () => {
  const WORDS: SelectionWords = {
    none: 'nothing installed',
    matched: (v) => `matched ${v.name}`,
    otherRegion: (v) => `near miss ${v.name}`,
    wrongLanguage: (v) => `wrong language ${v.name}`,
  };

  it.each([
    [null, 'nothing installed'],
    [voice('Ada', 'en-GB'), 'matched Ada'],
    [voice('Ada', 'en-US'), 'near miss Ada'],
    [voice('Ada', 'fr-FR'), 'wrong language Ada'],
  ])('%s is described as %s', (chosen, expected) => {
    expect(describeSelection(chosen, LOOKING_FOR_ADA, WORDS)).toBe(expected);
  });
});
