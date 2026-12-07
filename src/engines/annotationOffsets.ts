import type { AnnotationHighlight, EditorialComment, ParagraphPair } from '@/types/schema';
import { persianSchema, readRichText } from './richText';

export function targetHighlights(row: ParagraphPair, prior: AnnotationHighlight[]) {
  const existing = new Map(prior.map((item) => [item.id, item]));
  const found = new Map<string, AnnotationHighlight>();
  const doc = persianSchema.nodeFromJSON(row.targetDoc);
  for (const { position, start, end } of readRichText(doc).runs) {
    const mark = doc.nodeAt(position)?.marks.find(({ type }) => type.name === 'highlight');
    const id = mark?.attrs.highlightId as string | undefined;
    if (!id) continue;
    const first = found.get(id)?.startOffset ?? start;
    found.set(id, { id, chapterId: row.chapterId, paragraphId: row.id, side: 'target', color: mark?.attrs.color,
      startOffset: first, endOffset: end, quotedText: row.targetPlainText.slice(first, end),
      createdAt: existing.get(id)?.createdAt ?? new Date().toISOString() });
  }
  return [...found.values()];
}

export function targetCommentOffsets(row: ParagraphPair, comments: EditorialComment[]) {
  const offsets = new Map<string, { startOffset: number; endOffset: number }>();
  const doc = persianSchema.nodeFromJSON(row.targetDoc);
  for (const { position, start, end } of readRichText(doc).runs) {
    for (const mark of doc.nodeAt(position)?.marks ?? []) {
      if (mark.type.name !== 'commentAnchor') continue;
      const id = mark.attrs.anchorId as string;
      offsets.set(id, { startOffset: offsets.get(id)?.startOffset ?? start, endOffset: end });
    }
  }
  return comments.map((comment) => {
    if (comment.paragraphId !== row.id || comment.side !== 'target') return comment;
    const anchor = offsets.get(comment.anchorId ?? '');
    if (comment.startOffset === anchor?.startOffset && comment.endOffset === anchor?.endOffset) return comment;
    return { ...comment, startOffset: anchor?.startOffset, endOffset: anchor?.endOffset };
  });
}
