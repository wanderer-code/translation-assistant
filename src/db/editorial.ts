import type { Table } from 'dexie';
import { Transform } from '@tiptap/pm/transform';
import { repairAlignment, type Repair, type Side } from '@/engines/alignmentRepair';
import { formatRichText, persianSchema, richRanges, type InlineFormat } from '@/engines/richText';
import { updateTarget } from '@/engines/segmentation';
import { targetHighlights } from '@/engines/annotationOffsets';
import type { EditorialComment, HighlightColor, ParagraphPair, ParagraphStatus, VersionSnapshot } from '@/types/schema';
import { db } from './database';
import { listParagraphs } from './repository';

export const statusLabels: Record<ParagraphStatus, string> = {
  untouched: 'Untouched', in_progress: 'In Progress', needs_attention: 'Needs Attention', approved: 'Approved',
};

export async function updateProgress(chapterId: string, rows?: ParagraphPair[]) {
  const chapter = await db.chapters.get(chapterId);
  if (!chapter) throw new Error('This chapter is no longer available.');
  const paragraphs = rows ?? await listParagraphs(chapterId);
  const statusCounts = { untouched: 0, in_progress: 0, needs_attention: 0, approved: 0 };
  for (const { status } of paragraphs) statusCounts[status]++;
  const updatedAt = new Date().toISOString();
  await db.chapters.update(chapterId, { statusCounts, paragraphCount: paragraphs.length, updatedAt });
  await db.books.update(chapter.bookId, { updatedAt });
}

export async function setParagraphStatus(rowId: string, status: ParagraphStatus) {
  await db.transaction('rw', [db.paragraphs, db.chapters, db.books], async () => {
    const row = await db.paragraphs.get(rowId);
    if (!row) throw new Error('This paragraph is no longer available.');
    await db.paragraphs.update(row.id, { status, updatedAt: new Date().toISOString() });
    await updateProgress(row.chapterId);
  });
}

type Records = ReturnType<typeof repairAlignment>;
type Delta<T> = { before: T[]; after: T[] };
export type ChapterChange = { [K in keyof Records]: Delta<Records[K][number]> };
const chapterTables = [db.paragraphs, db.highlights, db.comments, db.snapshots, db.chapters, db.books];
const serialize = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
  const record = item as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
});
const same = (a: unknown, b: unknown) => serialize(a) === serialize(b);

function changes<T extends { id: string }>(before: T[], after: T[]): Delta<T> {
  const oldById = new Map(before.map((record) => [record.id, record]));
  const newById = new Map(after.map((record) => [record.id, record]));
  return { before: before.filter((record) => !same(record, newById.get(record.id))),
    after: after.filter((record) => !same(record, oldById.get(record.id))) };
}

async function write<T extends { id: string }>(table: Table<T, string>, delta: Delta<T>, reverse: boolean) {
  const expected = reverse ? delta.after : delta.before;
  const replacement = reverse ? delta.before : delta.after;
  const ids = [...new Set([...expected, ...replacement].map(({ id }) => id))];
  if (!ids.length) return;
  const expectedById = new Map(expected.map((record) => [record.id, record]));
  const actual = await Promise.all(ids.map((id) => table.get(id)));
  const conflict = ids.findIndex((id, index) => !same(actual[index], expectedById.get(id)));
  if (conflict >= 0) {
    throw new Error('These records have changed since this operation. Your newer changes were kept.');
  }
  const replacing = new Set(replacement.map(({ id }) => id));
  await table.bulkDelete(ids.filter((id) => !replacing.has(id)));
  await table.bulkPut(replacement);
}

async function readRecords(chapterId: string): Promise<Records> {
  const [rows, highlights, comments, snapshots] = await Promise.all([listParagraphs(chapterId),
    db.highlights.where('chapterId').equals(chapterId).toArray(), db.comments.where('chapterId').equals(chapterId).toArray(),
    db.snapshots.where('chapterId').equals(chapterId).toArray()]);
  return { rows, highlights, comments, snapshots };
}

async function writeChange(chapterId: string, change: ChapterChange, reverse: boolean) {
  await write(db.paragraphs, change.rows, reverse);
  await write(db.highlights, change.highlights, reverse);
  await write(db.comments, change.comments, reverse);
  await write(db.snapshots, change.snapshots, reverse);
  await updateProgress(chapterId);
}

export function changeChapter(chapterId: string, transform: (records: Records) => Records) {
  return db.transaction('rw', chapterTables, async () => {
    const before = await readRecords(chapterId);
    const after = transform(before);
    const change = { rows: changes(before.rows, after.rows), highlights: changes(before.highlights, after.highlights),
      comments: changes(before.comments, after.comments), snapshots: changes(before.snapshots, after.snapshots) };
    const updatedAt = new Date().toISOString();
    change.rows.after = change.rows.after.map((row) => ({ ...row, updatedAt }));
    await writeChange(chapterId, change, false);
    return change;
  });
}

export const repairChapter = (chapterId: string, repair: Repair) => changeChapter(chapterId, (records) => repairAlignment(records, repair));
export const restoreChapterChange = (chapterId: string, change: ChapterChange, reverse: boolean) =>
  db.transaction('rw', chapterTables, async () => { await writeChange(chapterId, change, reverse); });

export interface TextAnchor { rowId: string; side: Side; from: number; to: number; text: string }

function editMark(row: ParagraphPair, name: 'highlight' | 'commentAnchor', id: string, anchor?: TextAnchor, color?: HighlightColor, recolor = false) {
  const doc = persianSchema.nodeFromJSON(row.targetDoc);
  const transform = new Transform(doc);
  const type = persianSchema.marks[name];
  const attribute = name === 'highlight' ? 'highlightId' : 'anchorId';
  doc.descendants((node, position) => {
    const mark = node.marks.find((mark) => mark.type === type && mark.attrs[attribute] === id);
    if (!mark) return;
    transform.removeMark(position, position + node.nodeSize, mark);
    if (recolor) transform.addMark(position, position + node.nodeSize, type.create({ highlightId: id, color }));
  });
  if (anchor) for (const { from, to } of richRanges(doc, anchor.from, anchor.to)) {
    transform.addMark(from, to, type.create({ [attribute]: id, color }));
  }
  return { ...row, ...updateTarget(row, transform.doc.toJSON()) };
}

function validateAnchor(row: ParagraphPair, anchor: TextAnchor) {
  const text = anchor.side === 'source' ? row.sourceText : row.targetPlainText;
  if (anchor.from < 0 || anchor.to > text.length || anchor.from >= anchor.to || text.slice(anchor.from, anchor.to) !== anchor.text) {
    throw new Error('The selected text changed. Select the text again.');
  }
}

export function formatDraftSelection(chapterId: string, anchor: TextAnchor, format: InlineFormat) {
  return changeChapter(chapterId, (records) => ({ ...records, rows: records.rows.map((row) => {
    if (row.id !== anchor.rowId) return row;
    validateAnchor(row, anchor);
    const transform = new Transform(persianSchema.nodeFromJSON(row.targetDoc));
    formatRichText(transform, anchor.from, anchor.to, format);
    return { ...row, ...updateTarget(row, transform.doc.toJSON()) };
  }) }));
}

export function changeHighlight(chapterId: string, anchor: TextAnchor, color: HighlightColor | null, existingId?: string) {
  return changeChapter(chapterId, (records) => {
    const row = records.rows.find(({ id }) => id === anchor.rowId);
    if (!row) throw new Error('This paragraph is no longer available.');
    if (!existingId) validateAnchor(row, anchor);
    const id = existingId ?? crypto.randomUUID();
    const existing = records.highlights.find((item) => item.id === id && item.paragraphId === row.id && item.side === anchor.side);
    if (existingId && !existing) throw new Error('This highlight is no longer available.');
    if (anchor.side === 'target') {
      const next = editMark(row, 'highlight', id, color && !existing ? anchor : undefined, color ?? undefined, !!(existing && color));
      return { ...records, rows: records.rows.map((item) => item === row ? next : item),
        highlights: [...records.highlights.filter((item) => item.paragraphId !== row.id || item.side !== 'target'), ...targetHighlights(next, records.highlights)] };
    }
    const highlights = records.highlights.filter((item) => item.id !== id);
    if (color) highlights.push(existing ? { ...existing, color } : { id, chapterId, paragraphId: row.id, side: 'source', color,
      startOffset: anchor.from, endOffset: anchor.to, quotedText: anchor.text, createdAt: new Date().toISOString() });
    return { ...records, highlights };
  });
}

export function addComment(bookId: string, chapterId: string, rowId: string, body: string, anchor?: TextAnchor) {
  return changeChapter(chapterId, (records) => {
    const row = records.rows.find(({ id }) => id === rowId);
    if (!row) throw new Error('This paragraph is no longer available.');
    if (anchor) validateAnchor(row, anchor);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const comment: EditorialComment = { id, bookId, chapterId, paragraphId: rowId, body: body.trim(), resolved: false,
      side: anchor?.side ?? 'paragraph', anchorId: anchor ? id : undefined, quotedText: anchor?.text,
      startOffset: anchor?.from, endOffset: anchor?.to, createdAt: now, updatedAt: now };
    const rows = anchor?.side === 'target' ? records.rows.map((item) => item === row ? editMark(row, 'commentAnchor', id, anchor) : item) : records.rows;
    return { ...records, rows, comments: [...records.comments, comment] };
  });
}

export function editComment(chapterId: string, id: string, edit: { body?: string; resolved?: boolean } | null) {
  return changeChapter(chapterId, (records) => {
    const comment = records.comments.find((item) => item.id === id);
    if (!comment) throw new Error('This comment is no longer available.');
    const rows = !edit && comment.side === 'target' && comment.anchorId
      ? records.rows.map((row) => row.id === comment.paragraphId ? editMark(row, 'commentAnchor', comment.anchorId!) : row) : records.rows;
    const comments = edit ? records.comments.map((item) => item === comment ? { ...item, ...edit, updatedAt: new Date().toISOString() } : item)
      : records.comments.filter((item) => item !== comment);
    return { ...records, rows, comments };
  });
}

export async function saveSnapshot(chapterId: string, name: string, id?: string) {
  await db.transaction('rw', [db.chapters, db.paragraphs, db.snapshots], async () => {
    if (!await db.chapters.get(chapterId)) throw new Error('This chapter is no longer available.');
    if (id) { await db.snapshots.update(id, { name }); return; }
    const rows = await listParagraphs(chapterId);
    const snapshot: VersionSnapshot = { id: crypto.randomUUID(), chapterId, name, createdAt: new Date().toISOString(),
      paragraphPlainTexts: Object.fromEntries(rows.map((row) => [row.id, row.targetPlainText])),
      paragraphDocs: Object.fromEntries(rows.map((row) => [row.id, row.targetDoc])) };
    await db.snapshots.add(snapshot);
  });
}
