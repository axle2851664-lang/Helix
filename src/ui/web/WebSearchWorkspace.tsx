import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { numbersIn, type OpenPage, type WebState } from '../../web/WebDesk.js';
import { prosePieces } from '../chat/messageParts.js';
import { Icon } from '../components/Icon.js';
import { useVictor } from '../VictorProvider.js';

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const DOING: Readonly<Record<WebState['phase'], string>> = { idle: '', searching: 'Searching the web\u2026', reading: 'Found. Reading the best pages\u2026', writing: 'Writing an answer from them\u2026', done: '' };

/**
 * Searching the web, with the answer and its sources beside each other.
 *
 * Every number in the answer goes to the page that it was taken from, which can
 * be read here or opened in Chrome. What could not be asked is told apart from
 * what found nothing, since they are not the same answer.
 */
export function WebSearchWorkspace() {
  const { web, research, runner } = useVictor();
  const state = useSyncExternalStore(web.subscribe, () => web.state);
  const { phase, results, finding, answer, strays, trouble, page, query } = state;
  const [words, setWords] = useState(query);
  const [lit, setLit] = useState<number | null>(null);
  const [chrome, setChrome] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const before = state.before.filter((one) => one !== query).slice(0, 6);
  const blocked = research.blocked;
  const busy = phase === 'searching' || phase === 'reading' || phase === 'writing';
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { setLit(null); setChrome(null); }, [query]);
  const search = (text: string) => { setWords(text); void web.go(text); };
  const toSource = (n: number) => { setLit(n); list.current?.querySelector(`[data-source="${n}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const inChrome = async (url: string) => { setChrome(null); const done = await runner.run('chrome.do', { what: 'go', url, fresh: 'tab' }); if (done.status !== 'ok') setChrome(done.message); };
  const cited = answer === null ? [] : numbersIn(answer);
  const read = new Set(finding?.pages.map((one) => one.url));
  const orders = new Set(finding?.suspicious.map((one) => one.url));

  return (
    <div className="hx-page hx-web">
      {blocked === null ? null : <div className="hx-notice hx-notice--warn" role="alert">{blocked}</div>}
      <section className="hx-panel">
        <form className="hx-imgsearch__bar" onSubmit={(event) => { event.preventDefault(); search(words); }}>
          <input ref={box} className="hx-input" value={words} maxLength={300} placeholder="Ask anything, or paste the address of a page" aria-label="What to look up, or the address of a page to read" autoComplete="off" onChange={(event) => setWords(event.target.value)} />
          <button type="submit" className="hx-btn" disabled={words.trim() === '' || blocked !== null}><Icon name="globe" size={15} />Search</button>
          {busy ? <button type="button" className="hx-btn hx-btn--quiet" onClick={() => web.stop()}>Stop</button> : query === '' && page === null ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { web.clear(); setWords(''); box.current?.focus(); }}>Clear</button>}
        </form>
        {busy ? <p className="hx-web__doing" role="status">{DOING[phase]}</p> : null}
        {before.length === 0 || busy ? null : (
          <p className="hx-web__before"><span>Before:</span>{before.map((one) => <button key={one} type="button" onClick={() => search(one)}>{one}</button>)}<button type="button" className="hx-web__forget" title="They are only kept until Victor is closed" onClick={() => web.forget()}>Forget these</button></p>
        )}
      </section>

      {page === null ? null : <Reader page={page} onClose={() => web.closePage()} onSum={() => void web.sumUp()} onChrome={() => void inChrome(page.url)} />}
      {chrome === null ? null : <p className="hx-imgsearch__problem" role="alert">{chrome}</p>}

      {results.length === 0 && phase !== 'done' ? null : (
        <div className="hx-web__both">
          <section className="hx-panel hx-web__answer" aria-label="The answer">
            <h2 className="hx-panel__title">{query}</h2>
            {answer !== null ? <Cited text={answer} titles={results.map((one) => one.title)} onSource={toSource} /> : busy ? <p className="hx-muted">{phase === 'writing' ? 'He is writing it from the pages beside this.' : 'The pages are beside this already. The answer comes once the best of them have been read.'}</p> : null}
            {answer !== null && cited.length === 0 ? <p className="hx-notice hx-notice--warn">None of this names a source, so take it as less sure than it sounds.</p> : null}
            {answer !== null && strays > 0 && cited.length > 0 ? <p className="hx-web__orders">He named {strays === 1 ? 'a page that is' : `${strays} pages that are`} not in the list, and the number was taken out. Do not count on what has no number beside it.</p> : null}
            {trouble === null ? null : <p className="hx-imgsearch__problem" role="alert">{trouble}</p>}
            {phase === 'done' && results.length === 0 && finding !== null ? <p className="hx-muted">{finding.answered.length === 0 ? 'Nothing could be asked, so this is not the same as there being no answer. Why is below.' : `Nothing useful came back from ${finding.answered.join(', ')}.`}</p> : null}
            {finding !== null && results.length > 0 && !finding.searched ? <p className="hx-notice hx-notice--warn">The web itself could not be searched, so these come only from an encyclopaedia, a technology forum and news feeds.</p> : null}
            {answer === null || busy ? null : <p className="hx-web__foot">Written from {finding?.pages.length === 0 ? 'the short extracts only' : `${finding?.pages.length} ${finding?.pages.length === 1 ? 'page' : 'pages'}, up to the first 8,000 letters of each, and extracts of the rest`}. Open a source before relying on it for anything that matters. <button type="button" onClick={() => void web.again()}>Write it again</button></p>}
          </section>
          {results.length === 0 ? null : (
            <section className="hx-panel hx-web__sources" aria-label="Sources">
              <h2 className="hx-panel__title">Sources</h2>
              <ol ref={list}>
                {results.map((one, i) => (
                  <li key={one.url} data-source={i + 1} data-lit={lit === i + 1} data-cited={cited.includes(i + 1)}>
                    <b className="hx-web__number">{i + 1}</b>
                    <div>
                      <button type="button" className="hx-web__title" title="Read it here" onClick={() => void web.read(one.url, one.title)}>{one.title}</button>
                      <small>{hostOf(one.url)}{read.has(one.url) ? ', page read' : ''}{one.provider === '' ? '' : `, by ${one.provider}`}</small>
                      {one.snippet === '' ? null : <p>{one.snippet}</p>}
                      {orders.has(one.url) ? <p className="hx-web__orders">This page has words in it that are meant to give orders to an assistant. They were treated as part of the page, and not followed.</p> : null}
                      <span className="hx-web__acts"><button type="button" onClick={() => void web.read(one.url, one.title)}>Read here</button><button type="button" onClick={() => void inChrome(one.url)}>Open in Chrome</button></span>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
      <Asked state={state} />
    </div>
  );
}

/** With each number a way to the page that it stands for. */
function Cited({ text, titles, onSource }: { text: string; titles: readonly string[]; onSource: (n: number) => void }) {
  const plain = (words: string, key: string) => words.split(/(\[\d+\])/).map((part, i) => {
    const n = Number(/^\[(\d+)\]$/.exec(part)?.[1]);
    return Number.isNaN(n) || n === 0 ? part : <button key={`${key}.${i}`} type="button" className="hx-web__cite" title={titles[n - 1]} aria-label={`Source ${n}: ${titles[n - 1] ?? ''}`} onClick={() => onSource(n)}>{n}</button>;
  });
  return <div className="hx-web__prose">{prosePieces(text.replace(/^#+ (.+)$/gm, '**$1**')).map((one, i) => (one.kind === 'bold' ? <strong key={i}>{plain(one.text, `${i}`)}</strong> : one.kind === 'italic' ? <em key={i}>{plain(one.text, `${i}`)}</em> : one.kind === 'link' ? <a key={i} href={one.text} target="_blank" rel="noreferrer">{one.text}</a> : <span key={i}>{plain(one.text, `${i}`)}</span>))}</div>;
}

function Reader({ page, onClose, onSum, onChrome }: { page: OpenPage; onClose: () => void; onSum: () => void; onChrome: () => void }) {
  const top = useRef<HTMLElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [page.url]);
  return (
    <section ref={top} className="hx-panel hx-web__page" aria-label="The page">
      <header>
        <div><h2 className="hx-panel__title">{page.title}</h2><small>{hostOf(page.url)}</small></div>
        <span className="hx-web__acts">
          {page.phase !== 'ready' || page.summary !== null ? null : <button type="button" disabled={page.summing} onClick={onSum}>{page.summing ? 'Summing up\u2026' : 'Sum it up'}</button>}
          <button type="button" onClick={onChrome}>Open in Chrome</button>
          <button type="button" onClick={onClose}>Close</button>
        </span>
      </header>
      {page.phase === 'reading' ? <p className="hx-muted" role="status">Reading it{'\u2026'}</p> : null}
      {page.trouble === null ? null : <p className="hx-imgsearch__problem" role="alert">{page.trouble}</p>}
      {page.orders ? <p className="hx-web__orders">This page has words in it that are meant to give orders to an assistant. They are treated as part of the page, and not followed.</p> : null}
      {page.summary === null ? null : <div className="hx-web__sum"><b>In short</b><Cited text={page.summary} titles={[]} onSource={() => undefined} /></div>}
      {page.text === '' ? null : <div className="hx-web__text">{page.text}</div>}
    </section>
  );
}

/** Where he looks, and which of them answered this time. */
function Asked({ state: { finding } }: { state: WebState }) {
  const { research, settings } = useVictor();
  const all = research.coverage.filter((one) => one.wanted);
  return (
    <details className="hx-panel hx-web__asked" open={finding !== null && finding.results.length === 0}>
      <summary>Where he looks</summary>
      <ul className="hx-list">
        {all.map((one) => {
          const failed = finding?.failures.find((each) => each.provider === one.name)?.reason ?? null;
          const answered = finding?.answered.includes(one.name) === true;
          const why = failed ?? one.reason;
          return <li key={one.name}><span className={`hx-dot hx-dot--${why !== null ? 'off' : 'ok'}`} /> <strong>{one.name}</strong>{answered ? ' \u2014 asked this time' : ''}<br /><span className="hx-muted">{why ?? one.covers}</span></li>;
        })}
      </ul>
      <p className="hx-muted">The web searches are tried one after another until one finds something. The encyclopaedia and the forum are only asked when none could, and the headlines when it is about the news. {settings.get('allowPaidSearch') ? 'Paid search is turned on in Settings, and can cost money.' : 'None of these cost money.'} What you search for goes to the one that is asked, and the pages that are found go to the model that writes the answer.</p>
    </details>
  );
}
