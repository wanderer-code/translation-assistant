import { Transform } from '@tiptap/pm/transform';
import { changeChapter } from '@/db/editorial';
import { targetCommentOffsets, targetHighlights } from '../annotationOffsets';
import { persianSchema, readRichText, richRanges } from '../richText';
import { segmentSentences } from '../segmentation';
import type { SentenceNode } from '@/types/schema';

export function applySuggestion(chapterId: string, rowId: string, source: SentenceNode, target: SentenceNode | undefined, translation: string) {
  const text = translation.replace(/\s+/gu, ' ').trim();
  if (!text) throw new Error('The suggestion is empty.');
  return changeChapter(chapterId, (records) => {
    const row = records.rows.find(({ id }) => id === rowId);
    if (!row?.sourceSentences.some(({ id, text }) => id === source.id && text === source.text)) throw new Error('The source sentence changed. Select it again.');
    const link = row.sentenceLinks.find(({ sourceIds }) => sourceIds.includes(source.id));
    const doc = persianSchema.nodeFromJSON(row.targetDoc);
    const transform = new Transform(doc);
    let startOffset: number;
    if (target) {
      const current = row.targetSentences.find(({ id }) => id === target.id);
      if (!current || current.text !== target.text || !link?.targetIds.includes(current.id)) throw new Error('The Persian sentence changed. Select it again.');
      const ranges = richRanges(doc, current.startOffset, current.endOffset);
      const start = ranges[0]?.from;
      const end = ranges.at(-1)?.to;
      if (start === undefined || end === undefined || !doc.resolve(start).sameParent(doc.resolve(end))) {
        throw new Error('This sentence spans multiple text blocks. Copy the suggestion to apply it manually.');
      }
      const marks = (doc.resolve(start).nodeAfter?.marks ?? []).filter((mark) => ranges.every(({ from }) =>
        mark.isInSet(doc.resolve(from).nodeAfter?.marks ?? [])));
      startOffset = current.startOffset;
      transform.replaceWith(start, end, persianSchema.text(text, marks));
    } else {
      if (link?.targetIds.length) throw new Error('This sentence now has a Persian counterpart. Select it again.');
      if (!row.targetPlainText && doc.childCount === 1 && doc.firstChild?.isTextblock) transform.insert(1, persianSchema.text(text));
      else transform.insert(doc.content.size, persianSchema.nodes.paragraph.create(null, persianSchema.text(text)));
      startOffset = readRichText(transform.doc).text.length - text.length;
    }

    const suggested = segmentSentences(text, 'fa', `${crypto.randomUUID()}_`).map((sentence, index) => ({
      ...sentence, id: index === 0 && target ? target.id : sentence.id,
      startOffset: startOffset + sentence.startOffset, endOffset: startOffset + sentence.endOffset,
    }));
    const ids = suggested.map(({ id }) => id);
    const shift = target ? text.length - (target.endOffset - target.startOffset) : 0;
    const targetSentences = row.targetSentences.flatMap((sentence) => {
      if (sentence.id === target?.id) return suggested;
      return sentence.startOffset < startOffset ? [sentence] : [{ ...sentence,
        startOffset: sentence.startOffset + shift, endOffset: sentence.endOffset + shift }];
    });
    if (!target) targetSentences.push(...suggested);
    const sentenceLinks = target && link ? row.sentenceLinks.map((item) => item === link ? {
      ...item, targetIds: item.targetIds.flatMap((id) => id === target.id ? ids : [id]),
    } : item) : [...row.sentenceLinks, { id: crypto.randomUUID(), sourceIds: [source.id], targetIds: ids }];
    const next = { ...row, targetDoc: transform.doc.toJSON(), targetPlainText: readRichText(transform.doc).text,
      targetSentences, sentenceLinks, manualAlignment: true, manualTargetBoundaries: true };
    return { ...records, rows: records.rows.map((item) => item === row ? next : item), comments: targetCommentOffsets(next, records.comments),
      highlights: [...records.highlights.filter((item) => item.side !== 'target' || item.paragraphId !== row.id), ...targetHighlights(next, records.highlights)] };
  });
}
