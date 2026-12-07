import Dexie from 'dexie';
import { db } from './database';
import { alignSentences, segmentSentences } from '@/engines/segmentation';
import { emptyDoc } from '@/engines/richText';
import { targetCommentOffsets, targetHighlights } from '@/engines/annotationOffsets';
import type { ImportedTarget } from '@/engines/docxIngest';
import type { SourceParagraph } from '@/engines/pdfIngest';
import type { Book, ParagraphPair, UUID } from '@/types/schema';

export const listBooks = () => db.books.orderBy('updatedAt').reverse().toArray();
export const getBook = (id: UUID) => db.books.get(id);
export const getChapter = (id: UUID) => db.chapters.get(id);
export const listChapters = (bookId: UUID) => db.chapters.where('[bookId+orderIndex]')
  .between([bookId, Dexie.minKey], [bookId, Dexie.maxKey], true, true).toArray();
export const listParagraphs = (chapterId: UUID) => db.paragraphs.where('[chapterId+orderIndex]')
  .between([chapterId, Dexie.minKey], [chapterId, Dexie.maxKey], true, true).toArray();

export async function createBook(title: string, author: string) {
  if (!title.trim()) throw new Error('Enter a book title.');
  const timestamp = new Date().toISOString();
  const book: Book = {
    id: crypto.randomUUID(), title: title.trim(), author: author.trim() || undefined,
    sourceLang: 'en', targetLang: 'fa', scratchpad: '', createdAt: timestamp, updatedAt: timestamp,
  };
  await db.books.add(book);
  void navigator.storage?.persist?.().catch(() => {});
  return book.id;
}

export async function renameBook(id: UUID, title: string) {
  if (!title.trim()) throw new Error('Enter a book title.');
  await db.books.update(id, { title: title.trim(), updatedAt: new Date().toISOString() });
}

export async function renameChapter(id: UUID, title: string) {
  if (!title.trim()) throw new Error('Enter a chapter title.');
  await db.transaction('rw', db.books, db.chapters, async () => {
    const chapter = await db.chapters.get(id);
    if (!chapter) return;
    const updatedAt = new Date().toISOString();
    await db.chapters.update(id, { title: title.trim(), updatedAt });
    await db.books.update(chapter.bookId, { updatedAt });
  });
}

async function removeChapterRecords(ids: UUID[]) {
  if (!ids.length) return;
  await db.paragraphs.where('chapterId').anyOf(ids).delete();
  await db.highlights.where('chapterId').anyOf(ids).delete();
  await db.comments.where('chapterId').anyOf(ids).delete();
  await db.snapshots.where('chapterId').anyOf(ids).delete();
  await db.enrichmentPacks.bulkDelete(ids);
  await db.pdfAssets.bulkDelete(ids);
  await db.chapters.bulkDelete(ids);
}

const chapterTables = [db.books, db.chapters, db.paragraphs, db.pdfAssets, db.highlights, db.comments, db.snapshots, db.enrichmentPacks];

export async function deleteChapter(id: UUID) {
  await db.transaction('rw', chapterTables, async () => {
    const chapter = await db.chapters.get(id);
    if (!chapter) return;
    await removeChapterRecords([id]);
    await db.books.update(chapter.bookId, { updatedAt: new Date().toISOString() });
  });
}

export async function deleteBook(id: UUID) {
  await db.transaction('rw', [...chapterTables, db.glossary], async () => {
    const ids = await db.chapters.where('bookId').equals(id).primaryKeys();
    await removeChapterRecords(ids);
    await db.glossary.where('bookId').equals(id).delete();
    await db.books.delete(id);
  });
}

interface ChapterImport {
  bookId: UUID;
  title: string;
  pdf: File;
  targetFileName: string;
  totalPdfPages: number;
  source: SourceParagraph[];
  target: ImportedTarget[];
}

export async function createChapter(input: ChapterImport) {
  const { bookId, title, pdf, totalPdfPages, source, target, targetFileName } = input;
  if (!title.trim() || !source.length || !target.length) throw new Error('A title and readable text in both files are required.');
  const chapterId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const paragraphCount = Math.max(source.length, target.length);
  const paragraphs: ParagraphPair[] = Array.from({ length: paragraphCount }, (_, index) => {
    const id = crypto.randomUUID();
    const sourceBlock = source[index];
    const targetBlock = target[index];
    const sourceText = sourceBlock?.text ?? '';
    const targetPlainText = targetBlock?.targetPlainText ?? '';
    const sourceSentences = segmentSentences(sourceText, 'en', `p${index}_s`);
    const targetSentences = segmentSentences(targetPlainText, 'fa', `p${index}_t`);
    return {
      id, chapterId, orderIndex: index, sourceText, targetPlainText, sourceSentences, targetSentences,
      sourceMarks: sourceBlock?.marks, sourceBlockStyle: sourceBlock?.style,
      // An unmatched trailing target row has no source. Keep the required page fields 1-indexed.
      sourcePageStart: sourceBlock?.pageStart ?? source[source.length - 1].pageEnd,
      sourcePageEnd: sourceBlock?.pageEnd ?? source[source.length - 1].pageEnd,
      targetDoc: targetBlock?.targetDoc ?? structuredClone(emptyDoc),
      originalDraftDoc: targetBlock?.originalDraftDoc ?? structuredClone(emptyDoc),
      originalDraftPlainText: targetBlock?.originalDraftPlainText ?? '',
      sentenceLinks: alignSentences(sourceSentences, targetSentences, id),
      status: 'untouched', updatedAt: timestamp,
    };
  });
  await db.transaction('rw', db.books, db.chapters, db.paragraphs, db.pdfAssets, async () => {
    if (!await db.books.get(bookId)) throw new Error('This book was removed. Return to the library and choose another book.');
    const previous = await db.chapters.where('[bookId+orderIndex]')
      .between([bookId, Dexie.minKey], [bookId, Dexie.maxKey], true, true).last();
    await db.chapters.add({
      id: chapterId, bookId, title: title.trim(), orderIndex: (previous?.orderIndex ?? -1) + 1,
      sourceFileName: pdf.name, targetFileName, totalPdfPages, hasPdfAsset: true, scratchpad: '', paragraphCount,
      statusCounts: { untouched: paragraphCount, in_progress: 0, needs_attention: 0, approved: 0 },
      createdAt: timestamp, updatedAt: timestamp,
    });
    await db.paragraphs.bulkAdd(paragraphs);
    await db.pdfAssets.add({
      chapterId, fileName: pdf.name, mimeType: 'application/pdf', byteSize: pdf.size, data: pdf, uploadedAt: timestamp,
    });
    await db.books.update(bookId, { updatedAt: timestamp });
  });
  return chapterId;
}

export type TargetEdit = Pick<ParagraphPair, 'targetDoc' | 'targetPlainText' | 'targetSentences' | 'sentenceLinks'>;

export async function saveTarget(id: UUID, edit: TargetEdit) {
  await db.transaction('rw', [db.books, db.chapters, db.paragraphs, db.highlights, db.comments], async () => {
    const paragraph = await db.paragraphs.get(id);
    const chapter = paragraph && await db.chapters.get(paragraph.chapterId);
    if (!chapter) throw new Error('This chapter is no longer available.');
    const updatedAt = new Date().toISOString();
    await db.paragraphs.update(id, { ...edit, updatedAt });
    const previous = (await db.highlights.where('paragraphId').equals(id).toArray()).filter((item) => item.side === 'target');
    const next = targetHighlights({ ...paragraph!, ...edit }, previous);
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      await db.highlights.bulkDelete(previous.map((item) => item.id));
      await db.highlights.bulkPut(next);
    }
    const comments = (await db.comments.where('paragraphId').equals(id).toArray()).filter((item) => item.side === 'target');
    if (comments.length) {
      const anchored = targetCommentOffsets({ ...paragraph!, ...edit }, comments);
      const changed = anchored.filter((comment, index) => comment !== comments[index]);
      if (changed.length) await db.comments.bulkPut(changed);
    }
    await db.chapters.update(chapter.id, { updatedAt });
    await db.books.update(chapter.bookId, { updatedAt });
  });
}

export function storageError(error: unknown, action: string) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'QuotaExceededError') return `Could not ${action}. Browser storage is full. Free some space and try again.`;
  return `Could not ${action}. Check that this browser allows local site storage, then try again.`;
}
