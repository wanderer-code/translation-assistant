import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from './ui/dialog';
import { downloadFile } from '@/engines/download';
import { getBook, storageError } from '@/db/repository';
import type { Book } from '@/types/schema';
import type { readProjectBackup } from '@/engines/backup';

export function ProjectBackup({ book }: { book?: Book }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pdfs, setPdfs] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [project, setProject] = useState<Awaited<ReturnType<typeof readProjectBackup>>>();
  const [conflict, setConflict] = useState(false);
  const [replace, setReplace] = useState(false);
  const title = book ? 'Export project backup' : 'Import project backup';

  function changeOpen(next: boolean) {
    setOpen(next);
    setError('');
    setProject(undefined);
    setReplace(false);
  }

  async function read(file: File) {
    setProject(undefined);
    setReplace(false);
    setBusy(true);
    setError('');
    try {
      const parsed = await (await import('@/engines/backup')).readProjectBackup(file);
      setConflict(!!await getBook(parsed.book.id));
      setProject(parsed);
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not read this backup.'); }
    finally { setBusy(false); }
  }

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const engine = await import('@/engines/backup');
      if (book) downloadFile(await engine.createProjectBackup(book.id, pdfs), book.title, pdfs ? 'zip' : 'json');
      else if (project) {
        const id = await engine.restoreProject(project, conflict && !replace, conflict && replace);
        navigate(`/book/${id}`);
      }
      changeOpen(false);
    } catch (issue) { setError(issue instanceof Error && issue.name === 'Error' ? issue.message : storageError(issue, 'process this project backup')); }
    finally { setBusy(false); }
  }

  return <Modal title={title} description={book ? 'Download this book with its chapters and editorial work.' : 'Restore a Bayan Studio book from a ZIP or JSON backup.'} open={open} onOpenChange={changeOpen} busy={busy} trigger={<button className="button">{title}</button>}>
    <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {book ? <label><input type="checkbox" checked={pdfs} disabled={busy} onChange={(event) => setPdfs(event.target.checked)} /> Include source PDFs (ZIP)</label>
        : <label className="field">Backup file<input type="file" accept=".zip,.json" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void read(file); else setProject(undefined); }} /></label>}
      {project && <p role="status"><strong>{project.book.title}</strong> · {project.chapters.length} chapters · {project.assets.length} PDFs</p>}
      {project && conflict && <fieldset disabled={busy} className="dialog-form"><legend>A book with this ID already exists</legend>
        <label><input type="radio" name="restore-mode" checked={!replace} onChange={() => setReplace(false)} /> Restore as a new copy</label>
        <label><input type="radio" name="restore-mode" checked={replace} onChange={() => setReplace(true)} /> Replace the existing book and all its chapters</label>
      </fieldset>}
      {error && <p role="alert" className="notice error">{error}</p>}
      <div className="dialog-actions"><button className="button primary" disabled={busy || (!book && !project)}>{busy ? 'Working…' : book ? 'Download backup' : replace ? 'Replace book' : 'Restore book'}</button></div>
    </form>
  </Modal>;
}
