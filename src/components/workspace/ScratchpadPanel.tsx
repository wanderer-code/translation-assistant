import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '@/db/database';
import { storageError } from '@/db/repository';
import type { Book, Chapter } from '@/types/schema';

function Scratchpad({ scope, id, saved }: { scope: 'Book' | 'Chapter'; id: string; saved: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const value = useRef<string | null>(null);
  const revision = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const inFlight = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const text = value.current;
    if (text === null) return;
    const savingRevision = revision.current;
    value.current = null;
    inFlight.current = inFlight.current.then(async () => {
      try {
        const change = { scratchpad: text, updatedAt: new Date().toISOString() };
        const updated = scope === 'Book' ? await db.books.update(id, change) : await db.chapters.update(id, change);
        if (!updated) throw new Error('The scratchpad is no longer available.');
        if (savingRevision === revision.current) { setPending(false); setError(''); }
      } catch (error) {
        if (savingRevision === revision.current) {
          value.current = text;
          setPending(true);
          setError(storageError(error, 'save the scratchpad'));
        }
      }
    });
  }, [id, scope]);

  useEffect(() => () => { if (timer.current !== undefined) flush(); }, [flush]);
  useEffect(() => {
    if (!pending) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ''; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  return <div className="scratchpad-editor">
    <textarea className="editorial-input" dir="auto" aria-label={`${scope} notes`} value={draft ?? saved} onChange={(event) => {
      const text = event.target.value;
      revision.current++;
      value.current = text;
      setDraft(text); setPending(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 400);
    }} onBlur={flush} />
    {error ? <p className="notice error" role="alert">{error} <button className="text-button" onClick={flush}>Retry save</button></p> :
      <span className="muted" role="status">{pending ? 'Saving notes…' : 'Notes saved locally'}</span>}
  </div>;
}

export function ScratchpadPanel({ book, chapter, open }: { book: Book; chapter: Chapter; open: boolean }) {
  const [scope, setScope] = useState<'Book' | 'Chapter'>('Chapter');
  return <section className="phase3-panel" aria-label="Notes" hidden={!open}>
    <div className="editorial-bar" role="group" aria-label="Notes scope">{(['Book', 'Chapter'] as const).map((value) =>
      <button className="button" key={value} aria-pressed={scope === value} onClick={() => setScope(value)}>{value}</button>)}</div>
    <div hidden={scope !== 'Book'}><Scratchpad scope="Book" id={book.id} saved={book.scratchpad ?? ''} /></div>
    <div hidden={scope !== 'Chapter'}><Scratchpad scope="Chapter" id={chapter.id} saved={chapter.scratchpad ?? ''} /></div>
  </section>;
}
