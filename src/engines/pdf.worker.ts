import { getDocument, PDFWorker, Util } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { detectArtifacts, reconstructPdf, type PdfAnalysis, type PdfLine, type PdfPage, type PdfRequest, type PdfResponse } from './pdfLayout';
import type { SourceMark } from '@/types/schema';

type Fragment = { text: string; x: number; y: number; width: number; size: number; bold?: boolean; italic?: boolean };

function orderLines(items: Fragment[], pageWidth: number): PdfLine[] {
  // A raised footnote marker can arrive before the body line it belongs to.
  const superscriptDigits = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const body = items.filter(({ text }) => /\p{L}/u.test(text));
  const attached = new Set<Fragment>();
  for (const item of items) {
    if (!/^\d{1,3}$/.test(item.text.trim())) continue;
    const anchor = body.find((candidate) => {
      const rise = candidate.y - item.y;
      const gap = item.x - candidate.x - candidate.width;
      return item.size < candidate.size * .85 && rise > candidate.size * .2 && rise < candidate.size * .65 &&
        gap >= -1 && gap < candidate.size * .16;
    });
    if (!anchor) continue;
    item.y = anchor.y;
    item.text = item.text.trim().replace(/\d/g, (digit) => superscriptDigits[Number(digit)]);
    attached.add(item);
  }
  const baselines: { y: number; size: number; items: Fragment[] }[] = [];
  for (const item of items.sort((a, b) => a.y - b.y || a.x - b.x)) {
    const baseline = baselines.at(-1);
    if (baseline && item.y - baseline.y < Math.max(2, Math.min(item.size, baseline.size) * .3)) {
      baseline.items.push(item);
    } else {
      baselines.push({ y: item.y, size: item.size, items: [item] });
    }
  }
  const midpoint = pageWidth / 2;
  const rows = baselines.map(({ items, y }) => {
    items.sort((a, b) => a.x - b.x);
    const split = items.findIndex((item, index) => index > 0 && item.x >= midpoint - pageWidth * .05 &&
      items[index - 1].x + items[index - 1].width <= midpoint + pageWidth * .05 &&
      item.x - items[index - 1].x - items[index - 1].width > Math.max(pageWidth * .03, item.size * 1.5));
    return { items, y, split };
  });
  const splitRows = rows.filter(({ split }) => split > 0);
  const twoColumns = splitRows.length >= 3 && splitRows.length >= rows.length * .2;
  const rightStarts = splitRows.map(({ items, split }) => items[split].x).sort((a, b) => a - b);
  const rightEdge = rightStarts[Math.floor(rightStarts.length / 2)] ?? midpoint;
  const lines: PdfLine[] = [];
  let columns: PdfLine[][] = [[], []];

  function line(fragments: Fragment[], y: number, column: number): PdfLine {
    let raw = '';
    const marked: SourceMark[] = [];
    fragments.forEach((fragment, index) => {
      const previous = fragments[index - 1];
      const gap = previous ? fragment.x - previous.x - previous.width : 0;
      const content = attached.has(fragment) ? fragment.text : fragment.text.normalize('NFKC');
      if (gap > fragment.size * .12) raw += ' ';
      const from = raw.length;
      raw += content;
      const superscript = attached.has(fragment);
      if (fragment.bold || fragment.italic || superscript) marked.push({ from, to: raw.length, bold: fragment.bold, italic: fragment.italic, superscript });
    });
    const text = raw.trim();
    const leading = raw.length - raw.trimStart().length;
    const marks = marked.flatMap((mark) => {
      const from = Math.max(0, mark.from - leading);
      const to = Math.min(text.length, mark.to - leading);
      return from < to ? [{ ...mark, from, to }] : [];
    });
    const last = fragments.at(-1)!;
    return { text, x: fragments[0].x, right: last.x + last.width, y, size: fragments[0].size, column, marks: marks.length ? marks : undefined };
  }

  for (const { items, y, split } of rows) {
    if (!twoColumns) {
      lines.push(line(items, y, 0));
    } else if (split > 0) {
      columns[0].push(line(items.slice(0, split), y, 0));
      columns[1].push(line(items.slice(split), y, 1));
    } else if (items[0].x < rightEdge - pageWidth * .06 && items.at(-1)!.x + items.at(-1)!.width > rightEdge + pageWidth * .025) {
      lines.push(...columns[0], ...columns[1], line(items, y, -1));
      columns = [[], []];
    } else {
      const column = Number(items[0].x >= rightEdge - pageWidth * .06);
      columns[column].push(line(items, y, column));
    }
  }
  return [...lines, ...columns[0], ...columns[1]].filter(({ text }) => text);
}

let analysis: PdfAnalysis | undefined;
const send = (message: PdfResponse) => self.postMessage(message);

self.onmessage = async ({ data: request }: MessageEvent<PdfRequest>) => {
  if ('cleanup' in request) {
    if (analysis) send({ paragraphs: reconstructPdf(analysis, request.cleanup) });
    else send({ error: 'Analyze a PDF before previewing its text.' });
    return;
  }
  // An explicit port avoids PDF.js's default startup path, which assumes a Window.
  const port = new Worker(new URL(pdfWorkerUrl, self.location.href), { type: 'module' });
  const worker = PDFWorker.create({ port });
  const task = getDocument({ data: request.data, worker, disableFontFace: true, fontExtraProperties: true, isEvalSupported: false, useWasm: false });
  task.onPassword = () => send({ error: 'This PDF is password-protected. Choose an unlocked copy.' });
  port.addEventListener('error', () => send({ error: 'The PDF worker failed to load. Reload the studio and try again.' }), { once: true });
  try {
    const pdf = await task.promise;
    const pages: PdfPage[] = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const { width, height, transform } = viewport;
      const { items } = await page.getTextContent();
      // PDF.js publishes font names and emphasis flags alongside its drawing operators.
      try { await page.getOperatorList(); } catch { /* Plain text remains available. */ }
      const fragments = items.filter((item): item is TextItem => 'str' in item && item.str.length > 0)
        .map((item) => {
          const [, , , , x, y] = Util.transform(transform, item.transform);
          const font = page.commonObjs.has(item.fontName) ? page.commonObjs.get(item.fontName) as { name?: string; bold?: boolean; italic?: boolean } | null : null;
          return { text: item.str, x, y, width: item.width, size: Math.max(1, item.height || Math.abs(item.transform[3])),
            bold: !!font && (font.bold || /bold|demi|semibold|black/i.test(font.name ?? '')),
            italic: !!font && (font.italic || /italic|oblique|slanted/i.test(font.name ?? '')) };
        });
      pages.push({ number, width, height, lines: orderLines(fragments, width) });
      page.cleanup();
    }
    if (!pages.some(({ lines }) => lines.length)) {
      send({ error: 'This PDF contains no selectable text. Choose a text-based PDF or run OCR before importing.' });
    } else {
      analysis = detectArtifacts(pages);
      const { headers, footers, pageNumbers } = analysis;
      send({ analysis: { headers, footers, pageNumbers, pageCount: pages.length } });
    }
  } catch {
    send({ error: 'This PDF could not be read. Choose a valid, unlocked PDF with selectable text.' });
  } finally {
    await task.destroy();
    worker.destroy();
    port.terminate();
  }
};
