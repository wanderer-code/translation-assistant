import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { readRichText } from '@/engines/richText';
import type { SentenceNode } from '@/types/schema';

const latinToken = String.raw`[\p{Script=Latin}\p{Nd}]+(?:[.\-_/’'][\p{Script=Latin}\p{Nd}]+)*`;
const latinPhrase = String.raw`${latinToken}(?: +${latinToken})*`;
const latinRuns = new RegExp(String.raw`(?:\(${latinPhrase}\)|${latinToken})(?: +(?:\(${latinPhrase}\)|${latinToken}))*`, 'gu');

export function leftToRightRanges(text: string) {
  return Array.from(text.matchAll(latinRuns), ({ index, 0: value }) => ({ from: index, to: index + value.length }));
}

export function sentenceAtPosition(doc: ProseMirrorNode, position: number, sentences: SentenceNode[]) {
  const { runs } = readRichText(doc);
  const run = runs.find(({ start, end, position: from }) => position >= from && position < from + end - start)
    ?? runs.find(({ start, end, position: from }) => position === from + end - start);
  if (!run) return null;
  const offset = run.start + position - run.position;
  return sentences.find((sentence) => offset >= sentence.startOffset && offset < sentence.endOffset)?.id
    ?? sentences.find((sentence) => offset === sentence.endOffset)?.id ?? null;
}
