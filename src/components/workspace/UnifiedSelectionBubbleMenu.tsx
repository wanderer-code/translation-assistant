import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import type { TextAnchor } from '@/db/editorial';
import { highlightColors, readRichText, type InlineFormat } from '@/engines/richText';
import type { AnnotationHighlight, HighlightColor } from '@/types/schema';
import type { LookupRequest } from './SmartContextualPopover';
import { ControlTooltip } from '@/components/ui/tooltip';
import { BookPlus, Bold, Eraser, Italic, MessageSquarePlus, MoreHorizontal, Search, X } from 'lucide-react';
import { placeContextualTool } from './placeContextualTool';

type LiveEditor = { rowId: string; editor: Editor };
type Menu = { anchor: TextAnchor; rect: DOMRect; existing?: AnnotationHighlight };

function blockAt(node: Node) {
  return (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-text-side]');
}

function offsetAt(node: Node, offset: number, pane: HTMLElement, live: LiveEditor | null, end = false) {
  const element = node instanceof Element ? node : node.parentElement;
  const run = element?.closest<HTMLElement>('[data-text-offset]');
  if (run && pane.contains(run)) {
    const range = document.createRange();
    range.setStart(run, 0);
    range.setEnd(node, offset);
    return Number(run.dataset.textOffset) + range.toString().length;
  }
  if (!live?.editor.view.dom.contains(node)) return null;
  const position = live.editor.view.posAtDOM(node, offset);
  const { runs, text } = readRichText(live.editor.state.doc);
  for (const run of runs) {
    if (position < run.position) return end ? runs[runs.indexOf(run) - 1]?.end ?? 0 : run.start;
    if (position <= run.position + run.end - run.start) return run.start + position - run.position;
  }
  return text.length;
}

export function UnifiedSelectionBubbleMenu({ getEditor, getText, getHighlight, setCaret, onHighlight, onComment, onFormat, onLookup, disabled }: {
  getEditor: () => LiveEditor | null;
  getText: (rowId: string, side: TextAnchor['side']) => string | undefined;
  getHighlight: (rowId: string, id: string) => AnnotationHighlight | undefined;
  setCaret: (anchor: TextAnchor | null) => void;
  onHighlight: (anchor: TextAnchor, color: HighlightColor | null, id?: string) => void;
  onComment: (anchor: TextAnchor) => void;
  onFormat: (anchor: TextAnchor, format: InlineFormat) => void;
  onLookup: (request: LookupRequest) => void;
  disabled: boolean;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const callbacks = useRef({ getEditor, getText, getHighlight, setCaret, disabled });
  useLayoutEffect(() => { callbacks.current = { getEditor, getText, getHighlight, setCaret, disabled }; });

  useEffect(() => {
    let touch = false;
    function inspect(event: Event) {
      const { getEditor, getText, getHighlight, setCaret, disabled } = callbacks.current;
      if (event.target instanceof Node && box.current?.contains(event.target)) return;
      if (event instanceof MouseEvent && event.altKey) { setMenu(null); return; }
      if (event instanceof KeyboardEvent && (event.key === 'Escape' || event.key === 'F10')) return;
      if (event instanceof KeyboardEvent && !(event.target instanceof Element && event.target.closest('.studio') &&
        (!event.target.closest('input, select, textarea, button') || event.shiftKey))) return;
      const target = event.target instanceof Element ? event.target : null;
      const highlight = target?.closest<HTMLElement>('[data-highlight-id]');
      const selection = window.getSelection();
      if (highlight?.dataset.highlightId && (!selection || selection.isCollapsed)) {
        const pane = blockAt(highlight);
        const rowId = pane?.closest<HTMLElement>('[data-paragraph-id]')?.dataset.paragraphId;
        const existing = rowId ? getHighlight(rowId, highlight.dataset.highlightId) : undefined;
        if (existing && !disabled) {
          const { startOffset: from, endOffset: to, side } = existing;
          setMenu({ anchor: { rowId: existing.paragraphId, side, from, to, text: getText(existing.paragraphId, side)?.slice(from, to) ?? '' },
            rect: highlight.getBoundingClientRect(), existing });
          return;
        }
      }
      if (!selection?.rangeCount) { setMenu(null); return; }
      const range = selection.getRangeAt(0);
      const pane = blockAt(range.startContainer);
      const rowId = pane?.closest<HTMLElement>('[data-paragraph-id]')?.dataset.paragraphId;
      const side = pane?.dataset.textSide as TextAnchor['side'] | undefined;
      if (!pane || !rowId || !side || pane !== blockAt(range.endContainer) ||
          event instanceof MouseEvent && (!(event.target instanceof Node) || !pane.contains(event.target))) { setMenu(null); return; }
      const live = getEditor();
      const text = getText(rowId, side);
      if (text === undefined) return;
      const from = offsetAt(range.startContainer, range.startOffset, pane, live);
      const to = range.collapsed ? from : offsetAt(range.endContainer, range.endOffset, pane, live, true);
      if (from === null || to === null) { setMenu(null); return; }
      const anchor = { rowId, side, from, to, text: text.slice(from, to) };
      setCaret(anchor);
      if (disabled) { setMenu(null); return; }
      if (!range.collapsed && anchor.text.trim()) { setMenu({ anchor, rect: range.getBoundingClientRect() }); return; }
      setMenu(null);
    }
    const rememberPointer = (event: PointerEvent) => { touch = event.pointerType === 'touch'; };
    const inspectTouch = (event: Event) => { if (touch && !window.getSelection()?.isCollapsed) inspect(event); };
    function keyboard(event: KeyboardEvent) {
      if (!box.current || document.querySelector('[role="dialog"], .contextual-popover')) return;
      if (event.altKey && event.key === 'F10') {
        event.preventDefault();
        previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        box.current.querySelector('button')?.focus({ preventScroll: true });
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        const more = box.current.querySelector('details[open]');
        if (more) { more.removeAttribute('open'); more.querySelector('summary')?.focus(); return; }
        if (box.current.contains(document.activeElement)) previousFocus.current?.focus({ preventScroll: true });
        setMenu(null);
      }
    }
    const dismiss = () => { setMenu(null); };
    document.addEventListener('pointerdown', rememberPointer);
    document.addEventListener('selectionchange', inspectTouch);
    document.addEventListener('keydown', keyboard);
    document.addEventListener('mouseup', inspect);
    document.addEventListener('keyup', inspect);
    window.addEventListener('resize', dismiss);
    document.addEventListener('scroll', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', rememberPointer);
      document.removeEventListener('selectionchange', inspectTouch);
      document.removeEventListener('keydown', keyboard);
      document.removeEventListener('mouseup', inspect);
      document.removeEventListener('keyup', inspect);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('scroll', dismiss, true);
    };
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (!menu || !element) return;
    const place = () => placeContextualTool(element, menu.rect);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [menu]);

  if (!menu || disabled) return null;
  const { anchor, existing } = menu;
  function highlight(color: HighlightColor | null) {
    onHighlight(anchor, color, existing?.id);
    dismissMenu();
  }
  function dismissMenu() {
    if (box.current?.contains(document.activeElement)) previousFocus.current?.focus({ preventScroll: true });
    setMenu(null);
  }
  function format(value: InlineFormat) { onFormat(anchor, value); dismissMenu(); }
  return createPortal(<div className="selection-bubble" role="group" aria-label="Selection actions" ref={box}
    onMouseDown={(event) => event.preventDefault()}>
    {highlightColors.map((color) => {
      const label = `${color[0].toUpperCase()}${color.slice(1)} highlight`;
      return <ControlTooltip key={color} label={label}><button type="button" className="highlight-swatch" data-color={color}
        aria-label={label} aria-pressed={existing?.color === color} onClick={() => highlight(color)} /></ControlTooltip>;
    })}
    {existing ? <ControlTooltip label="Remove highlight"><button className="icon-button" aria-label="Remove highlight" onClick={() => highlight(null)}><X size={16} /></button></ControlTooltip>
      : <ControlTooltip label="Add comment"><button className="icon-button" aria-label="Add comment" onClick={() => { onComment(anchor); setMenu(null); }}><MessageSquarePlus size={16} /></button></ControlTooltip>}
    {!existing && anchor.side === 'target' && <>
      <ControlTooltip label="Bold"><button className="icon-button" aria-label="Bold" onClick={() => format('bold')}><Bold size={16} /></button></ControlTooltip>
      <ControlTooltip label="Italic"><button className="icon-button" aria-label="Italic" onClick={() => format('italic')}><Italic size={16} /></button></ControlTooltip>
      <details className="workspace-disclosure selection-more"><summary className="icon-button" aria-label="More selection actions"><MoreHorizontal size={16} /></summary>
        <button className="button" onClick={() => format('clear')}><Eraser size={15} /> Clear formatting</button>
      </details>
    </>}
    {!existing && anchor.side === 'source' && <>
      <ControlTooltip label="Lookup phrase"><button className="icon-button" aria-label="Lookup Phrase" onClick={() => {
        onLookup({ term: anchor.text, rect: menu.rect, trigger: previousFocus.current ?? undefined }); setMenu(null);
      }}><Search size={16} /></button></ControlTooltip>
      <ControlTooltip label="Add to glossary"><button className="icon-button" aria-label="Add to glossary" onClick={() => {
        onLookup({ term: anchor.text, rect: menu.rect, tab: 'glossary', add: true, trigger: previousFocus.current ?? undefined }); setMenu(null);
      }}><BookPlus size={16} /></button></ControlTooltip>
    </>}
  </div>, document.body);
}
