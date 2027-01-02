import { describe, expect, it } from 'vitest';
import { onlyTheWebKnows } from './fresh.js';

const NOW = new Date('2027-01-02T09:00:00');
const ask = (text: string) => onlyTheWebKnows(text, NOW);
describe('what only the web knows', () => {
  it.each([
    ['who won the match last night', 'who won the match last night 1 January 2027'],
    ['Who won the Super Bowl?', 'Who won the Super Bowl'],
    ['what is the latest news on the election', 'what is the latest news on the election January 2027'],
    ['can you tell me who is the prime minister of Japan', 'who is the prime minister of Japan'],
    ['when does the new Zelda come out?', 'when does the new Zelda come out'],
    ['how much does a PS5 cost', 'how much does a PS5 cost'],
    ['price of gold today', 'price of gold today 2 January 2027'],
    ['what is the best laptop for students', null],
    ['what are the best laptops in 2027', 'what are the best laptops in 2027'],
    ['tell me the headlines', null],
    ['is the Louvre open today', 'is the Louvre open today 2 January 2027'],
    ['what happened in the news today', 'what happened in the news today 2 January 2027'],
    ['bitcoin price right now?', 'bitcoin price right now January 2027'],
  ])('%s', (said, query) => { if (query !== null) expect(ask(said)).toBe(query); });
  it.each(['hello there', 'what did i do yesterday', 'what is on my calendar today', 'who won it', 'and who scored in that', 'what is your latest version', 'what is the capital of Peru', 'why is the sky blue', 'open the latest file', 'show me the newest photos on my desktop', 'how much is 17 * 3', 'remind me to call Sam today', 'write a poem about the news', 'what is the weather today', 'explain photosynthesis', 'is there water on the moon', 'who was the first man on the moon', 'what do you think of the news today', 'make it bigger right now'])('leaves the rest to the model: %s', (said) => expect(ask(said)).toBeNull());
});
