import { getSchema, Mark, mergeAttributes } from '@tiptap/core';
import { DOMParser, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transform } from '@tiptap/pm/transform';
import StarterKit from '@tiptap/starter-kit';

export const highlightColors = ['yellow', 'green', 'blue', 'pink'] as const;

const HighlightMark = Mark.create({
  name: 'highlight',
  inclusive: false,
  addAttributes: () => ({
    highlightId: { default: null, parseHTML: (element) => element.getAttribute('data-highlight-id'), renderHTML: ({ highlightId }) => ({ 'data-highlight-id': highlightId }) },
    color: { default: 'yellow', parseHTML: (element) => element.getAttribute('data-color'), renderHTML: ({ color }) => ({ 'data-color': color }) },
  }),
  parseHTML: () => [{ tag: 'mark[data-highlight-id]' }],
  renderHTML: ({ HTMLAttributes }) => ['mark', mergeAttributes(HTMLAttributes), 0],
});

const CommentAnchorMark = Mark.create({
  name: 'commentAnchor',
  inclusive: false,
  excludes: '',
  addAttributes: () => ({
    anchorId: { default: null, parseHTML: (element) => element.getAttribute('data-comment-anchor'), renderHTML: ({ anchorId }) => ({ 'data-comment-anchor': anchorId }) },
  }),
  parseHTML: () => [{ tag: 'span[data-comment-anchor]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes), 0],
});

export const persianExtensions = [StarterKit.configure({
  heading: { levels: [1, 2, 3, 4] },
  blockquote: false,
  code: false,
  codeBlock: false,
  horizontalRule: false,
  strike: false,
  dropcursor: false,
  gapcursor: false,
}), HighlightMark, CommentAnchorMark];

export const persianSchema = getSchema(persianExtensions);
export const emptyDoc = { type: 'doc', content: [{ type: 'paragraph' }] };

export function parseRichBlock(block: HTMLElement) {
  const container = document.createElement('div');
  container.append(block);
  return DOMParser.fromSchema(persianSchema).parse(container);
}

/** Build the text cache and retain the mapping from its offsets to editor positions. */
export function readRichText(doc: ProseMirrorNode) {
  let text = '';
  const runs: { start: number; end: number; position: number }[] = [];
  doc.descendants((node, position) => {
    if (node.isTextblock && text && !text.endsWith('\n')) text += '\n';
    if (node.type.name === 'hardBreak') text += '\n';
    if (!node.text) return;
    runs.push({ start: text.length, end: text.length + node.text.length, position });
    text += node.text;
  });
  return { text, runs };
}

export function richRanges(doc: ProseMirrorNode, from: number, to: number) {
  return readRichText(doc).runs.flatMap((run) => {
    const start = Math.max(from, run.start);
    const end = Math.min(to, run.end);
    return start < end ? [{ from: run.position + start - run.start, to: run.position + end - run.start }] : [];
  });
}

export type InlineFormat = 'bold' | 'italic' | 'clear';

export function formatRichText(transform: Transform, from: number, to: number, format: InlineFormat) {
  const doc = transform.doc;
  const ranges = richRanges(doc, from, to);
  const { bold, italic } = doc.type.schema.marks;
  const type = format === 'bold' ? bold : italic;
  const remove = format === 'clear' || ranges.every((range) => doc.rangeHasMark(range.from, range.to, type));
  for (const range of ranges) {
    if (format === 'clear') {
      transform.removeMark(range.from, range.to, bold);
      transform.removeMark(range.from, range.to, italic);
    } else if (remove) transform.removeMark(range.from, range.to, type);
    else transform.addMark(range.from, range.to, type.create());
  }
}
