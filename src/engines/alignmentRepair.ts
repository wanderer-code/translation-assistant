import type { JSONContent } from '@tiptap/core';
import DiffMatchPatch from 'diff-match-patch';
import { emptyDoc, persianSchema, readRichText, richRanges } from './richText';
import { localLinks, segmentSentences } from './segmentation';
import type { AnnotationHighlight, EditorialComment, ParagraphPair, SentenceNode, VersionSnapshot } from '@/types/schema';

export type Side = 'source' | 'target';
export type Repair = { kind: 'split' | 'merge' | 'insert' | 'delete'; side: Side; rowId: string; offset?: number }
  | { kind: 'link' | 'unlink'; rowId: string; source: string[]; target: string[] }
  | { kind: 'split-sentence' | 'merge-sentence'; rowId: string; side: Side; offset: number };

type Piece = { id: string; from: number; to: number };
const piece = (row: ParagraphPair, text: string): Piece => ({ id: row.id, from: 0, to: text.length });
const sourceOf = (row: ParagraphPair) => ({ text: row.sourceText, sentences: row.sourceSentences,
  start: row.sourcePageStart, end: row.sourcePageEnd, html: row.sourceHtml, marks: row.sourceMarks, style: row.sourceBlockStyle, pieces: [piece(row, row.sourceText)] });
const targetOf = (row: ParagraphPair) => ({ text: row.targetPlainText, sentences: row.targetSentences,
  doc: row.targetDoc, baseline: row.originalDraftDoc, manualBoundaries: row.manualTargetBoundaries, pieces: [piece(row, row.targetPlainText)] });
const blankSource = (page: number): ReturnType<typeof sourceOf> => ({ text: '', sentences: [], start: page, end: page, html: undefined, marks: undefined, style: undefined, pieces: [] });
const blankTarget = (): ReturnType<typeof targetOf> => ({ text: '', sentences: [], doc: emptyDoc, baseline: emptyDoc, manualBoundaries: undefined, pieces: [] });

function cutDoc(json: JSONContent, offset: number): [JSONContent, JSONContent] {
  const doc = persianSchema.nodeFromJSON(json);
  const { text } = readRichText(doc);
  if (offset <= 0) return [emptyDoc, json];
  if (offset >= text.length) return [json, emptyDoc];
  const position = richRanges(doc, offset, text.length)[0]?.from ?? doc.content.size;
  const left = doc.cut(0, position);
  const right = doc.cut(position);
  left.check();
  right.check();
  return [left.toJSON(), right.toJSON()];
}

function mapOffset(current: string, baseline: string, offset: number) {
  const differ = new DiffMatchPatch();
  return differ.diff_xIndex(differ.diff_main(current, baseline, false), offset);
}

function sliceSentences(sentences: SentenceNode[], text: string, from: number, to: number, side: Side) {
  return sentences.flatMap((sentence) => {
    const start = Math.max(sentence.startOffset, from);
    const end = Math.min(sentence.endOffset, to);
    if (end <= start) return [];
    if (start === sentence.startOffset && end === sentence.endOffset) return [{ ...sentence, startOffset: start - from, endOffset: end - from }];
    return segmentSentences(text.slice(start, end), side === 'source' ? 'en' : 'fa', '').map((part, index) => ({
      ...part, id: start === sentence.startOffset && index === 0 ? sentence.id : crypto.randomUUID(),
      startOffset: part.startOffset + start - from, endOffset: part.endOffset + start - from,
    }));
  });
}

function splitSource(source: ReturnType<typeof sourceOf>, offset: number) {
  return [[0, offset], [offset, source.text.length]].map(([from, to]) => ({ ...source, html: undefined,
    style: from === 0 ? source.style : undefined,
    marks: source.marks?.flatMap((mark) => mark.to > from && mark.from < to ? [{ ...mark, from: Math.max(from, mark.from) - from, to: Math.min(to, mark.to) - from }] : []),
    text: source.text.slice(from, to), sentences: sliceSentences(source.sentences, source.text, from, to, 'source'),
    pieces: [{ ...source.pieces[0], from, to }],
  }));
}

function splitTarget(target: ReturnType<typeof targetOf>, offset: number) {
  const docs = cutDoc(target.doc, offset);
  const baselineText = readRichText(persianSchema.nodeFromJSON(target.baseline)).text;
  const baselines = cutDoc(target.baseline, mapOffset(target.text, baselineText, offset));
  const leftSize = readRichText(persianSchema.nodeFromJSON(docs[0])).text.length;
  const rightText = readRichText(persianSchema.nodeFromJSON(docs[1])).text;
  const rightStart = target.text.length - rightText.length;
  return [[0, leftSize], [rightStart, target.text.length]].map(([from, to], index) => ({
    text: target.text.slice(from, to), doc: docs[index], baseline: baselines[index], manualBoundaries: target.manualBoundaries,
    sentences: sliceSentences(target.sentences, target.text, from, to, 'target'),
    pieces: [{ ...target.pieces[0], from, to }],
  }));
}

function appendDoc(a: JSONContent, b: JSONContent) {
  const real = (doc: JSONContent) => JSON.stringify(doc) === JSON.stringify(emptyDoc) ? [] : doc.content ?? [];
  const content = [...real(a), ...real(b)];
  return content.length ? { type: 'doc', content } : emptyDoc;
}

function moveSentences(sentences: SentenceNode[], offset: number) {
  return sentences.map((sentence) => ({ ...sentence, startOffset: sentence.startOffset + offset, endOffset: sentence.endOffset + offset }));
}

function sentenceRepair(row: ParagraphPair, command: Extract<Repair, { offset: number }>) {
  const source = command.side === 'source';
  const sentences = source ? row.sourceSentences : row.targetSentences;
  const text = source ? row.sourceText : row.targetPlainText;
  const index = sentences.findIndex(({ startOffset, endOffset }) => startOffset <= command.offset && command.offset <= endOffset);
  const sentence = sentences[index];
  if (!sentence) throw new Error('Choose a sentence in the selected column.');
  const next = sentences[index + 1];
  let replacement: SentenceNode[];
  if (command.kind === 'split-sentence') {
    if (command.offset <= sentence.startOffset || command.offset >= sentence.endOffset) throw new Error('Choose a position inside the sentence.');
    replacement = [...sliceSentences([sentence], text, sentence.startOffset, command.offset, command.side),
      ...sliceSentences([sentence], text, command.offset, sentence.endOffset, command.side)].map((part, i) => ({ ...part,
      startOffset: part.startOffset + (i ? command.offset : sentence.startOffset), endOffset: part.endOffset + (i ? command.offset : sentence.startOffset),
    }));
    if (replacement.length !== 2) throw new Error('Choose a boundary with text on both sides.');
  } else {
    if (!next) throw new Error('There is no next sentence in this column.');
    const combined = text.slice(sentence.startOffset, next.endOffset);
    replacement = [{ ...sentence, endOffset: next.endOffset, text: combined, normalizedText: combined.normalize('NFKC').toLowerCase() }];
  }
  const result = [...sentences];
  result.splice(index, command.kind === 'split-sentence' ? 1 : 2, ...replacement);
  const sourceSentences = source ? result : row.sourceSentences;
  const targetSentences = source ? row.targetSentences : result;
  return { ...row, sourceSentences, targetSentences, manualAlignment: true, manualTargetBoundaries: !source || row.manualTargetBoundaries,
    sentenceLinks: localLinks(row.sentenceLinks, sourceSentences, targetSentences) };
}

interface Records { rows: ParagraphPair[]; highlights: AnnotationHighlight[]; comments: EditorialComment[]; snapshots: VersionSnapshot[] }

export function repairAlignment(records: Records, command: Repair): Records {
  const { rows, highlights, comments, snapshots } = records;
  const index = rows.findIndex(({ id }) => id === command.rowId);
  if (index < 0) throw new Error('This paragraph is no longer available.');
  const row = rows[index];
  if ('source' in command) {
    const source = row.sourceSentences.filter(({ id }) => command.source.includes(id));
    const target = row.targetSentences.filter(({ id }) => command.target.includes(id));
    if (command.kind === 'link' && (!source.length || !target.length)) throw new Error('Select sentences in both columns.');
    const next = { ...row, manualAlignment: true, sentenceLinks: localLinks(row.sentenceLinks,
      row.sourceSentences.filter(({ id }) => !command.source.includes(id)), row.targetSentences.filter(({ id }) => !command.target.includes(id))) };
    if (command.kind === 'link') next.sentenceLinks.push({ id: crypto.randomUUID(), sourceIds: source.map(({ id }) => id), targetIds: target.map(({ id }) => id) });
    return { ...records, rows: rows.map((item) => item === row ? next : item) };
  }
  if (command.kind === 'split-sentence' || command.kind === 'merge-sentence') {
    return { ...records, rows: rows.map((item) => item === row ? sentenceRepair(item, command) : item) };
  }

  const sources = rows.map(sourceOf);
  const targets = rows.map(targetOf);
  const slots = [...rows];
  const source = sources[index];
  const target = targets[index];
  const newSlot = () => ({ ...row, id: crypto.randomUUID(), status: 'untouched' as const });
  const list = command.side === 'source' ? sources : targets;
  if (command.kind === 'split') {
    const offset = command.offset ?? 0;
    if (offset <= 0 || offset >= list[index].text.length) throw new Error('Choose a boundary inside the paragraph.');
    if ([...highlights, ...comments].some((item) => item.paragraphId === row.id && item.side === command.side &&
        (item.startOffset ?? Infinity) < offset && offset < (item.endOffset ?? -Infinity))) {
      throw new Error('Choose a split point outside the highlighted or commented text.');
    }
    sources.splice(index, 1, ...(command.side === 'source' ? splitSource(source, offset) : [source, blankSource(source.end)]));
    targets.splice(index, 1, ...(command.side === 'target' ? splitTarget(target, offset) : [target, blankTarget()]));
    slots.splice(index + 1, 0, newSlot());
  } else if (command.kind === 'insert') {
    if (command.side === 'source') sources.splice(index, 0, blankSource(source.start));
    else targets.splice(index, 0, blankTarget());
  } else if (command.kind === 'delete') {
    if (list[index].text.length || command.side === 'target' && (row.originalDraftPlainText || snapshots.some((snapshot) => snapshot.paragraphPlainTexts[row.id]))) {
      throw new Error('Only an empty slot without imported draft text can be deleted.');
    }
    list.splice(index, 1);
  } else {
    if (!list[index + 1]) throw new Error('There is no next paragraph.');
    if (command.side === 'source') {
      const next = sources[index + 1];
      const separator = source.text && next.text && !/\s$/.test(source.text) && !/^\s/.test(next.text) ? '\n' : '';
      const position = source.text.length + separator.length;
      sources.splice(index, 2, { text: source.text + separator + next.text, start: source.text ? source.start : next.start,
         end: next.text ? next.end : source.end, html: undefined, pieces: [...source.pieces, ...next.pieces],
         style: source.text && next.text ? undefined : source.style ?? next.style,
         marks: [...(source.marks ?? []), ...(next.marks ?? []).map((mark) => ({ ...mark, from: mark.from + position, to: mark.to + position }))],
        sentences: [...source.sentences, ...moveSentences(next.sentences, position)] });
    } else {
      const next = targets[index + 1];
      const doc = appendDoc(target.doc, next.doc);
      const { text } = readRichText(persianSchema.nodeFromJSON(doc));
      targets.splice(index, 2, { text, doc, baseline: appendDoc(target.baseline, next.baseline), pieces: [...target.pieces, ...next.pieces],
        manualBoundaries: target.manualBoundaries || next.manualBoundaries,
        sentences: [...target.sentences, ...moveSentences(next.sentences, text.length - next.text.length)] });
    }
  }
  while (command.kind === 'delete' || command.kind === 'merge') {
    const last = Math.max(sources.length, targets.length);
    const tail = targets[last - 1];
    if (last <= 1 || sources[last - 1]?.text || tail?.text || tail?.baseline.content?.some((node) => node.content?.length) ||
      tail?.pieces.some((part) => snapshots.some((snapshot) => snapshot.paragraphPlainTexts[part.id])) ||
      comments.some((comment) => comment.paragraphId === slots[last - 1]?.id)) break;
    if (sources.length === last) sources.pop();
    if (targets.length === last) targets.pop();
  }
  const count = Math.max(sources.length, targets.length);
  if (count > slots.length) slots.push(newSlot());
  const allLinks = rows.flatMap(({ sentenceLinks }) => sentenceLinks);
  const positions = { source: new Map<string, { rowId: string; piece: Piece; offset: number }[]>(),
    target: new Map<string, { rowId: string; piece: Piece; offset: number }[]>() };
  const shifted = slots.slice(0, count).map((slot, orderIndex) => {
    const en = sources[orderIndex] ?? blankSource(slot.sourcePageStart);
    const fa = targets[orderIndex] ?? blankTarget();
    for (const [side, content] of [['source', en], ['target', fa]] as const) {
      let offset = 0;
      for (const part of content.pieces) {
        const entries = positions[side].get(part.id) ?? [];
        entries.push({ rowId: slot.id, piece: part, offset });
        positions[side].set(part.id, entries);
        offset += part.to - part.from;
        if (offset && content.text[offset] === '\n') offset++;
      }
    }
    const moved = en.pieces.length !== 1 || fa.pieces.length !== 1 || en.pieces[0].id !== slot.id || fa.pieces[0].id !== slot.id ||
      en.text !== slot.sourceText || fa.text !== slot.targetPlainText;
    if (!moved && orderIndex === slot.orderIndex) return slot;
    const sentenceLinks = localLinks(allLinks, en.sentences, fa.sentences);
    return { ...slot, orderIndex, sourceText: en.text, sourceHtml: en.html, sourcePageStart: en.start, sourcePageEnd: en.end,
      sourceMarks: en.marks, sourceBlockStyle: en.style,
      sourceSentences: en.sentences, targetDoc: fa.doc, targetPlainText: fa.text, targetSentences: fa.sentences,
      originalDraftDoc: fa.baseline, originalDraftPlainText: readRichText(persianSchema.nodeFromJSON(fa.baseline)).text, sentenceLinks,
      manualAlignment: moved || slot.manualAlignment, manualTargetBoundaries: fa.manualBoundaries };
  });

  function transfer<T extends AnnotationHighlight | EditorialComment>(record: T): T[] {
    if (record.side === 'paragraph') {
      return [{ ...record, paragraphId: shifted.some(({ id }) => id === record.paragraphId) ? record.paragraphId : shifted.at(-1)?.id ?? record.paragraphId }];
    }
    const destinations = positions[record.side].get(record.paragraphId) ?? [];
    if (record.startOffset === undefined || record.endOffset === undefined) return destinations.slice(0, 1).map(({ rowId }) => ({ ...record, paragraphId: rowId }));
    const original = rows.find(({ id }) => id === record.paragraphId)!;
    const text = record.side === 'source' ? original.sourceText : original.targetPlainText;
    return destinations.flatMap(({ rowId, piece, offset }) => {
      const from = Math.max(piece.from, record.startOffset!);
      const to = Math.min(piece.to, record.endOffset!);
      if (from >= to) return [];
      return [{ ...record, paragraphId: rowId,
        startOffset: from - piece.from + offset, endOffset: to - piece.from + offset, quotedText: text.slice(from, to) }];
    });
  }

  const updatedSnapshots = snapshots.map((snapshot) => {
    const paragraphPlainTexts: VersionSnapshot['paragraphPlainTexts'] = {};
    const paragraphDocs: NonNullable<VersionSnapshot['paragraphDocs']> = {};
    const currentById = new Map(rows.map((item) => [item.id, item]));
    for (const [i, slot] of shifted.entries()) {
      const parts = targets[i]?.pieces ?? [];
      const docs: JSONContent[] = [];
      const texts: string[] = [];
      for (const part of parts) {
        const previous = currentById.get(part.id)!;
        const baseline = snapshot.paragraphPlainTexts[part.id] ?? '';
        const from = part.from ? mapOffset(previous.targetPlainText, baseline, part.from) : 0;
        const to = part.to === previous.targetPlainText.length ? baseline.length : mapOffset(previous.targetPlainText, baseline, part.to);
        texts.push(baseline.slice(from, to));
        const doc = snapshot.paragraphDocs?.[part.id];
        if (doc) docs.push(cutDoc(cutDoc(doc, to)[0], from)[1]);
      }
      paragraphPlainTexts[slot.id] = texts.filter(Boolean).join('\n');
      if (docs.length) paragraphDocs[slot.id] = docs.reduce(appendDoc);
    }
    return { ...snapshot, paragraphPlainTexts, paragraphDocs: snapshot.paragraphDocs ? paragraphDocs : undefined };
  });

  return { rows: shifted, highlights: highlights.flatMap(transfer), comments: comments.flatMap(transfer), snapshots: updatedSnapshots };
}
