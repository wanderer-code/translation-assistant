import type { Node } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import type { EditorState } from '@tiptap/pm/state';
import DiffMatchPatch from 'diff-match-patch';
import type { VirastarConfig } from '@/types/schema';

export const defaultVirastar: VirastarConfig = {
  fixArabicChars: true, fixHalfSpace: true, fixPunctuationSpacing: true,
  convertLatinPunctuation: true, convertQuotesToGuillemets: true, convertDigitsToPersian: false,
};

const arabic = /\p{Script=Arabic}/u;

export function virastar(text: string, config: VirastarConfig) {
  return text.replace(/(?:[\p{Script=Arabic}\p{M}،؛؟!.,;?:«»"\t ]|\u200c|\u200d|[0-9](?![\p{Script=Latin}0-9]))+/gu, (run, offset: number) => {
    if (!arabic.test(run)) return run;
    let value = run;
    if (config.fixArabicChars) value = value.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
    if (config.fixHalfSpace) value = value
      .replace(/(^|[^\p{L}\u200c])(ن?می)[ \t]+(?=\p{Script=Arabic})/gu, '$1$2‌')
      .replace(/(\p{Script=Arabic})[ \t]+(هایی|های|ها|ترین|تر)(?![\p{L}\u200c])/gu, '$1‌$2')
      .replace(/ه[ \t]+ای(?![\p{L}\u200c])/gu, 'ه‌ای');
    if (config.convertLatinPunctuation) {
      value = value.replace(/[;,?]/g, (punctuation, index: number) => index === 0 && /[\p{Script=Latin}\d]/u.test(text[offset - 1] ?? '')
        ? punctuation : ({ ',': '،', ';': '؛', '?': '؟' })[punctuation]!);
    }
    if (config.fixPunctuationSpacing) value = value.replace(/[ \t]+/g, ' ')
      .replace(/ +([،؛.!:؟])/g, '$1')
      .replace(/([،؛.!:؟])(?=\p{L})/gu, '$1 ');
    if (config.convertQuotesToGuillemets) value = value.replace(/"([^"\n]*\p{Script=Arabic}[^"\n]*)"/gu, '«$1»');
    return value;
  }).replace(/[٠-٩0-9]+/gu, (digits, offset: number, normalized: string) => {
    if (!config.convertDigitsToPersian || /[\p{Script=Latin}\d./_-]/u.test(normalized[offset - 1] ?? '') ||
        /[\p{Script=Latin}\d./_-]/u.test(normalized[offset + digits.length] ?? '')) return digits;
    return digits.replace(/[٠-٩0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[(digit.charCodeAt(0) & 15)]);
  });
}

export function virastarEdits(doc: Node, config: VirastarConfig) {
  const diff = new DiffMatchPatch();
  const edits: { from: number; to: number; text: string; marks: Node['marks'] }[] = [];
  doc.descendants((block, position) => {
    if (!block.isTextblock) return;
    // Text across formatting boundaries is normalized together. Each change is
    // then assigned to the original text nodes so the marks stay in place.
    let run = '';
    let nodes: { node: Node; offset: number }[] = [];
    function collect() {
      if (!run) return;
      const corrected = virastar(run, config);
      if (corrected !== run) {
        let cursor = 0;
        const changes = diff.diff_main(run, corrected, false);
        for (let index = 0; index < changes.length; index++) {
          const [operation, value] = changes[index];
          if (operation === 0) { cursor += value.length; continue; }
          const removed = operation === -1 ? value.length : 0;
          const replacement = operation === 1 ? value : changes[index + 1]?.[0] === 1 ? changes[++index][1] : '';
          const base = nodes[0].offset;
          const end = cursor + removed;
          for (const { node, offset } of nodes) {
            const start = offset - base;
            const limit = start + node.nodeSize;
            const from = Math.max(start, cursor);
            const to = Math.min(limit, end);
            const insertion = !removed && (cursor > start && cursor <= limit || cursor === 0 && start === 0);
            if (from >= to && !insertion) continue;
            const text = insertion ? replacement : replacement.slice(from - cursor, to === end ? undefined : to - cursor);
            edits.push({ from: position + 1 + base + from, to: position + 1 + base + Math.max(from, to), text, marks: node.marks });
          }
          cursor = end;
        }
      }
      run = '';
      nodes = [];
    }
    block.forEach((node, offset) => {
      if (!node.text) { collect(); return; }
      nodes.push({ node, offset });
      run += node.text;
    });
    collect();
    return false;
  });
  return edits;
}

export function applyVirastarToTipTap(state: EditorState, config: VirastarConfig) {
  const transaction = closeHistory(state.tr);
  for (const { from, to, text, marks } of virastarEdits(state.doc, config).reverse()) {
    if (!text) transaction.delete(from, to);
    else {
      transaction.insertText(text, from, to);
      transaction.removeMark(from, from + text.length);
      for (const mark of marks) transaction.addMark(from, from + text.length, mark);
    }
  }
  return transaction;
}
