import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlossaryDetails, GlossaryForm } from './GlossaryPanel';
import type { GlossaryDraft } from '@/engines/glossary';
import type { CollocationEntry, GlossaryEntry, LexicalWordEntry } from '@/types/schema';
import { placeContextualTool } from './placeContextualTool';

export type LookupTab = 'phrase' | 'word' | 'glossary';
export type LookupRequest = { term: string; rect: DOMRect; tab?: LookupTab; add?: boolean; missing?: GlossaryEntry[]; trigger?: HTMLElement };
const tabs = { phrase: 'Phrase / Collocation', word: 'Single Word', glossary: 'Project Glossary' };

export function SmartContextualPopover({ request, collocations, words, glossary, save, close, busy, error }: {
  request: LookupRequest; collocations: CollocationEntry[]; words: LexicalWordEntry[]; glossary: GlossaryEntry[];
  save: (draft: GlossaryDraft) => Promise<boolean>; close: () => void; busy: boolean; error: string;
}) {
  const [tab, setTab] = useState<LookupTab>(request.tab ?? 'phrase');
  const [adding, setAdding] = useState(!!request.add);
  const [feedback, setFeedback] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(close);
  function closeAndRestore() {
    closeRef.current();
    request.trigger?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => { closeRef.current = close; });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const place = () => placeContextualTool(element, request.rect, true);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [request.rect]);
  useEffect(() => {
    if (request.trigger) closeButton.current?.focus({ preventScroll: true });
    function outside(event: Event) {
      if (event.target instanceof Node && !box.current?.contains(event.target)) closeRef.current();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      closeRef.current();
      request.trigger?.focus({ preventScroll: true });
    }
    const resize = () => closeRef.current();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', outside, true);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', outside, true);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', resize);
    };
  }, [request.trigger]);

  return createPortal(<section className="contextual-popover" aria-label={request.missing ? 'Missing glossary terms' : 'Contextual lookup'} ref={box}>
    <div className="comments-heading"><h2>{request.missing ? 'Missing glossary terms' : request.term}</h2><button ref={closeButton} className="text-button" onClick={closeAndRestore}>Close</button></div>
    {!request.missing && <div className="editorial-bar" role="tablist" aria-label="Lookup categories">{(Object.keys(tabs) as LookupTab[]).map((value) =>
      <button className="button" role="tab" aria-selected={tab === value} key={value} onClick={() => setTab(value)}>{tabs[value]}</button>)}</div>}
    <div role={request.missing ? undefined : 'tabpanel'} aria-label={request.missing ? undefined : tabs[tab]}>
      {tab === 'phrase' && (collocations.length ? <ul className="editorial-items">{collocations.map((item) => <li key={item.phrase}>
        <strong>{item.phrase}</strong>{item.register && ` · ${item.register}`}<p className="fa-copy" dir="rtl" lang="fa">{item.persianEquivalents.join('، ')}</p>{item.note && <p dir="auto">{item.note}</p>}
      </li>)}</ul> : <p>No matching collocations in this chapter’s enrichment pack.</p>)}
      {tab === 'word' && (words.length ? <ul className="editorial-items">{words.map((item) => <li key={item.word}>
        <strong>{item.word}</strong>{item.pos && ` · ${item.pos}`}{item.lemma && item.lemma !== item.word && <p>Lemma: {item.lemma}</p>}
        {!!item.meanings.length && <p dir="auto">{item.meanings.join(' · ')}</p>}
        {!!item.contextualEquivalents.length && <p className="fa-copy" dir="rtl" lang="fa">{item.contextualEquivalents.join('، ')}</p>}
        {!!item.wordFormation?.length && <p dir="auto">{item.wordFormation.join(' · ')}</p>}{item.note && <p dir="auto">{item.note}</p>}
      </li>)}</ul> : <p>No matching words in this chapter’s enrichment pack.</p>)}
      {tab === 'glossary' && <>
        {glossary.length ? <ul className="editorial-items">{glossary.map((entry) => <li key={entry.id}><GlossaryDetails entry={entry} />
          {request.missing && entry.targetEquivalents.map((value) => <button key={value} className="button fa-copy" dir="rtl" onClick={async () => {
            try { await navigator.clipboard.writeText(value); setFeedback('Copied.'); }
            catch { setFeedback('Clipboard unavailable. Select and copy the term manually.'); }
          }}>Copy {value}</button>)}
        </li>)}</ul> : <p>No matching project glossary entries.</p>}
        {!request.missing && (adding ? <GlossaryForm term={request.term} busy={busy} save={save} cancel={() => setAdding(false)} /> :
          <button className="text-button" onClick={() => setAdding(true)}>+ Save to Glossary</button>)}
      </>}
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}{feedback && <p role="status">{feedback}</p>}
  </section>, document.body);
}
