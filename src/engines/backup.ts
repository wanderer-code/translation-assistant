import JSZip from 'jszip';
import { z } from 'zod';
import { db } from '@/db/database';
import { deleteBook } from '@/db/repository';
import { persianSchema, readRichText } from './richText';
import { parseEnrichment } from './enrichment/schema';
import type { JSONContent } from '@tiptap/core';

const id = z.uuid();
const text = z.string();
const time = z.iso.datetime();
const count = z.int().nonnegative();
const page = z.int().positive();
const status = z.enum(['untouched', 'in_progress', 'needs_attention', 'approved']);
const color = z.enum(['yellow', 'green', 'blue', 'pink']);
const ranges = { startOffset: count, endOffset: count };
const stamp = { createdAt: time, updatedAt: time };
const doc = z.custom<JSONContent>((value) => {
  try {
    const node = persianSchema.nodeFromJSON(value as JSONContent);
    node.check();
    return node.type === persianSchema.topNodeType;
  } catch { return false; }
});
const sentence = z.object({ id: text, text, normalizedText: text, ...ranges });
const manifest = z.object({
  format: z.literal('bayan-studio'), version: z.literal(1),
  book: z.object({ id, title: text, author: text.optional(), sourceLang: z.literal('en'), targetLang: z.literal('fa'), scratchpad: text, ...stamp }),
  chapters: z.array(z.object({ id, bookId: id, title: text, orderIndex: count, sourceFileName: text, targetFileName: text,
    totalPdfPages: page, hasPdfAsset: z.boolean(), scratchpad: text, paragraphCount: count, statusCounts: z.record(status, count), ...stamp })),
  paragraphs: z.array(z.object({ id, chapterId: id, orderIndex: count, sourceText: text, sourceHtml: text.optional(),
    sourceBlockStyle: z.enum(['heading', 'list-item']).optional(), sourceMarks: z.array(z.object({ from: count, to: count,
      bold: z.boolean().optional(), italic: z.boolean().optional(), superscript: z.boolean().optional() })).optional(),
    sourcePageStart: page, sourcePageEnd: page, sourceSentences: z.array(sentence), targetSentences: z.array(sentence),
    targetDoc: doc, originalDraftDoc: doc, targetPlainText: text, originalDraftPlainText: text,
    sentenceLinks: z.array(z.object({ id: text, sourceIds: z.array(text), targetIds: z.array(text) })),
    manualAlignment: z.boolean().optional(), manualTargetBoundaries: z.boolean().optional(), status, updatedAt: time })),
  highlights: z.array(z.object({ id, chapterId: id, paragraphId: id, side: z.enum(['source', 'target']), color, ...ranges, quotedText: text, createdAt: time })),
  comments: z.array(z.object({ id, bookId: id, chapterId: id, paragraphId: id, side: z.enum(['source', 'target', 'paragraph']),
    anchorId: id.optional(), startOffset: count.optional(), endOffset: count.optional(), quotedText: text.optional(), body: text, resolved: z.boolean(), ...stamp })),
  glossary: z.array(z.object({ id, bookId: id, sourceTerm: text, normalizedSourceTerm: text, targetEquivalents: z.array(text), normalizedTargets: z.array(text),
    category: text.optional(), notes: text.optional(), ...stamp })),
  snapshots: z.array(z.object({ id, chapterId: id, name: text, createdAt: time, paragraphPlainTexts: z.record(id, text), paragraphDocs: z.record(id, doc).optional() })),
  enrichment: z.array(z.object({ chapterId: id, pack: z.unknown(), updatedAt: time })),
  pdfs: z.array(z.object({ chapterId: id, fileName: text, mimeType: z.literal('application/pdf'), byteSize: count, uploadedAt: time })),
});

const projectTables = [db.books, db.chapters, db.paragraphs, db.comments, db.highlights, db.glossary, db.snapshots, db.enrichmentPacks, db.pdfAssets];

async function readProject(bookId: string, includePdfs: boolean) {
  return db.transaction('r', projectTables, async () => {
    const book = await db.books.get(bookId);
    if (!book) throw new Error('This book is no longer available.');
    const chapters = await db.chapters.where('bookId').equals(bookId).toArray();
    const ids = chapters.map(({ id }) => id);
    const [paragraphs, comments, highlights, glossary, snapshots, enrichment, assets] = await Promise.all([
      db.paragraphs.where('chapterId').anyOf(ids).toArray(), db.comments.where('bookId').equals(bookId).toArray(),
      db.highlights.where('chapterId').anyOf(ids).toArray(), db.glossary.where('bookId').equals(bookId).toArray(),
      db.snapshots.where('chapterId').anyOf(ids).toArray(), db.enrichmentPacks.where('chapterId').anyOf(ids).toArray(),
      includePdfs ? db.pdfAssets.where('chapterId').anyOf(ids).toArray() : [],
    ]);
    const pdfs = assets.map(({ data, ...metadata }) => ({ ...metadata, byteSize: data.size }));
    const pdfChapters = new Set(pdfs.map(({ chapterId }) => chapterId));
    const project = { format: 'bayan-studio', version: 1, book, chapters: chapters.map((chapter) => ({ ...chapter, hasPdfAsset: pdfChapters.has(chapter.id) })),
      paragraphs, comments, highlights, glossary, snapshots, enrichment, pdfs };
    return { project, assets };
  });
}

export async function createProjectBackup(bookId: string, includePdfs: boolean) {
  const { project, assets } = await readProject(bookId, includePdfs);
  const json = JSON.stringify(project);
  if (!includePdfs) return new Blob([json], { type: 'application/json' });
  const zip = new JSZip();
  zip.file('project.json', json);
  for (const asset of assets) zip.file(`pdfs/${asset.chapterId}.pdf`, await asset.data.arrayBuffer());
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function readProjectBackup(file: File) {
  const zip = file.name.toLowerCase().endsWith('.zip') ? await JSZip.loadAsync(await file.arrayBuffer()) : undefined;
  const json = zip ? await zip.file('project.json')?.async('string') : await file.text();
  if (!json) throw new Error('The backup does not contain project.json.');
  const parsed = manifest.safeParse(JSON.parse(json));
  if (!parsed.success) throw new Error(`Invalid Bayan Studio backup at ${parsed.error.issues[0]?.path.join('.') || 'project'}.`);
  const project = parsed.data;
  const chapters = new Map(project.chapters.map((record) => [record.id, record]));
  const rows = new Map(project.paragraphs.map((record) => [record.id, record]));
  const hasDuplicates = (ids: string[]) => new Set(ids).size !== ids.length;
  if ([project.chapters, project.paragraphs, project.highlights, project.comments, project.glossary, project.snapshots].some((records) => hasDuplicates(records.map(({ id }) => id))) ||
      hasDuplicates(project.pdfs.map(({ chapterId }) => chapterId)) || hasDuplicates(project.enrichment.map(({ chapterId }) => chapterId)) ||
      [...project.chapters, ...project.comments, ...project.glossary].some(({ bookId }) => bookId !== project.book.id) ||
      [...project.paragraphs, ...project.snapshots, ...project.enrichment, ...project.pdfs].some(({ chapterId }) => !chapters.has(chapterId)) ||
      [...project.highlights, ...project.comments].some(({ paragraphId, chapterId }) => rows.get(paragraphId)?.chapterId !== chapterId)) {
    throw new Error('The backup contains duplicate or disconnected project records.');
  }
  for (const row of project.paragraphs) {
    const invalidSentences = (sentences: typeof row.sourceSentences, content: string) => hasDuplicates(sentences.map(({ id }) => id)) ||
      sentences.some(({ startOffset, endOffset, text }) => endOffset <= startOffset || content.slice(startOffset, endOffset) !== text);
    const sourceIds = new Set(row.sourceSentences.map(({ id }) => id));
    const targetIds = new Set(row.targetSentences.map(({ id }) => id));
    if (row.targetPlainText !== readRichText(persianSchema.nodeFromJSON(row.targetDoc)).text ||
        row.originalDraftPlainText !== readRichText(persianSchema.nodeFromJSON(row.originalDraftDoc)).text ||
        invalidSentences(row.sourceSentences, row.sourceText) || invalidSentences(row.targetSentences, row.targetPlainText) ||
        row.sentenceLinks.some((link) => link.sourceIds.some((id) => !sourceIds.has(id)) || link.targetIds.some((id) => !targetIds.has(id))) ||
        row.sourcePageStart > row.sourcePageEnd || row.sourcePageEnd > chapters.get(row.chapterId)!.totalPdfPages ||
        row.sourceMarks?.some(({ from, to }) => from >= to || to > row.sourceText.length)) throw new Error('The backup contains invalid paragraph text or alignment.');
  }
  const enrichment = project.enrichment.map(({ pack, ...record }) => ({ ...record, pack: parseEnrichment(JSON.stringify(pack), 'Project backup') }));
  const assets = [];
  for (const metadata of project.pdfs) {
    const content = await zip?.file(`pdfs/${metadata.chapterId}.pdf`)?.async('uint8array');
    if (!content || content.byteLength !== metadata.byteSize || !new TextDecoder().decode(content.subarray(0, 1024)).includes('%PDF-')) {
      throw new Error(`The backup contains a missing or invalid PDF for ${chapters.get(metadata.chapterId)?.title}.`);
    }
    assets.push({ ...metadata, data: new Blob([new Uint8Array(content)], { type: metadata.mimeType }) });
  }
  return { ...project, enrichment, assets };
}

export async function restoreProject(project: Awaited<ReturnType<typeof readProjectBackup>>, asCopy: boolean, replace = false) {
  const mapping = new Map<string, string>();
  const remap = (original: string) => {
    if (!asCopy) return original;
    if (!mapping.has(original)) mapping.set(original, crypto.randomUUID());
    return mapping.get(original)!;
  };
  function remapDoc(node: JSONContent): JSONContent {
    return { ...node, ...(node.content && { content: node.content.map(remapDoc) }), ...(node.marks && { marks: node.marks.map((mark) => {
      const key = mark.type === 'highlight' ? 'highlightId' : 'anchorId';
      const value: unknown = mark.attrs?.[key];
      return typeof value === 'string' ? { ...mark, attrs: { ...mark.attrs, [key]: remap(value) } } : mark;
    }) }) };
  }
  const bookId = remap(project.book.id);
  const assets = project.assets.map((asset) => ({ ...asset, chapterId: remap(asset.chapterId) }));
  const pdfChapters = new Set(assets.map(({ chapterId }) => chapterId));
  const paragraphs = project.paragraphs.map((row) => ({ ...row, id: remap(row.id), chapterId: remap(row.chapterId),
    targetDoc: remapDoc(row.targetDoc), originalDraftDoc: remapDoc(row.originalDraftDoc) }));
  const counts = new Map(project.chapters.map((chapter) => [remap(chapter.id), { untouched: 0, in_progress: 0, needs_attention: 0, approved: 0 }]));
  for (const row of paragraphs) counts.get(row.chapterId)![row.status]++;
  return db.transaction('rw', projectTables, async () => {
    if (!asCopy && await db.books.get(bookId)) {
      if (!replace) throw new Error('A book with this ID already exists. Select the backup again to choose how to restore it.');
      await deleteBook(bookId);
    }
    await db.books.add({ ...project.book, id: bookId, title: asCopy ? `${project.book.title} (copy)` : project.book.title });
    await db.chapters.bulkAdd(project.chapters.map((record) => {
      const id = remap(record.id);
      const statusCounts = counts.get(id)!;
      return { ...record, id, bookId, hasPdfAsset: pdfChapters.has(id), statusCounts, paragraphCount: Object.values(statusCounts).reduce((sum, value) => sum + value, 0) };
    }));
    await Promise.all([db.paragraphs.bulkAdd(paragraphs), db.pdfAssets.bulkAdd(assets),
      db.comments.bulkAdd(project.comments.map((record) => ({ ...record, bookId, id: remap(record.id), chapterId: remap(record.chapterId), paragraphId: remap(record.paragraphId), anchorId: record.anchorId && remap(record.anchorId) }))),
      db.highlights.bulkAdd(project.highlights.map((record) => ({ ...record, id: remap(record.id), chapterId: remap(record.chapterId), paragraphId: remap(record.paragraphId) }))),
      db.glossary.bulkAdd(project.glossary.map((record) => ({ ...record, bookId, id: remap(record.id) }))),
      db.snapshots.bulkAdd(project.snapshots.map((record) => ({ ...record, id: remap(record.id), chapterId: remap(record.chapterId),
        paragraphPlainTexts: Object.fromEntries(Object.entries(record.paragraphPlainTexts).map(([id, value]) => [remap(id), value])),
        paragraphDocs: record.paragraphDocs && Object.fromEntries(Object.entries(record.paragraphDocs).map(([id, value]) => [remap(id), remapDoc(value)])),
      }))), db.enrichmentPacks.bulkAdd(project.enrichment.map((record) => ({ ...record, chapterId: remap(record.chapterId) })))]);
    return bookId;
  });
}
