import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { Side } from '@/engines/alignmentRepair';
import { useWorkspaceStore } from '@/store/workspace';
import type { ParagraphPair } from '@/types/schema';
import { ParagraphRow } from './ParagraphRow';
import type { useAutosave } from './useAutosave';

export interface ListNavigation { jump: (index: number, offset?: number) => void; closeEditor: () => void; revealMatch: (side: Side) => void; rowOffset: (id: string) => number | undefined }

interface Props {
  rows: ParagraphPair[];
  autosave: ReturnType<typeof useAutosave>;
  navigation: { current: ListNavigation | null };
  showBoth: boolean;
  columnRatio: number;
  saveRatio: (ratio: number) => Promise<boolean>;
}

export function VirtualizedParagraphList({ rows, autosave, navigation, showBoth, columnRatio, saveRatio }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [draftRatio, setDraftRatio] = useState<{ value: number; base: number }>();
  if (draftRatio && draftRatio.base !== columnRatio) setDraftRatio(undefined);
  const ratio = draftRatio?.base === columnRatio ? draftRatio.value : columnRatio;
  const [readingSide, setReadingSide] = useState<Side | 'both'>('target');
  const displaySide = showBoth ? 'both' : readingSide;
  const readingAnchor = useRef<{ index: number; offset?: number; selector?: string }>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<{ id: string; position?: number }>();
  const editing = editor !== undefined;
  const activeEditor = useRef<string>(undefined);
  const holdPage = useRef(false);
  const { flush, queue, current } = autosave;
  const editorIndex = editor ? rows.findIndex(({ id }) => id === editor.id) : -1;
  const getItemKey = useCallback((index: number) => rows[index].id, [rows]);
  const rangeExtractor = useCallback((range: Range) => {
    const rendered = defaultRangeExtractor(range);
    return editorIndex < 0 || rendered.includes(editorIndex) ? rendered : [...rendered, editorIndex].sort((a, b) => a - b);
  }, [editorIndex]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 142,
    getItemKey,
    rangeExtractor,
    overscan: 5,
    onChange(instance) {
      if (holdPage.current || !instance.isScrolling) return;
      const offset = instance.scrollOffset ?? 0;
      const visible = instance.getVirtualItems().find((item) => item.end > offset + 2);
      const row = visible && rows[visible.index];
      if (row?.sourceText) useWorkspaceStore.getState().setPage(row.sourcePageStart);
    },
  });

  const closeEditor = useCallback(() => {
    if (activeEditor.current) void flush(activeEditor.current);
    activeEditor.current = undefined;
    setEditor(undefined);
  }, [flush]);

  useEffect(() => {
    const studio = sheet.current?.closest<HTMLElement>('.studio');
    const viewport = window.visualViewport;
    if (!editing || !studio || !viewport) return;
    const mobile = window.matchMedia('(max-width: 700px)');
    function fitKeyboard() {
      if (!studio || !viewport) return;
      const keyboardOpen = mobile.matches && viewport.scale === 1 && window.innerHeight - viewport.height > 100;
      studio.toggleAttribute('data-keyboard-open', keyboardOpen);
      studio.style.setProperty('--keyboard-viewport', `${viewport.height}px`);
    }
    fitKeyboard();
    viewport.addEventListener('resize', fitKeyboard);
    return () => {
      viewport.removeEventListener('resize', fitKeyboard);
      studio.removeAttribute('data-keyboard-open');
      studio.style.removeProperty('--keyboard-viewport');
    };
  }, [editing]);

  useEffect(() => {
    navigation.current = {
      jump(index, offset) {
        holdPage.current = true;
        virtualizer.scrollToIndex(index, { align: 'start' });
        if (offset !== undefined && scroller.current) scroller.current.scrollTop -= offset;
      },
      closeEditor,
      rowOffset(id) {
        const item = virtualizer.getVirtualItems().find(({ key }) => key === id);
        return item ? Math.max(0, item.start - (scroller.current?.scrollTop ?? 0)) : undefined;
      },
      revealMatch(side) {
        if (!showBoth && readingSide !== 'both' && readingSide !== side && window.matchMedia('(max-width: 700px)').matches) {
          const active = useWorkspaceStore.getState().activeParagraphId;
          const index = rows.findIndex(({ id }) => id === active);
          if (index >= 0) readingAnchor.current = { index, selector: '.search-active' };
          setReadingSide(side);
          return;
        }
        const viewport = scroller.current;
        const match = viewport?.querySelector('.search-active');
        if (!viewport || !match) return;
        const bounds = viewport.getBoundingClientRect();
        const hit = match.getBoundingClientRect();
        if (hit.top < bounds.top || hit.bottom > bounds.bottom) viewport.scrollTop += hit.top - bounds.top - bounds.height / 3;
      },
    };
    return () => { navigation.current = null; };
  }, [navigation, virtualizer, closeEditor, rows, readingSide, showBoth]);

  useLayoutEffect(() => {
    if (readingAnchor.current === null) return;
    const { index, offset, selector } = readingAnchor.current;
    readingAnchor.current = null;
    holdPage.current = true;
    virtualizer.scrollToIndex(index, { align: 'start' });
    const frame = requestAnimationFrame(() => {
      const viewport = scroller.current;
      if (!viewport) return;
      const row = viewport.querySelector(`[data-index="${index}"]`);
      if (!row) return;
      const match = selector && [...row.querySelectorAll(selector)].find((element) => element.getClientRects().length);
      const bounds = viewport.getBoundingClientRect();
      viewport.scrollTop += (match || row).getBoundingClientRect().top - bounds.top - (match ? bounds.height / 3 : offset ?? 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [displaySide, virtualizer]);

  useEffect(() => () => {
    if (activeEditor.current) void flush(activeEditor.current);
  }, [flush]);

  const activate = useCallback((id: string, position?: number) => {
    const previous = activeEditor.current;
    if (previous && previous !== id) void flush(previous);
    activeEditor.current = id;
    setEditor({ id, position });
  }, [flush]);

  function drag(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const rect = scroller.current?.getBoundingClientRect();
    const width = scroller.current?.clientWidth;
    if (rect && width) setDraftRatio({ value: Math.round(Math.max(35, Math.min(65, (event.clientX - rect.left) / width * 100))), base: columnRatio });
  }

  function commitRatio(value: number) {
    if (value === columnRatio) { setDraftRatio(undefined); return; }
    const draft = { value, base: columnRatio };
    setDraftRatio(draft);
    void saveRatio(value).then((saved) => { if (!saved) setDraftRatio((current) => current === draft ? undefined : current); });
  }

  const releasePage = () => { holdPage.current = false; };

  return <div className="workspace-sheet" data-reading-side={displaySide} ref={sheet} style={{ '--column-ratio': `${ratio}%` } as CSSProperties}>
    <div className="mobile-reading editorial-bar" role="group" aria-label="Reading view">
      {([['source', 'English'], ['target', 'Persian'], ['both', 'Both']] as const).map(([side, label]) =>
        <button className="button" key={side} aria-pressed={displaySide === side} disabled={showBoth && side !== 'both'} onClick={() => {
          if (displaySide === side) return;
          const offset = scroller.current?.scrollTop ?? 0;
           const { activeParagraphId, activeSentenceId } = useWorkspaceStore.getState();
           const activeIndex = activeSentenceId ? rows.findIndex(({ id }) => id === activeParagraphId) : -1;
           const item = virtualizer.getVirtualItems().find((candidate) => candidate.end > offset + 2);
           readingAnchor.current = activeIndex >= 0 ? { index: activeIndex, selector: side === 'both' ? '.sentence-selected' : `[data-text-side="${side}"] .sentence-selected` }
             : item ? { index: item.index, offset: item.start - offset } : null;
          navigation.current?.closeEditor();
          setReadingSide(side);
        }}>{label}</button>)}
    </div>
    <div className="pane-labels">
      <div className="source-label"><span className="language-label"><span className="lang-chip">EN</span>English source</span><span className="mobile-label">{displaySide === 'target' ? 'Persian draft' : displaySide === 'source' ? 'English source' : 'English + Persian'}</span></div>
      <div className="target-label"><span className="lang-chip">FA</span><span>Persian draft</span></div>
      <div role="separator" aria-label="English column width" aria-orientation="vertical" aria-valuemin={35} aria-valuemax={65}
        aria-valuenow={ratio} className="column-splitter" tabIndex={0}
         onPointerDown={(event) => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={drag}
         onPointerUp={() => commitRatio(ratio)} onPointerCancel={() => setDraftRatio(undefined)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
           commitRatio(Math.max(35, Math.min(65, ratio + (event.key === 'ArrowLeft' ? -2 : 2))));
        }}><span /></div>
    </div>
    <div className="paragraph-scroll" ref={scroller} tabIndex={0} aria-label="Bilingual paragraphs"
      onWheel={releasePage} onKeyDown={releasePage} onPointerDown={releasePage} onTouchMove={releasePage}>
      <div className="paragraph-spacer" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => <div className="virtual-row" key={item.key} data-index={item.index}
          ref={virtualizer.measureElement} style={{ transform: `translateY(${item.start}px)` }}>
          <ParagraphRow row={rows[item.index]} editing={editor?.id === item.key} initialPosition={editor?.id === item.key ? editor?.position : undefined}
            activate={activate} toolbar={toolbar.current} closeEditor={closeEditor} queue={queue} current={current} />
        </div>)}
      </div>
    </div>
    <div className="editing-dock" ref={toolbar} />
  </div>;
}
