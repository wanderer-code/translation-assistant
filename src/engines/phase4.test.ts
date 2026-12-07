import 'fake-indexeddb/auto';
import { EditorState } from '@tiptap/pm/state';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { db } from '@/db/database';
import type { Chapter, ParagraphPair } from '@/types/schema';
import { createProjectBackup, readProjectBackup, restoreProject } from './backup';
import { parseEnrichment } from './enrichment/schema';
import { exportChapterDocx } from './export/docxExport';
import { exportBilingualHtml } from './export/textExport';
import { persianDiff } from './persianDiff';
import { persianSchema, readRichText } from './richText';
import { alignSentences, segmentSentences } from './segmentation';
import { applyVirastarToTipTap, defaultVirastar } from './virastar';

const mark = (type: string) => ({ type });
const text = (text: string, ...names: string[]) => ({ type: 'text', text, marks: names.map(mark) });
const doc = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 2 }, content: [text('آزمون API (v2.1)', 'bold', 'italic')] },
  { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('بند سوم')] }] }] },
] };
const stamp = new Date().toISOString();
const book = { id: crypto.randomUUID(), title: 'Test book', sourceLang: 'en' as const, targetLang: 'fa' as const, scratchpad: 'Notes', createdAt: stamp, updatedAt: stamp };
const chapter: Chapter = { id: crypto.randomUUID(), bookId: book.id, title: 'Mixed script', orderIndex: 0, sourceFileName: 'source.pdf', targetFileName: 'target.docx',
  totalPdfPages: 1, hasPdfAsset: true, scratchpad: '', paragraphCount: 1, statusCounts: { untouched: 0, in_progress: 0, needs_attention: 0, approved: 1 }, createdAt: stamp, updatedAt: stamp };
const targetPlainText = readRichText(persianSchema.nodeFromJSON(doc)).text;
const row: ParagraphPair = { id: crypto.randomUUID(), chapterId: chapter.id, orderIndex: 0, sourceText: 'A < B.', sourcePageStart: 1, sourcePageEnd: 1,
  targetDoc: doc, originalDraftDoc: doc, targetPlainText, originalDraftPlainText: targetPlainText, status: 'approved', updatedAt: stamp,
  sourceSentences: segmentSentences('A < B.', 'en', 'en-'), targetSentences: segmentSentences(targetPlainText, 'fa', 'fa-'), sentenceLinks: [] };
row.sentenceLinks = alignSentences(row.sourceSentences, row.targetSentences, row.id);

describe('editorial engines', () => {
  it('preserves original UTF-16 offsets and groups surplus sentences', () => {
    const source = '  Dr. Jones cited Fig. 1.2. Then he left. Finally, she spoke.';
    const sentences = segmentSentences(source, 'en', 'en-');
    expect(sentences.map(({ text }) => text)).toEqual(['Dr. Jones cited Fig. 1.2.', 'Then he left.', 'Finally, she spoke.']);
    for (const node of sentences) expect(source.slice(node.startOffset, node.endOffset)).toBe(node.text);
    const targets = segmentSentences('او رفت. سپس برگشت.', 'fa', 'fa-');
    expect(alignSentences(sentences, targets, 'row').map((link) => [link.sourceIds.length, link.targetIds.length])).toEqual([[1, 1], [2, 1]]);
    expect(alignSentences(targets, sentences, 'row').map((link) => [link.sourceIds.length, link.targetIds.length])).toEqual([[1, 1], [1, 2]]);
    expect(alignSentences(sentences, [], 'row')).toEqual([]);
  });

  it('preserves inline marks during Virastar edits', () => {
    const state = EditorState.create({ doc: persianSchema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [text('كتاب', 'bold'), text('، خوب', 'italic')] }] }) });
    const result = applyVirastarToTipTap(state, defaultVirastar).doc.firstChild!;
    expect(result.textContent).toBe('کتاب، خوب');
    expect(result.firstChild?.marks[0].type.name).toBe('bold');
    expect(result.lastChild?.marks[0].type.name).toBe('italic');
  });

  it('keeps Persian words with a zero-width non-joiner together', () => {
    const changes = persianDiff('او می‌رود امروز.', 'او می‌آید امروز.');
    expect(changes).toContainEqual({ operation: -1, text: 'می‌رود' });
    expect(changes).toContainEqual({ operation: 1, text: 'می‌آید' });
  });

  it('accepts valid enrichment and locates invalid alternatives', () => {
    const pack = { schemaVersion: '1.0', sentences: [{ sentenceId: 'en-0', alternatives: [{ tone: 'faithful', translation: 'متن' }] }], collocations: [], words: [] };
    expect(parseEnrichment(JSON.stringify(pack), 'Fixture')).toEqual(pack);
    pack.sentences[0].alternatives[0].tone = 'unknown';
    expect(() => parseEnrichment(JSON.stringify(pack), 'Fixture')).toThrow('$.sentences[0].alternatives[0].tone');
  });

  it('accepts bundled tone labels and sentence-level translator notes', () => {
    const pack = { schemaVersion: '1.0', sentences: [{ sentenceId: 'en-0', note: 'ترجمه‌نگاری', alternatives: [
      { tone: 'precision_faithful', translation: 'متن' }, { tone: 'cultural_transcreation', translation: 'بازآفرینی' },
    ] }], collocations: [], words: [] };
    expect(parseEnrichment(JSON.stringify(pack), 'Fixture')).toEqual(pack);
  });
});

it('exports the RTL Word structure and escapes exported HTML', async () => {
  const options = { status: true, comments: false };
  const blob = await exportChapterDocx(chapter, [row], [], false, options);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const document = await zip.file('word/document.xml')!.async('string');
  expect(document).toContain('<w:bidi/>');
  expect(document).toContain('w:val="Heading2"');
  expect(document).toContain('<w:numPr>');
  expect(document).toContain('<w:bCs/>');
  expect(document).toContain('<w:iCs/>');
  expect(document).toMatch(/<w:rtl w:val="false"\/>.*?API \(v2\.1\)/);
  expect(await zip.file('word/numbering.xml')!.async('string')).toContain('<w:start w:val="3"/>');
  expect(await exportBilingualHtml(chapter, [row], [], options).text()).toContain('A &lt; B.');
});

it('restores PDF attachments and editorial records atomically and handles collisions', async () => {
  const pdf = new Blob(['%PDF-1.7\nfixture'], { type: 'application/pdf' });
  const highlight = { id: crypto.randomUUID(), chapterId: chapter.id, paragraphId: row.id, side: 'source' as const,
    color: 'yellow' as const, quotedText: 'A', startOffset: 0, endOffset: 1, createdAt: stamp };
  await db.books.add(book);
  await db.chapters.add(chapter);
  await db.paragraphs.add(row);
  await db.highlights.add(highlight);
  await db.snapshots.add({ id: crypto.randomUUID(), chapterId: chapter.id, name: 'Draft', createdAt: stamp, paragraphPlainTexts: { [row.id]: targetPlainText }, paragraphDocs: { [row.id]: doc } });
  await db.pdfAssets.add({ chapterId: chapter.id, data: pdf, fileName: 'source.pdf', byteSize: pdf.size, mimeType: 'application/pdf', uploadedAt: stamp });
  const json = await createProjectBackup(book.id, false);
  const zip = await createProjectBackup(book.id, true);
  const light = await readProjectBackup(new File([json], 'backup.json'));
  const full = await readProjectBackup(new File([zip], 'backup.zip'));
  expect(light.assets).toEqual([]);
  await expect(restoreProject(full, false)).rejects.toThrow('already exists');
  const copyId = await restoreProject(full, true);
  const copiedChapter = await db.chapters.where('bookId').equals(copyId).first();
  const copiedRow = await db.paragraphs.where('chapterId').equals(copiedChapter!.id).first();
  expect(copiedRow?.id).not.toBe(row.id);
  expect((await db.highlights.where('chapterId').equals(copiedChapter!.id).first())?.paragraphId).toBe(copiedRow?.id);
  expect((await db.snapshots.where('chapterId').equals(copiedChapter!.id).first())?.paragraphDocs?.[copiedRow!.id]).toEqual(doc);
  expect(await (await db.pdfAssets.get(copiedChapter!.id))?.data.text()).toBe(await pdf.text());
  await restoreProject(light, false, true);
  expect((await db.chapters.get(chapter.id))?.hasPdfAsset).toBe(false);
  expect(await db.pdfAssets.get(chapter.id)).toBeUndefined();
  expect(await db.paragraphs.get(row.id)).toEqual(row);
  await expect(readProjectBackup(new File([JSON.stringify({ format: 'bayan-studio', version: 4 })], 'invalid.json'))).rejects.toThrow('Invalid Bayan Studio backup');
});
