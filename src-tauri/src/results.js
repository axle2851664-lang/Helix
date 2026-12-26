// What a page of search results says, read by its shape.
//
// Run in Victor's hidden search window, on somebody else's page. It reads and
// changes nothing. It goes by headings and links rather than by the class
// names, because search sites change those and do not say so.
(() => {
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();
  const site = (host) => host.split('.').slice(-2).join('.');
  const here = site(location.hostname);

  // Engines send a click through themselves first. The address is inside.
  const real = (href) => {
    let url;
    try { url = new URL(href, location.href); } catch { return null; }
    if (site(url.hostname) === here) {
      const inside = url.searchParams.get('uddg') || url.searchParams.get('url') || url.searchParams.get('u');
      if (!inside) return null;
      let found = inside;
      if (/^a1[A-Za-z0-9_-]+$/.test(found)) {
        try { found = atob(found.slice(2).replace(/-/g, '+').replace(/_/g, '/')); } catch { return null; }
      }
      try { url = new URL(found); } catch { return null; }
      if (site(url.hostname) === here) return null;
    }
    return /^https?:$/.test(url.protocol) ? url.href : null;
  };

  const paid = '.result--ad, .b_ad, .b_adLastChild, [data-testid="ad"], [aria-label="Ads"], [aria-label="Sponsored"], [data-text-ad]';
  const isPaid = (link) => link.closest(paid) !== null || /[?&]ad_(?:domain|provider)=|\/aclick\?|\/y\.js\?/.test(link.href);

  const links = [...document.querySelectorAll('a[href]')].filter((link) => !isPaid(link) && real(link.href) !== null);
  const titled = links.filter((link) => link.closest('h1, h2, h3') !== null || link.querySelector('h2, h3') !== null);
  const wordy = links.filter((link) => clean(link.textContent).length >= 18 && !link.closest('header, footer, nav'));
  const chosen = titled.length >= 3 ? titled : wordy;

  const seen = new Set();
  const hits = [];
  for (const link of chosen) {
    const url = real(link.href);
    const heading = link.querySelector('h2, h3') || link;
    const title = clean(heading.textContent);
    const key = url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/[/#?]+$/, '');
    if (title.length < 3 || seen.has(key)) continue;
    seen.add(key);

    // Outwards until the next step would take in another result.
    let block = link;
    while (block.parentElement && block.parentElement !== document.body) {
      const others = chosen.some((other) => other !== link && real(other.href) !== url && block.parentElement.contains(other));
      if (others) break;
      block = block.parentElement;
    }
    const about = [...block.querySelectorAll('p, .result__snippet, div, span, a, td')]
      .filter((part) => part !== link && !part.contains(link) && !link.contains(part))
      .map((part) => clean(part.textContent))
      .filter((text) => text !== title && text.length > 40 && !/^https?:\/\//.test(text))
      .sort((a, b) => b.length - a.length)[0] || '';
    hits.push({ title: title.slice(0, 200), url, snippet: about.slice(0, 400) });
    if (hits.length === 10) break;
  }

  const words = clean(document.body && document.body.innerText).slice(0, 3000);
  return {
    asked: new URLSearchParams(location.search).get('q') || '',
    ready: document.readyState === 'complete',
    // It wants a person. That is for the person, so he stops here.
    blocked: hits.length === 0 && (document.querySelector('#challenge-form, [id*="captcha" i], iframe[src*="captcha" i]') !== null
      || /captcha|unusual traffic|not a robot|bots use|verify (?:that )?you|are you (?:a )?human|confirm this search/i.test(words)),
    hits,
  };
})()
