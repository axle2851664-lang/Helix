import { describe, expect, it } from 'vitest';
import { pageText } from '../actions/web.js';
import { Gaming } from './Gaming.js';

describe('keeping out of a game’s way', () => {
  const make = (mode: 'auto' | 'on' | 'off') => {
    let now: 'none' | 'media' | 'game' = 'none';
    const gaming = new Gaming({ sample: async () => now, mode: () => mode });
    return { gaming, see: async (what: typeof now) => { now = what; await gaming.tick(); } };
  };

  it('believes it after two looks, and stops believing it the same way', async () => {
    const { gaming, see } = make('auto');
    const told: boolean[] = [];
    gaming.subscribe((easy) => told.push(easy));
    await see('game');
    expect(gaming.easy).toBe(false);
    await see('game');
    expect(gaming.easy).toBe(true);
    await see('none');
    expect(gaming.easy).toBe(true);
    await see('none');
    expect(told).toEqual([true, false]);
  });

  it('is not fooled by a film, and does as it is told', async () => {
    const auto = make('auto');
    await auto.see('media');
    await auto.see('media');
    expect(auto.gaming.easy).toBe(false);
    expect(make('on').gaming.easy).toBe(true);
    const off = make('off');
    await off.see('game');
    await off.see('game');
    expect(off.gaming.easy).toBe(false);
  });
});

describe('reading a page in the background', () => {
  it('keeps the words and drops the machinery', () => {
    const page = pageText('<html><head><title>Tea &amp; cake</title><style>p{}</style></head><body><nav>Home</nav><h1>Tea</h1><script>steal()</script><p>It&#39;s <b>hot</b>.</p><ul><li>One</li></ul><!-- hidden --></body></html>');
    expect(page.title).toBe('Tea & cake');
    expect(page.text).toBe("Tea\nIt's hot .\n- One");
    expect(page.text).not.toMatch(/steal|hidden|Home/);
  });
});
