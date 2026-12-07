import { useState } from 'react';
import { Modal } from './ui/dialog';
import { db } from '@/db/database';
import { listParagraphs, storageError } from '@/db/repository';
import { downloadFile } from '@/engines/download';
import type { Chapter } from '@/types/schema';

export function ExportModal({ chapter, settle }: { chapter: Chapter; settle?: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState('fa-docx');
  const [status, setStatus] = useState(false);
  const [comments, setComments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const review = format === 'bi-docx' || format === 'html';

  async function run() {
    setBusy(true);
    setError('');
    try {
      await settle?.();
      const [rows, notes] = await db.transaction('r', [db.paragraphs, db.comments], () => Promise.all([
        listParagraphs(chapter.id), review && comments ? db.comments.where('chapterId').equals(chapter.id).toArray() : [],
      ]));
      const extension = format.split('-').at(-1)!;
      const options = { status: review && status, comments: review && comments };
      const file = extension === 'docx'
        ? await (await import('@/engines/export/docxExport')).exportChapterDocx(chapter, rows, notes, review, options)
        : extension === 'html'
          ? (await import('@/engines/export/textExport')).exportBilingualHtml(chapter, rows, notes, options)
          : (await import('@/engines/export/textExport')).exportChapterMarkdown(chapter, rows, format === 'bi-md');
      downloadFile(file, chapter.title, extension);
      setOpen(false);
    } catch (issue) { setError(storageError(issue, 'export this chapter')); }
    finally { setBusy(false); }
  }

  return <Modal title="Export chapter" description={chapter.title} open={open} busy={busy} onOpenChange={(next) => { setOpen(next); setError(''); }} trigger={<button className="button">Export chapter</button>}>
    <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); void run(); }}>
      <label className="field">Format<select value={format} disabled={busy} onChange={(event) => setFormat(event.target.value)}>
        <option value="fa-docx">Persian Word (.docx)</option><option value="bi-docx">Bilingual Word (.docx)</option><option value="html">Bilingual HTML (.html)</option>
        <option value="fa-md">Persian Markdown (.md)</option><option value="bi-md">Bilingual Markdown (.md)</option>
      </select></label>
      {review && <><label><input type="checkbox" checked={status} disabled={busy} onChange={(event) => setStatus(event.target.checked)} /> Include paragraph statuses</label>
        <label><input type="checkbox" checked={comments} disabled={busy} onChange={(event) => setComments(event.target.checked)} /> Include editorial comments</label></>}
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="button primary" disabled={busy}>{busy ? 'Preparing…' : 'Download'}</button></div>
    </form>
  </Modal>;
}
