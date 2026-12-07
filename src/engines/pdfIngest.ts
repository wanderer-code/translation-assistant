import type { PdfCleanup, PdfRequest, PdfResponse } from './pdfLayout';

export type { PdfCleanup, SourceParagraph } from './pdfLayout';

export function createPdfReader(signal: AbortSignal) {
  const worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
  signal.addEventListener('abort', () => worker.terminate(), { once: true });

  function request(message: PdfRequest, transfer: Transferable[] = []) {
    signal.throwIfAborted();
    return new Promise<Exclude<PdfResponse, { error: string }>>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }: MessageEvent<PdfResponse>) => {
        signal.removeEventListener('abort', abort);
        if ('error' in data) reject(new Error(data.error));
        else resolve(data);
      };
      worker.onerror = () => {
        signal.removeEventListener('abort', abort);
        reject(new Error('The PDF reader stopped. Close the import window and try again.'));
      };
      worker.postMessage(message, transfer);
    });
  }

  return {
    async analyze(file: File) {
      if (!/\.pdf$/i.test(file.name) || !file.size) throw new Error('Choose a non-empty English PDF.');
      const data = await file.arrayBuffer();
      const response = await request({ data }, [data]);
      if (!('analysis' in response)) throw new Error('The PDF could not be analyzed.');
      return response.analysis;
    },
    async preview(cleanup: PdfCleanup) {
      const response = await request({ cleanup });
      if (!('paragraphs' in response)) throw new Error('The PDF preview could not be prepared.');
      return response.paragraphs;
    },
  };
}
