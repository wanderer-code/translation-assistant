import type { JSONContent } from '@tiptap/core';
import DiffMatchPatch from 'diff-match-patch';
import { persianSchema, readRichText } from './richText';
import type { ParagraphPair, SentenceAlignmentLink, SentenceNode } from '@/types/schema';

const segmenters = {
  en: new Intl.Segmenter('en', { granularity: 'sentence' }),
  fa: new Intl.Segmenter('fa', { granularity: 'sentence' }),
};
const protectedTokens = /\b(?:Dr\.|Mr\.|Mrs\.|Ms\.|Prof\.|St\.|Fig\.|Eq\.|Ch\.|No\.|Vol\.|e\.g\.|i\.e\.|etc\.|vs\.|et al\.|U\.S\.|(?:[A-Z]\.\s*){2,}|[A-Z][a-z]+\s+[A-Z]\.(?=\s+[A-Z][a-z])|[A-Z]\.(?=\s+[A-Z][a-z]+\s+[A-Z][a-z]+))|(?<!\p{L})(?:سی|اف)\.(?=\s+\p{Script=Arabic})|(?<=\p{Nd})\.(?=\p{Nd})|(?:\.\s*){2,}|…/gu;
const noteMarkers = /[⁰¹²³⁴⁵⁶⁷⁸⁹]+|(?<=[\p{L})\]»’”][.?!؟][»’”]?)\p{Nd}{1,3}(?=\s|$)/gu;

export function segmentSentences(text: string, language: 'en' | 'fa', idPrefix: string): SentenceNode[] {
  // Preserve UTF-16 positions so the slices always refer to the original text.
  const masked = text.replace(protectedTokens, (token) => token.replace(/[.…]/g, '\uE000'))
    .replace(noteMarkers, (marker) => '\u2060'.repeat(marker.length));
  const sentences: SentenceNode[] = [];
  for (const { index, segment } of segmenters[language].segment(masked)) {
    const original = text.slice(index, index + segment.length);
    const sentence = original.trim();
    if (!sentence) continue;
    const startOffset = index + original.length - original.trimStart().length;
    sentences.push({
      id: `${idPrefix}${sentences.length}`,
      text: sentence,
      normalizedText: sentence.normalize('NFKC').toLocaleLowerCase(language)
        .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' '),
      startOffset,
      endOffset: startOffset + sentence.length,
    });
  }
  return sentences;
}

export function alignSentences(source: SentenceNode[], target: SentenceNode[], rowId: string): SentenceAlignmentLink[] {
  const groupCount = Math.min(source.length, target.length);
  return Array.from({ length: groupCount }, (_, index) => {
    const end = index === groupCount - 1 ? undefined : index + 1;
    return {
      id: `${rowId}_link${index}`,
      sourceIds: source.slice(index, end).map(({ id }) => id),
      targetIds: target.slice(index, end).map(({ id }) => id),
    };
  });
}

export function localLinks(links: SentenceAlignmentLink[], source: SentenceNode[], target: SentenceNode[]) {
  const sourceIds = new Set(source.map(({ id }) => id));
  const targetIds = new Set(target.map(({ id }) => id));
  return links.map((link) => ({ ...link, sourceIds: link.sourceIds.filter((id) => sourceIds.has(id)),
    targetIds: link.targetIds.filter((id) => targetIds.has(id)) })).filter((link) => link.sourceIds.length && link.targetIds.length);
}

export function updateTarget(row: ParagraphPair, targetDoc: JSONContent) {
  const { text: targetPlainText } = readRichText(persianSchema.nodeFromJSON(targetDoc));
  if (targetPlainText === row.targetPlainText) return { targetDoc, targetPlainText, targetSentences: row.targetSentences, sentenceLinks: row.sentenceLinks };
  const previous = row.targetSentences;
  const next = segmentSentences(targetPlainText, 'fa', '');
  const reusable = new Map<string, string[]>();
  for (const sentence of previous) {
    const ids = reusable.get(sentence.text) ?? [];
    ids.push(sentence.id);
    reusable.set(sentence.text, ids);
  }
  const targetSentences = row.manualTargetBoundaries ? remapBoundaries(previous, row.targetPlainText, targetPlainText) : next.map((sentence, index) => ({ ...sentence, id: previous.length === next.length
    ? previous[index].id : reusable.get(sentence.text)?.shift() ?? crypto.randomUUID() }));
  const sentenceLinks = !row.manualAlignment && previous.length !== targetSentences.length
    ? alignSentences(row.sourceSentences, targetSentences, row.id) : localLinks(row.sentenceLinks, row.sourceSentences, targetSentences);
  return { targetDoc, targetPlainText, targetSentences, sentenceLinks };
}

function remapBoundaries(previous: SentenceNode[], before: string, after: string) {
  if (!previous.length) return segmentSentences(after, 'fa', `${crypto.randomUUID()}_`);
  const diff = new DiffMatchPatch();
  const changes = diff.diff_main(before, after, false);
  return previous.flatMap((sentence, index) => {
    const start = index ? diff.diff_xIndex(changes, sentence.startOffset) : 0;
    const end = index < previous.length - 1 ? diff.diff_xIndex(changes, previous[index + 1].startOffset) : after.length;
    const content = after.slice(start, end);
    const text = content.trim();
    if (!text) return [];
    const startOffset = start + content.length - content.trimStart().length;
    return [{ id: sentence.id, text, startOffset, endOffset: startOffset + text.length, normalizedText: text.normalize('NFKC').toLowerCase() }];
  });
}
