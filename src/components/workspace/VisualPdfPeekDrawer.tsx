import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { db } from '@/db/database';
import { storageError } from '@/db/repository';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function VisualPdfPeekDrawer({ chapterId, page, close }: { chapterId: string; page: number; close: () => void }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  const [renderError, setRenderError] = useState('');
  const [rendered, setRendered] = useState('');
  const [zoom, setZoom] = useState('fit');
  const [width, setWidth] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => { closeButton.current?.focus(); }, []);

  useEffect(() => {
    let disposed = false;
    let task: ReturnType<typeof getDocument> | undefined;
    async function load() {
      let data: ArrayBuffer;
      try {
        const asset = await db.pdfAssets.get(chapterId);
        if (!asset) { if (!disposed) setError('This chapter has no stored source PDF.'); return; }
        data = await asset.data.arrayBuffer();
      } catch (error) { if (!disposed) setError(storageError(error, 'read the source PDF')); return; }
      if (disposed) return;
      try {
        task = getDocument({ data, isEvalSupported: false, useSystemFonts: true });
        const document = await task.promise;
        if (!disposed) setPdf(document);
      } catch { if (!disposed) setError('Could not open the stored source PDF.'); }
    }
    void load();
    return () => { disposed = true; void task?.destroy().catch(() => undefined); };
  }, [chapterId]);

  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, Math.floor(entry.contentRect.width - 16))));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  const renderWidth = zoom === 'fit' ? width : 1;
  const renderKey = `${page}:${zoom}:${renderWidth}`;
  useEffect(() => {
    if (!pdf || !renderWidth) return;
    let disposed = false;
    let task: RenderTask | undefined;
    async function render(document: PDFDocumentProxy) {
      try {
        const source = await document.getPage(page);
        if (disposed) return;
        const base = source.getViewport({ scale: 1 });
        const view = source.getViewport({ scale: zoom === 'fit' ? renderWidth / base.width : Number(zoom) });
        const canvas = window.document.createElement('canvas');
        const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(12_000_000 / (view.width * view.height)));
        canvas.width = Math.max(1, Math.floor(view.width * ratio)); canvas.height = Math.max(1, Math.floor(view.height * ratio));
        canvas.style.width = `${view.width}px`; canvas.style.height = `${view.height}px`;
        canvas.setAttribute('aria-label', `Source PDF page ${page}`);
        task = source.render({ canvas, viewport: view, transform: [ratio, 0, 0, ratio, 0, 0] });
        await task.promise;
        if (!disposed) { preview.current?.replaceChildren(canvas); setRendered(renderKey); setRenderError(''); }
      } catch {
        if (!disposed) { setRenderError(`Could not render PDF page ${page}.`); setRendered(renderKey); }
      }
    }
    void render(pdf);
    return () => { disposed = true; task?.cancel(); };
  }, [pdf, page, renderWidth, zoom, renderKey]);

  const loading = rendered !== renderKey;
  return <aside className="pdf-peek comments-panel phase3-panel" aria-label="Visual PDF peek">
    <div className="comments-heading"><h2>Source PDF</h2><button ref={closeButton} className="button" onClick={close}>Close</button></div>
    <p className="muted">Follows the workspace’s source page.</p>
    <div className="editorial-bar pdf-controls">
      <label>Zoom <select className="editorial-input" value={zoom} onChange={(event) => setZoom(event.target.value)}>
        <option value="fit">Fit Width</option><option value="1">100%</option><option value="1.25">125%</option><option value="1.5">150%</option>
      </select></label></div>
    {error ? <p className="notice error" role="alert">{error}</p> : loading ? <p role="status">Rendering page {page}…</p> :
      renderError && <p className="notice error" role="alert">{renderError}</p>}
    <div className="pdf-viewport" ref={viewport}><div ref={preview} hidden={loading || !!renderError} /></div>
  </aside>;
}
