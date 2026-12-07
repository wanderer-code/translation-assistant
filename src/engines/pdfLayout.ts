import type { SourceBlockStyle, SourceMark } from '@/types/schema';

export interface PdfLine {
  text: string;
  x: number;
  right: number;
  y: number;
  size: number;
  column: number;
  marks?: SourceMark[];
}

export interface PdfPage {
  number: number;
  width: number;
  height: number;
  lines: PdfLine[];
}

export interface PdfAnalysis {
  pages: PdfPage[];
  headers: string[];
  footers: string[];
  pageNumbers: number;
}

export interface PdfCleanup {
  headers: boolean;
  footers: boolean;
  pageNumbers: boolean;
  dehyphenate: boolean;
}

export interface SourceParagraph {
  text: string;
  pageStart: number;
  pageEnd: number;
  marks?: SourceMark[];
  style?: SourceBlockStyle;
}

export type PdfRequest = { data: ArrayBuffer } | { cleanup: PdfCleanup };
export type PdfResponse = {
  analysis: Omit<PdfAnalysis, 'pages'> & { pageCount: number };
} | { paragraphs: SourceParagraph[] } | { error: string };

const pageNumber = /^(?:(?:page\s+)?\d{1,5}(?:\s+(?:of|\/)\s+\d+)?|[ivxlcdm]{1,8})$/i;
const pattern = (text: string) => text.toLowerCase().replace(/\d+/g, '\\d+').replace(/\s+/g, ' ').trim();

function band(page: PdfPage, line: PdfLine) {
  if (line.y < page.height * .10) return 'header';
  if (line.y > page.height * .90) return 'footer';
  return null;
}

export function detectArtifacts(pages: PdfPage[]): PdfAnalysis {
  const bands = { header: new Map<string, Set<number>>(), footer: new Map<string, Set<number>>() };
  let pageNumbers = 0;
  for (const page of pages) {
    for (const line of page.lines) {
      const region = band(page, line);
      if (!region) continue;
      if (pageNumber.test(line.text)) {
        pageNumbers += 1;
        continue;
      }
      const key = pattern(line.text);
      const hits = bands[region].get(key) ?? new Set<number>();
      hits.add(page.number);
      bands[region].set(key, hits);
    }
  }
  const repeated = (hits: Map<string, Set<number>>) => [...hits]
    .filter(([, seen]) => seen.size >= Math.max(2, Math.ceil(pages.length * .25)))
    .map(([text]) => text);
  return { pages, headers: repeated(bands.header), footers: repeated(bands.footer), pageNumbers };
}

function appendText(first: SourceParagraph, next: { text: string; marks?: SourceMark[] }, dehyphenate: boolean) {
  const joinWord = dehyphenate && /[a-z][-\u00ad]$/.test(first.text) && /^[a-z]/.test(next.text);
  const prefix = joinWord ? first.text.slice(0, -1) : `${first.text} `;
  const marks = [...(first.marks ?? []).flatMap((mark) => mark.from < prefix.length ? [{ ...mark, to: Math.min(mark.to, prefix.length) }] : []),
    ...(next.marks ?? []).map((mark) => ({ ...mark, from: mark.from + prefix.length, to: mark.to + prefix.length }))];
  first.text = prefix + next.text;
  first.marks = marks.length ? marks : undefined;
}

const sentenceEnd = /[.?!](?:[’”'"\])]|[⁰¹²³⁴⁵⁶⁷⁸⁹])*$/;
const listItemEnd = /(?:;\s*(?:and|or)?|=\s*[-+]?\d+(?:\.\d+)?)$/i;
const capitalizedStart = /^[A-Z“‘]/;
const listMarker = /^(?:[•●▪◦‣]|\d{1,2}[.)]|\([a-z\d]{1,3}\))\s/i;

export function reconstructPdf(analysis: PdfAnalysis, cleanup: PdfCleanup): SourceParagraph[] {
  const paragraphs: SourceParagraph[] = [];
  const headers = new Set(analysis.headers);
  const footers = new Set(analysis.footers);
  for (const page of analysis.pages) {
    const lines = page.lines.filter((line) => {
      const region = band(page, line);
      if (region && pageNumber.test(line.text)) return !cleanup.pageNumbers;
      if (region === 'header' && cleanup.headers) return !headers.has(pattern(line.text));
      if (region === 'footer' && cleanup.footers) return !footers.has(pattern(line.text));
      return true;
    });
    const gaps = lines.slice(1).flatMap((line, index) => {
      const previous = lines[index];
      const gap = line.y - previous.y;
      return line.column === previous.column && gap >= line.size * .7 && gap <= line.size * 2 ? [gap] : [];
    }).sort((a, b) => a - b);
    const bounds = new Map<number, { left: number; right: number }>();
    for (const line of lines) {
      const column = bounds.get(line.column) ?? { left: line.x, right: line.right };
      column.left = Math.min(column.left, line.x);
      column.right = Math.max(column.right, line.right);
      bounds.set(line.column, column);
    }
    const pageParagraphs: SourceParagraph[] = [];
    const sizes = lines.filter(({ text }) => text.length >= 35).map(({ size }) => size).sort((a, b) => a - b);
    const bodySize = sizes[Math.floor(sizes.length / 2)];
    let current: SourceParagraph | undefined;
    let previous: PdfLine | undefined;
    for (const line of lines) {
      const lineHeight = gaps[Math.floor((gaps.length - 1) / 2)] ?? (previous?.size ?? line.size) * 1.2;
      const column = bounds.get(line.column)!;
      const indented = previous && line.x - previous.x > line.size * .8 && capitalizedStart.test(line.text);
      // Justified body text and compact lists can start a new block without adding vertical space.
      const shortLine = previous && column.right - previous.right > previous.size * 1.6;
      const startsAfterSentence = previous && sentenceEnd.test(previous.text) && capitalizedStart.test(line.text);
      const startsAfterListItem = previous && line.x - column.left > line.size * 1.5 && listItemEnd.test(previous.text);
      const followingShortLine = shortLine && (startsAfterSentence || startsAfterListItem);
      if (!current || !previous || line.column !== previous.column || line.y - previous.y > 1.35 * lineHeight || indented || followingShortLine) {
        current = { text: line.text, pageStart: page.number, pageEnd: page.number, marks: line.marks,
          style: listMarker.test(line.text) ? 'list-item' : bodySize && line.size >= bodySize * 1.2 && line.text.length < 95 && !sentenceEnd.test(line.text) ? 'heading' : undefined };
        pageParagraphs.push(current);
      } else {
        appendText(current, line, cleanup.dehyphenate);
        if (current.style === 'heading' && line.size < bodySize * 1.2) current.style = undefined;
      }
      previous = line;
    }
    const previousPage = paragraphs.at(-1);
    const first = pageParagraphs[0];
    const firstLine = lines[0];
    if (previousPage && first && previousPage.pageEnd === page.number - 1 &&
      !sentenceEnd.test(previousPage.text) && !/[:;]$/.test(previousPage.text) &&
      (/^[a-z]/.test(first.text) || firstLine.x <= (bounds.get(firstLine.column)?.left ?? 0) + firstLine.size * .2)) {
      appendText(previousPage, first, cleanup.dehyphenate);
      if (previousPage.style === 'heading' && first.style !== 'heading') previousPage.style = undefined;
      previousPage.pageEnd = page.number;
      pageParagraphs.shift();
    }
    paragraphs.push(...pageParagraphs);
  }
  return paragraphs;
}
