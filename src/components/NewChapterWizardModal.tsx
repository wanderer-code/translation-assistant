import { ArrowLeft, ArrowRight, FileText, Link2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { createChapter, storageError } from '@/db/repository';
import type { ImportedTarget } from '@/engines/docxIngest';
import { createPdfReader, type PdfCleanup, type SourceParagraph } from '@/engines/pdfIngest';
import { Modal } from './ui/dialog';

const defaultCleanup: PdfCleanup = { headers: true, footers: true, pageNumbers: true, dehyphenate: true };
type Reader = ReturnType<typeof createPdfReader>;

interface Preview {
  pdf: File;
  docx: File;
  analysis: Awaited<ReturnType<Reader['analyze']>>;
  target: ImportedTarget[];
  source: SourceParagraph[];
}

export function NewChapterWizardModal({ bookId }: { bookId: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [pdf, setPdf] = useState<File>();
  const [docx, setDocx] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [cleanup, setCleanup] = useState(defaultCleanup);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const reviewHeading = useRef<HTMLParagraphElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const session = useRef<{ controller: AbortController; reader: Reader } | null>(null);

  useEffect(() => () => session.current?.controller.abort(), []);

  function close(next: boolean) {
    setOpen(next);
    if (next) return;
    session.current?.controller.abort();
    session.current = null;
    setTitle('');
    setPdf(undefined);
    setDocx(undefined);
    setPreview(undefined);
    setCleanup(defaultCleanup);
    setError('');
  }

  async function analyze(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!title.trim() || !pdf || !docx) {
      setError('Enter a chapter title and choose both files.');
      return;
    }
    session.current?.controller.abort();
    const controller = new AbortController();
    setBusy('Reading files…');
    try {
      const reader = createPdfReader(controller.signal);
      session.current = { controller, reader };
      const [analysis, target] = await Promise.all([
        reader.analyze(pdf),
        import('@/engines/docxIngest').then(({ ingestDocx }) => ingestDocx(docx)),
      ]);
      const source = await reader.preview(cleanup);
      setPreview({ pdf, docx, analysis, target, source });
      window.requestAnimationFrame(() => reviewHeading.current?.focus());
    } catch (issue) {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'These files could not be read.');
      controller.abort();
    } finally {
      setBusy('');
    }
  }

  async function updateCleanup(key: keyof PdfCleanup) {
    if (!preview || !session.current) return;
    const next = { ...cleanup, [key]: !cleanup[key] };
    setCleanup(next);
    setBusy('Updating preview…');
    setError('');
    try {
      const source = await session.current.reader.preview(next);
      setPreview({ ...preview, source });
    } catch (issue) {
      setCleanup(cleanup);
      setError(issue instanceof Error ? issue.message : 'The preview could not be updated.');
    } finally {
      setBusy('');
    }
  }

  async function commit(event: FormEvent) {
    event.preventDefault();
    if (!preview?.source.length) return;
    setError('');
    setBusy('Saving chapter…');
    try {
      const chapterId = await createChapter({
        bookId, title, pdf: preview.pdf, targetFileName: preview.docx.name,
        totalPdfPages: preview.analysis.pageCount, target: preview.target, source: preview.source,
      });
      close(false);
      navigate(`/book/${bookId}/chapter/${chapterId}`);
    } catch (issue) {
      setError(storageError(issue, 'save this chapter'));
    } finally {
      setBusy('');
    }
  }

  const firstUnmatched = preview && preview.source.length !== preview.target.length
    ? Math.min(preview.source.length, preview.target.length) : undefined;
  const unmatchedSource = firstUnmatched === undefined ? undefined : preview?.source[firstUnmatched];
  const unmatchedText = unmatchedSource?.text ?? (firstUnmatched === undefined ? undefined : preview?.target[firstUnmatched]?.targetPlainText);

  return (
    <Modal title={preview ? 'Review extraction' : 'Import chapter'}
      description={preview ? 'Check the English text before pairing it with your Persian draft.' : 'Add the English source and its Persian translation.'}
      open={open} onOpenChange={close} busy={Boolean(busy)}
      trigger={<button className="button primary" type="button"><Upload size={16} /> Import chapter</button>}>
      <form className="dialog-form" onSubmit={preview ? commit : analyze}>
        <ol className="flow-steps" aria-label="Import steps">
          {['Choose files', 'Review', 'Import'].map((step, index) => <li key={step} aria-current={index === (busy === 'Saving chapter…' ? 2 : preview ? 1 : 0) ? 'step' : undefined}>
            {index > 0 && <ArrowRight size={12} aria-hidden="true" />}{step}
          </li>)}
        </ol>
        {preview ? <>
          <p ref={reviewHeading} tabIndex={-1} className="preview-count">{preview.analysis.pageCount} PDF pages · Review the sample below.</p>
          <fieldset className="cleanup" disabled={Boolean(busy)}>
            <legend>PDF cleanup</legend>
            <label><input type="checkbox" checked={cleanup.headers} onChange={() => void updateCleanup('headers')} /> Strip headers <small>{preview.analysis.headers.length} patterns</small></label>
            <label><input type="checkbox" checked={cleanup.footers} onChange={() => void updateCleanup('footers')} /> Strip footers <small>{preview.analysis.footers.length} patterns</small></label>
            <label><input type="checkbox" checked={cleanup.pageNumbers} onChange={() => void updateCleanup('pageNumbers')} /> Strip page numbers <small>{preview.analysis.pageNumbers} found</small></label>
            <label><input type="checkbox" checked={cleanup.dehyphenate} onChange={() => void updateCleanup('dehyphenate')} /> Rejoin wrapped words</label>
          </fieldset>
          {Boolean(preview.analysis.headers.length + preview.analysis.footers.length) && <details className="patterns">
            <summary>Detected header and footer patterns</summary>
            {preview.analysis.headers.length > 0 && <p>Headers: {preview.analysis.headers.join(' · ')}</p>}
            {preview.analysis.footers.length > 0 && <p>Footers: {preview.analysis.footers.join(' · ')}</p>}
          </details>}
          <div className="extraction" dir="ltr" lang="en" aria-label="English extraction sample">
             {preview.source.slice(0, 3).map(({ text, pageStart, pageEnd, style, marks }, index) => {
               const sample = text.slice(0, 320);
               const visibleMarks = marks?.filter(({ from }) => from < sample.length) ?? [];
               return <div key={index}><small>Page {pageStart}{pageEnd > pageStart ? `–${pageEnd}` : ''}</small>
                 <SourceBlock style={style}>{visibleMarks.map((mark, index) => <span key={mark.from}>
                   {sample.slice(visibleMarks[index - 1]?.to ?? 0, mark.from)}<SourceEmphasis mark={mark}>{sample.slice(mark.from, mark.to)}</SourceEmphasis>
                 </span>)}{sample.slice(visibleMarks.at(-1)?.to ?? 0)}{sample.length < text.length && '…'}</SourceBlock>
               </div>;
             })}
            {!preview.source.length && <p>No source text remains. Turn off a cleanup option to recover it.</p>}
          </div>
          <div className={preview.source.length === preview.target.length ? 'preview-count' : 'notice'} role="status">
            <div className="pairing-preview"><span>{preview.source.length} English blocks</span><Link2 size={15} aria-hidden="true" /><span>{preview.target.length} Persian blocks</span></div>
             {firstUnmatched !== undefined && <>
               <p>{Math.abs(preview.source.length - preview.target.length)} unmatched blocks will keep an empty counterpart. Check pair {firstUnmatched + 1} first.</p>
               {unmatchedText && <blockquote className="unmatched-preview" lang={unmatchedSource ? 'en' : 'fa'} dir={unmatchedSource ? 'ltr' : 'rtl'}>
                 {unmatchedText.slice(0, 180)}{unmatchedText.length > 180 && '…'}
               </blockquote>}
             </>}
          </div>
        </> : <>
          <label className="field">Chapter title<input ref={titleInput} required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Chapter 1" /></label>
          <label className="file-field"><span><FileText size={17} /> English source <small>PDF with selectable text</small></span>
            <input required={!pdf} aria-label="English source PDF" type="file" accept=".pdf,application/pdf"
              onChange={(event) => setPdf(event.target.files?.[0])} />{pdf && <small className="filename">Selected: {pdf.name}</small>}</label>
          <label className="file-field"><span><FileText size={17} /> Persian draft <small>Word document</small></span>
            <input required={!docx} aria-label="Persian draft DOCX" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(event) => setDocx(event.target.files?.[0])} />{docx && <small className="filename">Selected: {docx.name}</small>}</label>
        </>}
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="dialog-actions">
          {preview && <button className="button" type="button" disabled={Boolean(busy)} onClick={() => { setPreview(undefined); setError(''); window.requestAnimationFrame(() => titleInput.current?.focus()); }}><ArrowLeft size={15} /> Back</button>}
          <button className="button primary" disabled={Boolean(busy) || Boolean(preview && !preview.source.length)}>
            {busy || (preview ? 'Create chapter' : 'Preview extraction')} {!busy && <ArrowRight size={15} />}
          </button>
        </div>
      </form>
    </Modal>
  );
}
import { SourceBlock, SourceEmphasis } from './SourceFormatting';
