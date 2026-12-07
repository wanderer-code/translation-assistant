import { createElement, type ReactNode, type MouseEvent } from 'react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { readRichText } from '@/engines/richText';
import type { SentenceNode } from '@/types/schema';
import { leftToRightRanges } from './sentencePositions';
import type { SearchMatch } from './editorialContext';

interface Props {
  doc: ProseMirrorNode;
  sentences: SentenceNode[];
  highlights: string[];
  selectAt: (position?: number) => void;
  edit: () => void;
  search: SearchMatch[];
  activeComment: string | null;
  repair: boolean;
  selectSentence: (id: string) => void;
}

function clickedPosition(event: MouseEvent<HTMLElement>) {
  if (window.getSelection()?.type === 'Range' || !(event.target instanceof Element)) return;
  const piece = event.target.closest<HTMLElement>('[data-doc-position]');
  if (!piece) return;
  const position = Number(piece.dataset.docPosition);
  const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (caret && piece.contains(caret.offsetNode) && caret.offsetNode.nodeType === Node.TEXT_NODE) return position + caret.offset;
  const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  return range && piece.contains(range.startContainer) && range.startContainer.nodeType === Node.TEXT_NODE
    ? position + range.startOffset : position;
}

export function StaticPersianView({ doc, sentences, highlights, selectAt, edit, search, activeComment, repair, selectSentence }: Props) {
  const { text, runs } = readRichText(doc);
  const offsets = new Map(runs.map((run) => [run.position, run.start]));
  const highlighted = sentences.filter(({ id }) => highlights.includes(id));
  const directions = leftToRightRanges(text);

  function render(node: ProseMirrorNode, position: number): ReactNode {
    if (node.isText) {
      const value = node.text ?? '';
      const start = offsets.get(position) ?? 0;
      const end = start + value.length;
      const cuts = [...sentences.flatMap(({ startOffset, endOffset }) => [startOffset, endOffset]),
        ...directions.flatMap(({ from, to }) => [from, to]), ...search.flatMap(({ from, to }) => [from, to])];
      const boundaries = [start, ...new Set(cuts.filter((offset) => offset > start && offset < end)), end].sort((a, b) => a - b);
      const pieces = boundaries.slice(1).map((to, index) => {
        const from = boundaries[index];
        const match = search.find((match) => match.from <= from && match.to >= to);
        const sentence = repair ? sentences.find((sentence) => sentence.startOffset <= from && sentence.endOffset >= to) : undefined;
        return <span key={from} data-doc-position={position + from - start} data-text-offset={from}
          role={sentence ? 'button' : undefined} tabIndex={sentence?.startOffset === from ? 0 : undefined}
          aria-pressed={sentence ? highlights.includes(sentence.id) : undefined}
           onKeyDown={sentence ? (event) => { if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); selectSentence(sentence.id); } } : undefined}
          dir={directions.some((range) => range.from <= from && range.to >= to) ? 'ltr' : undefined}
          className={`${highlighted.some((sentence) => sentence.startOffset <= from && sentence.endOffset >= to) ? 'sentence-selected' : ''} ${match ? match.active ? 'search-active' : 'search-hit' : ''}`}>{value.slice(from - start, to - start)}</span>;
      });
      return node.marks.reduce<ReactNode>((content, mark) => {
        switch (mark.type.name) {
          case 'bold': return <strong>{content}</strong>;
          case 'italic': return <em>{content}</em>;
          case 'highlight': return <mark data-highlight-id={mark.attrs.highlightId} data-color={mark.attrs.color}>{content}</mark>;
          case 'commentAnchor': return <span data-comment-anchor={mark.attrs.anchorId} className={activeComment === mark.attrs.anchorId ? 'comment-active' : undefined}>{content}</span>;
          default: return content;
        }
      }, pieces);
    }
    const children: ReactNode[] = [];
    node.forEach((child, offset) => {
      const childPosition = position + 1 + offset;
      children.push(<TextPart key={childPosition}>{render(child, childPosition)}</TextPart>);
    });
    switch (node.type.name) {
      case 'doc': return children;
      case 'heading': return createElement(`h${node.attrs.level}`, null, children.length ? children : <br />);
      case 'bulletList': return <ul>{children}</ul>;
      case 'orderedList': return <ol start={node.attrs.start}>{children}</ol>;
      case 'listItem': return <li>{children}</li>;
      case 'hardBreak': return <br />;
      default: return <p>{children.length ? children : <br />}</p>;
    }
  }

  return <div className="prose-content static-persian" tabIndex={repair || !text.trim() ? undefined : 0} aria-label="Persian sentences"
    onClick={(event) => { if (text.trim() && window.getSelection()?.type !== 'Range') selectAt(clickedPosition(event)); }}
    onKeyDown={(event) => { if (!repair && !event.ctrlKey && !event.metaKey && !event.altKey && event.target === event.currentTarget && event.key === 'Enter') { event.preventDefault(); edit(); } }}>
    {text.trim() ? render(doc, -1) : repair && <p className="empty-counterpart">No Persian counterpart</p>}
  </div>;
}

function TextPart({ children }: { children: ReactNode }) { return children; }
