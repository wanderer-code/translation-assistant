import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/ui/dialog';
import { db } from '@/db/database';
import { storageError } from '@/db/repository';
import { useLocalQuery } from '@/db/useLocalQuery';
import { saveGlossary, type GlossaryDraft } from '@/engines/glossary';
import type { GlossaryEntry } from '@/types/schema';

export function GlossaryForm({ term, entry, save, cancel, busy }: {
  term?: string; entry?: GlossaryEntry; save: (draft: GlossaryDraft, id?: string) => Promise<boolean>; cancel: () => void; busy: boolean;
}) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (field: string) => String(fields.get(field) ?? '');
    if (await save({ sourceTerm: value('term'), targetEquivalents: value('equivalents').split(/\r?\n/u),
      category: value('category'), notes: value('notes') }, entry?.id)) cancel();
  }
  return <form className="phase3-form glossary-form" onSubmit={submit}>
    <label>English source term<input className="editorial-input" name="term" defaultValue={entry?.sourceTerm ?? term} required /></label>
    <label>Persian equivalents (one per line)<textarea className="editorial-input fa-copy" name="equivalents" dir="rtl" lang="fa" defaultValue={entry?.targetEquivalents.join('\n')} required /></label>
    <label>Category<input className="editorial-input" name="category" defaultValue={entry?.category} /></label>
    <label>Usage notes<textarea className="editorial-input" name="notes" dir="auto" defaultValue={entry?.notes} /></label>
    <div className="editorial-bar"><button className="button primary" disabled={busy}>Save term</button><button className="text-button" type="button" onClick={cancel}>Cancel</button></div>
  </form>;
}

export function GlossaryDetails({ entry }: { entry: GlossaryEntry }) {
  return <><strong>{entry.sourceTerm}</strong>{entry.category && <span> · {entry.category}</span>}
    <p className="fa-copy" dir="rtl" lang="fa">{entry.targetEquivalents.join('، ')}</p>{entry.notes && <p dir="auto">{entry.notes}</p>}</>;
}

export function GlossaryPanel({ entries, matches, save, remove, busy, error, embedded = false }: {
  entries: GlossaryEntry[]; matches: GlossaryEntry[]; save: (draft: GlossaryDraft, id?: string) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>; busy: boolean; error: string; embedded?: boolean;
}) {
  const [editing, setEditing] = useState<GlossaryEntry | 'new' | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const matched = new Set(matches.map(({ id }) => id));
  return <section className={embedded ? 'book-glossary' : 'phase3-panel'} aria-label="Project glossary">
    <Modal title={editing && editing !== 'new' ? 'Edit glossary term' : 'New glossary term'} description="Terms are shared across chapters in this book."
      trigger={<button className="button">New term</button>} open={!!editing} busy={busy} onOpenChange={(value) => setEditing(value ? 'new' : null)}>
      <GlossaryForm key={editing === 'new' ? 'new' : editing?.id} entry={editing && editing !== 'new' ? editing : undefined} busy={busy} save={save} cancel={() => setEditing(null)} />
      {error && <p className="notice error phase3-form" role="alert">{error}</p>}
    </Modal>
    {!entries.length && <p>Add a term to reuse its Persian equivalents across this book.</p>}
    {error && !editing && <p className="notice error" role="alert">{error}</p>}
    <ul className="editorial-items">{[...entries].sort((a, b) => Number(matched.has(b.id)) - Number(matched.has(a.id)) || a.sourceTerm.localeCompare(b.sourceTerm)).map((entry) => <li key={entry.id}>
      <GlossaryDetails entry={entry} />{matched.has(entry.id) && <p className="muted">In active paragraph</p>}
      <div className="editorial-bar"><button className="text-button" onClick={() => setEditing(entry)}>Edit</button>
        {deleting === entry.id ? <><button className="text-button" disabled={busy} onClick={async () => {
          if (await remove(entry.id)) setDeleting(null);
        }}>Confirm delete</button><button className="text-button" onClick={() => setDeleting(null)}>Cancel</button></>
          : <button className="text-button" onClick={() => setDeleting(entry.id)}>Delete</button>}</div>
    </li>)}</ul>
  </section>;
}

export function ProjectGlossaryModal({ bookId }: { bookId: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const entries = useLocalQuery(() => open ? db.glossary.where('bookId').equals(bookId).toArray() : Promise.resolve([]), [bookId, open]);
  async function change(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); return true; }
    catch (error) {
      setError(error instanceof Error && error.name === 'Error' ? error.message : storageError(error, 'update the glossary'));
      return false;
    } finally { setBusy(false); }
  }
  return <Modal title="Project glossary" description="Manage the terms shared across this book." open={open} busy={busy}
    onOpenChange={(value) => { setOpen(value); setError(''); }} trigger={<button className="button">Glossary</button>}>
    {entries?.error ? <p className="notice error book-glossary" role="alert">{storageError(entries.error, 'read the glossary')}</p> :
      <GlossaryPanel embedded entries={entries?.data ?? []} matches={[]} error={error} busy={busy}
        save={(draft, id) => change(() => saveGlossary(bookId, draft, id))} remove={(id) => change(() => db.glossary.delete(id))} />}
  </Modal>;
}
