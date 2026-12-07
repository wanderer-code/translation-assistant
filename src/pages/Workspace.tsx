import { ArrowLeftRight, BookOpen, ChevronRight, FileText, Focus, MoreHorizontal, PanelRight, Save, Search, SlidersHorizontal, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ControlTooltip } from '@/components/ui/tooltip';
import { PageIndicatorJump } from '@/components/workspace/PageIndicatorJump';
import { VirtualizedParagraphList, type ListNavigation } from '@/components/workspace/VirtualizedParagraphList';
import { useAutosave } from '@/components/workspace/useAutosave';
import { AlignmentRepairBar } from '@/components/workspace/AlignmentRepairBar';
import { EditorialFilterBar, defaultFilter } from '@/components/workspace/EditorialFilterBar';
import { DualSearchBar } from '@/components/workspace/DualSearchBar';
import { SnapshotManagerModal } from '@/components/workspace/SnapshotManagerModal';
import { CommentsPanel } from '@/components/workspace/CommentsPanel';
import { UnifiedSelectionBubbleMenu } from '@/components/workspace/UnifiedSelectionBubbleMenu';
import { VirastarModal } from '@/components/workspace/VirastarModal';
import { EnrichmentSetupModal } from '@/components/workspace/EnrichmentModals';
import { SuggestionsInspector } from '@/components/workspace/SuggestionsInspector';
import { GlossaryPanel } from '@/components/workspace/GlossaryPanel';
import { SmartContextualPopover, type LookupRequest } from '@/components/workspace/SmartContextualPopover';
import { ScratchpadPanel } from '@/components/workspace/ScratchpadPanel';
import { EditorialContext, type EditorialContextValue, type SearchMatch } from '@/components/workspace/editorialContext';
import { db } from '@/db/database';
import { addComment, changeChapter, changeHighlight, editComment, formatDraftSelection, repairChapter, restoreChapterChange, saveSnapshot, setParagraphStatus, statusLabels, type ChapterChange, type TextAnchor } from '@/db/editorial';
import { targetCommentOffsets, targetHighlights } from '@/engines/annotationOffsets';
import { getBook, getChapter, listParagraphs, storageError } from '@/db/repository';
import { useLocalQuery } from '@/db/useLocalQuery';
import { useWorkspaceStore } from '@/store/workspace';
import type { AnnotationHighlight, Book, Chapter, EditorialComment, GlossaryEntry, HighlightColor, ParagraphPair, UserPreferences, VersionSnapshot, VirastarConfig } from '@/types/schema';
import { type Side } from '@/engines/alignmentRepair';
import { applyVirastarToTipTap, defaultVirastar } from '@/engines/virastar';
import { formatRichText, persianSchema, readRichText, richRanges, type InlineFormat } from '@/engines/richText';
import { updateTarget } from '@/engines/segmentation';
import { findText } from '@/engines/search';
import { glossaryMatcher, missingTerms, saveGlossary, type GlossaryDraft } from '@/engines/glossary';
import { normalizeEnglish, StaticJsonEnrichmentProvider } from '@/engines/enrichment/provider';
import { applySuggestion } from '@/engines/enrichment/applySuggestion';
import { ExportModal } from '@/components/ExportModal';
import { ReadingSettings } from '@/components/ReadingSettings';
import { ShortcutsModal } from '@/components/workspace/ShortcutsModal';
import { defaultPreferences, savePreferences } from '@/db/preferences';

const provider = new StaticJsonEnrichmentProvider();
const VisualPdfPeekDrawer = lazy(async () => ({ default: (await import('@/components/workspace/VisualPdfPeekDrawer')).VisualPdfPeekDrawer }));
const inspectorViews = { suggestions: 'Suggestions', comments: 'Comments', glossary: 'Glossary', scratchpad: 'Notes' } as const;
type InspectorView = keyof typeof inspectorViews;

export function WorkspacePage() {
  const { bookId, chapterId } = useParams();
  const result = useLocalQuery(async () => {
    if (!bookId || !chapterId) return null;
    const [book, chapter, rows, highlights, comments, snapshots, preferences, glossary] = await Promise.all([
      getBook(bookId), getChapter(chapterId), listParagraphs(chapterId), db.highlights.where('chapterId').equals(chapterId).toArray(),
      db.comments.where('chapterId').equals(chapterId).toArray(), db.snapshots.where('chapterId').equals(chapterId).reverse().sortBy('createdAt'), db.preferences.get('default'),
      db.glossary.where('bookId').equals(bookId).toArray(),
    ]);
    if (!book || !chapter || chapter.bookId !== book.id) return null;
    return { book, chapter, rows, highlights, comments, snapshots, preferences, glossary };
  }, [bookId, chapterId]);

  if (result?.error) return <main className="route-loading"><p className="notice error" role="alert">{storageError(result.error, 'open this chapter')}</p><button className="button" onClick={() => window.location.reload()}>Retry</button></main>;
  if (result?.data === null) return <main className="route-loading"><h1>Chapter unavailable</h1><Link className="button" to="/">Back to library</Link></main>;
  if (!result?.data || result.data.chapter.id !== chapterId) return <p className="route-loading" role="status">Opening chapter…</p>;
  return <ChapterWorkspace key={result.data.chapter.id} {...result.data} />;
}

function groupByRow<T>(items: T[], rowId: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = rowId(item);
    const group = groups.get(id) ?? [];
    group.push(item);
    groups.set(id, group);
  }
  return groups;
}

function ChapterWorkspace({ book, chapter, rows, highlights, comments, snapshots, preferences, glossary }: {
  book: Book; chapter: Chapter; rows: ParagraphPair[];
  highlights: AnnotationHighlight[]; comments: EditorialComment[];
  snapshots: VersionSnapshot[]; preferences?: UserPreferences; glossary: GlossaryEntry[];
}) {
  const navigation = useRef<ListNavigation>(null);
  const autosave = useAutosave();
  const { acknowledge } = autosave;
  const firstPage = useRef(rows.find(({ sourceText }) => sourceText)?.sourcePageStart ?? 1);
  const [jumpNotice, setJumpNotice] = useState('');
  const [params] = useSearchParams();
  const resume = useRef(params.has('resume'));
  const positionKey = `bayan-studio:position:${chapter.id}`;
  const [zen, setZen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const setupTrigger = useRef<HTMLElement>(null);
  const [approval, setApproval] = useState<ChapterChange | null>(null);
  function openSetup() {
    setupTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSetupOpen(true);
  }
  const [dismissedMismatch, setDismissedMismatch] = useState(false);
  const mismatch = rows.some((row) => !row.sourceText || !row.originalDraftPlainText);
  const activeId = useWorkspaceStore((state) => state.activeParagraphId);
  const activeSentenceId = useWorkspaceStore((state) => state.activeSentenceId);
  const activeRow = rows.find(({ id }) => id === activeId);
  const activeLink = activeRow?.sentenceLinks.find(({ targetIds }) => !!activeSentenceId && targetIds.includes(activeSentenceId));
  const sourceSentence = activeRow?.sourceSentences.find(({ id }) => id === (activeLink?.sourceIds[0] ?? activeSentenceId));
  const suggestionLink = activeRow?.sentenceLinks.find(({ sourceIds }) => !!sourceSentence && sourceIds.includes(sourceSentence.id));
  const suggestionTargets = activeRow?.targetSentences.filter(({ id }) => suggestionLink?.targetIds.includes(id)) ?? [];
  const pdfPage = useWorkspaceStore((state) => state.currentPdfPage);
  const [panel, setPanel] = useState<InspectorView | 'pdf' | null>(null);
  const lastInspector = useRef<InspectorView>('suggestions');
  const inspectorButton = useRef<HTMLButtonElement>(null);
  const pdfButton = useRef<HTMLButtonElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const inspectorClose = useRef<HTMLButtonElement>(null);
  const progress = useRef<HTMLDetailsElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const moreButton = useRef<HTMLElement>(null);
  const shortcutFocus = useRef<HTMLElement | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  function openShortcuts() {
    shortcutFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setShortcutsOpen(true);
  }
  const zenButton = useRef<HTMLButtonElement>(null);
  const [lookup, setLookup] = useState<LookupRequest | null>(null);
  const [glossaryError, setGlossaryError] = useState('');
  const packCount = useLocalQuery(async () => (await db.enrichmentPacks.get(chapter.id))?.pack.sentences.length ?? 0, [chapter.id]);
  const suggestion = useLocalQuery(async () => sourceSentence ? {
    id: sourceSentence.id, text: sourceSentence.text,
    entry: await provider.getSentenceSuggestions(chapter.id, sourceSentence.id, normalizeEnglish(sourceSentence.text)),
  } : null, [chapter.id, sourceSentence?.id, sourceSentence?.text]);
  const lookupResult = useLocalQuery(async () => lookup?.term.trim() ? {
    term: lookup.term, collocations: await provider.lookupCollocations(chapter.id, lookup.term), words: await provider.lookupWord(chapter.id, lookup.term),
  } : null, [chapter.id, lookup?.term]);
  const [repair, setRepair] = useState(false);
  const [structureOpen, setStructureOpen] = useState(false);
  const [selection, setSelection] = useState<EditorialContextValue['selectedSentences']>(null);
  const [caret, setCaret] = useState<TextAnchor | null>(null);
  const [filters, setFilters] = useState(defaultFilter);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);
  const searchInput = useRef<HTMLInputElement>(null);
  const [diff, setDiff] = useState(false);
  const [baselineId, setBaselineId] = useState('original');
  const [commentAnchor, setCommentAnchor] = useState<TextAnchor | null>(null);
  const [activeComment, setActiveComment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [history, setHistory] = useState<{ undo: ChapterChange[]; redo: ChapterChange[] }>({ undo: [], redo: [] });
  const historyRef = useRef(history);
  const editor = useRef<{ rowId: string; editor: Editor } | null>(null);
  const virastar = preferences?.virastar ?? defaultVirastar;
  const [virastarPlan, setVirastarPlan] = useState<{ before: ParagraphPair; after: ParagraphPair }[]>([]);
  const highlightRows = useMemo(() => groupByRow(highlights, (item) => item.paragraphId), [highlights]);
  const commentRows = useMemo(() => groupByRow(comments, (item) => item.paragraphId), [comments]);
  const matchGlossary = useMemo(() => glossaryMatcher(glossary), [glossary]);
  const glossaryMatches = useMemo(() => new Map(rows.map((row) => [row.id, matchGlossary(row.sourceText)])), [rows, matchGlossary]);
  const glossaryWarnings = useMemo(() => new Map(rows.flatMap((row) => {
    const matches = glossaryMatches.get(row.id);
    const missing = matches?.length ? missingTerms(matches, row.targetPlainText) : [];
    return missing.length ? [[row.id, missing] as const] : [];
  })), [rows, glossaryMatches]);
  const visible = useMemo(() => rows.filter((row) => (filters.status === 'all' || filters.status === row.status) &&
    (!filters.highlights || highlightRows.has(row.id)) && (!filters.comments || commentRows.get(row.id)?.some((item) => !item.resolved)) &&
    (!filters.glossary || glossaryWarnings.has(row.id))), [rows, filters, highlightRows, commentRows, glossaryWarnings]);
  const pendingJump = useRef<string | null>(null);

  useEffect(() => {
    function dismissMore(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element) || target.closest('[role="dialog"], .dialog-overlay')) return;
      for (const disclosure of [more.current, progress.current]) {
        if (!disclosure?.contains(target)) disclosure?.removeAttribute('open');
      }
    }
    document.addEventListener('pointerdown', dismissMore);
    return () => document.removeEventListener('pointerdown', dismissMore);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    let cancelled = false;
    let timer: number;
    const found: SearchMatch[] = [];
    let index = 0;
    function scan() {
      const start = performance.now();
      while (index < visible.length && performance.now() - start < 8) {
        const row = visible[index++];
        for (const [side, text] of [['source', row.sourceText], ['target', row.targetPlainText]] as const) {
          for (const match of findText(text, query, side === 'target')) found.push({ rowId: row.id, side, ...match });
        }
      }
      if (cancelled) return;
      if (index < visible.length) timer = window.setTimeout(scan, 0);
      else setMatches(found);
    }
    timer = window.setTimeout(scan, 60);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, searchOpen, visible]);

  const activeMatchIndex = matches.length ? Math.min(matchIndex, matches.length - 1) : 0;
  const searchRows = useMemo(() => groupByRow(matches.map((item, index) => ({ ...item, active: activeMatchIndex === index })), (item) => item.rowId), [matches, activeMatchIndex]);
  const registerEditor = useCallback((rowId: string, value: Editor | null) => {
    if (value) editor.current = { rowId, editor: value };
    else if (editor.current?.rowId === rowId) editor.current = null;
  }, []);

  useEffect(() => {
    const store = useWorkspaceStore.getState();
    store.reset();
    store.setPage(firstPage.current);
    if (resume.current) {
      try { pendingJump.current = localStorage.getItem(positionKey); } catch { /* Reading position is optional. */ }
    }
    return store.reset;
  }, [positionKey]);

  useEffect(() => useWorkspaceStore.subscribe((state, previous) => {
    if (!state.activeParagraphId || state.activeParagraphId === previous.activeParagraphId) return;
    try { localStorage.setItem(positionKey, state.activeParagraphId); } catch { /* Reading position is optional. */ }
  }), [positionKey]);

  useEffect(() => { acknowledge(rows); }, [acknowledge, rows]);

  useEffect(() => {
    const index = visible.findIndex(({ id }) => id === pendingJump.current);
    if (index >= 0) {
      pendingJump.current = null;
      navigation.current?.jump(index);
      const row = visible[index];
      const store = useWorkspaceStore.getState();
      if (store.activeParagraphId !== row.id) {
        store.select(row.id, null);
        if (row.sourceText) store.setPage(row.sourcePageStart);
      }
    }
  }, [visible]);

  function reveal(row: ParagraphPair) {
    const index = visible.findIndex(({ id }) => id === row.id);
    if (index < 0) { pendingJump.current = row.id; setFilters(defaultFilter); }
    else navigation.current?.jump(index);
    useWorkspaceStore.getState().select(row.id, null);
  }

  function revealId(id: string) {
    const row = rows.find((item) => item.id === id);
    if (!row) return;
    reveal(row);
    if (row.sourceText) useWorkspaceStore.getState().setPage(row.sourcePageStart);
  }

  function moveMatch(delta: number) {
    if (!matches.length) return;
    const index = (activeMatchIndex + delta + matches.length) % matches.length;
    setMatchIndex(index);
    revealId(matches[index].rowId);
    window.requestAnimationFrame(() => navigation.current?.revealMatch(matches[index].side));
  }

  function closeSearch() { setSearchOpen(false); setMatches([]); setQuery(''); setMatchIndex(0); }
  function openSearch() { setZen(false); setSearchOpen(true); if (diff) setDiff(false); window.requestAnimationFrame(() => searchInput.current?.focus()); }

  async function execute(action: () => Promise<unknown>, closeEditor = true) {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      if (closeEditor) navigation.current?.closeEditor();
      await autosave.settle();
      await action();
      return true;
    } catch (err) {
      setError(err instanceof Error && err.name === 'Error' ? err.message : storageError(err, 'save this change'));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function remember(change: ChapterChange) {
    if (Object.values(change).some((delta) => delta.before.length || delta.after.length)) {
      historyRef.current = { undo: [...historyRef.current.undo, change].slice(-20), redo: [] };
      setHistory(historyRef.current);
    }
  }

  function moveHistory(reverse: boolean) {
    void execute(async () => {
      const { undo, redo } = historyRef.current;
      const entry = (reverse ? undo : redo).at(-1);
      if (!entry) return;
      await restoreChapterChange(chapter.id, entry, reverse);
      if (entry === approval) setApproval(null);
      historyRef.current = reverse ? { undo: undo.slice(0, -1), redo: [...redo, entry] }
        : { undo: [...undo, entry], redo: redo.slice(0, -1) };
      setHistory(historyRef.current);
      setSelection(null);
      setCaret(null);
    });
  }

  function approveNext(id: string) {
    const offset = navigation.current?.rowOffset(id);
    void execute(async () => {
      const change = await changeChapter(chapter.id, (records) => ({ ...records, rows: records.rows.map((row) => row.id === id && row.status !== 'approved'
        ? { ...row, status: 'approved' } : row) }));
      if (!change.rows.after.length) return;
      remember(change);
      setApproval(change);
      const current = rows.find(({ id: rowId }) => rowId === id);
      const next = rows.find((row) => current && row.orderIndex > current.orderIndex && row.status !== 'approved');
      if (!next) return;
      const index = visible.findIndex(({ id }) => id === next.id);
      if (index < 0 || filters.status !== 'all') { pendingJump.current = next.id; setFilters(defaultFilter); }
      else navigation.current?.jump(index, offset);
      const store = useWorkspaceStore.getState();
      store.select(next.id, null);
      if (next.sourceText) store.setPage(next.sourcePageStart);
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-paragraph-id="${CSS.escape(next.id)}"] .approve-next`)?.focus({ preventScroll: true }));
    });
  }

  function toggleSentence(rowId: string, side: Side, id: string) {
    setSelection((old) => {
      const state = old?.rowId === rowId ? old : { rowId, source: [], target: [] };
      return { ...state, [side]: state[side].includes(id) ? state[side].filter((item) => item !== id) : [...state[side], id] };
    });
  }

  function toggleRepair() {
    navigation.current?.closeEditor();
    setRepair(!repair);
    if (!repair) setDiff(false);
    setSelection(null);
    setCaret(null);
  }

  function toggleDiff() {
    navigation.current?.closeEditor();
    setDiff(!diff);
    if (!diff) { setRepair(false); closeSearch(); }
  }

  function showComments(rowId: string) {
    useWorkspaceStore.getState().select(rowId, null);
    openPanel('comments');
    window.requestAnimationFrame(() => inspectorClose.current?.focus());
  }

  function openPanel(next: NonNullable<typeof panel>) {
    setLookup(null);
    setCommentAnchor(null);
    setActiveComment(null);
    if (next === 'glossary') setGlossaryError('');
    if (next !== 'pdf') lastInspector.current = next;
    setPanel(next);
  }

  function closePanel() {
    setPanel(null);
    setCommentAnchor(null);
    setActiveComment(null);
    (panel === 'pdf' ? pdfButton : inspectorButton).current?.focus();
  }

  function openLookup(request: LookupRequest) {
    setGlossaryError('');
    setLookup({ ...request, term: request.term.trim() });
  }

  async function saveTerm(draft: GlossaryDraft, id?: string) {
    setGlossaryError('');
    try { await saveGlossary(book.id, draft, id); return true; }
    catch (error) {
      setGlossaryError(error instanceof Error && error.name === 'Error' ? error.message : storageError(error, 'save the glossary term'));
      return false;
    }
  }

  function insertSuggestion(translation: string, targetId?: string) {
    if (!activeRow || !sourceSentence || repair || diff) return Promise.resolve(false);
    const target = suggestionTargets.find(({ id }) => id === targetId);
    return execute(async () => { remember(await applySuggestion(chapter.id, activeRow.id, sourceSentence, target, translation)); });
  }

  function highlightSelection(anchor: TextAnchor, color: HighlightColor | null, id?: string) {
    const live = editor.current;
    if (anchor.side === 'target' && live?.rowId === anchor.rowId) {
      const { state, view } = live.editor;
      const type = state.schema.marks.highlight;
      const transaction = state.tr;
      const anchorId = id ?? crypto.randomUUID();
      if (id) state.doc.descendants((node, pos) => {
        const mark = node.marks.find((item) => item.type === type && item.attrs.highlightId === id);
        if (!mark) return;
        transaction.removeMark(pos, pos + node.nodeSize, mark);
        if (color) transaction.addMark(pos, pos + node.nodeSize, type.create({ highlightId: id, color }));
      });
      if (color && !id) for (const range of richRanges(state.doc, anchor.from, anchor.to)) {
        transaction.addMark(range.from, range.to, type.create({ highlightId: anchorId, color }));
      }
      view.dispatch(transaction);
      return;
    }
    void execute(async () => { remember(await changeHighlight(chapter.id, anchor, color, id)); });
  }

  function formatSelection(anchor: TextAnchor, format: InlineFormat) {
    const live = editor.current;
    if (live?.rowId === anchor.rowId && !live.editor.isDestroyed) {
      const transaction = live.editor.state.tr;
      formatRichText(transaction, anchor.from, anchor.to, format);
      live.editor.view.dispatch(transaction);
      return;
    }
    void execute(async () => { remember(await formatDraftSelection(chapter.id, anchor, format)); });
  }

  async function previewVirastar() {
    let plan: typeof virastarPlan = [];
    const success = await execute(async () => {
      const pending = await listParagraphs(chapter.id);
      for (let index = 0; index < pending.length;) {
        const start = performance.now();
        do {
          const before = pending[index++];
          const transaction = applyVirastarToTipTap(EditorState.create({ doc: persianSchema.nodeFromJSON(before.targetDoc) }), virastar);
          if (transaction.docChanged) plan.push({ before, after: { ...before, ...updateTarget(before, transaction.doc.toJSON()) } });
        } while (index < pending.length && performance.now() - start < 8);
        if (index < pending.length) await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      setVirastarPlan(plan);
    });
    if (!success) plan = [];
    return success ? plan.length : undefined;
  }

  function applyChapterVirastar() {
    void execute(async () => {
      const byId = new Map(virastarPlan.map((item) => [item.before.id, item]));
      const change = await changeChapter(chapter.id, (records) => {
        const unchangedHighlights = records.highlights.filter((item) => item.side !== 'target' || !byId.has(item.paragraphId));
        const updatedComments = new Map<string, EditorialComment>();
        const rows = records.rows.map((row) => {
          const item = byId.get(row.id);
          if (!item) return row;
          if (JSON.stringify(row) !== JSON.stringify(item.before)) throw new Error('The draft changed. Preview Virastar again.');
          unchangedHighlights.push(...targetHighlights(item.after, records.highlights));
          for (const comment of targetCommentOffsets(item.after, records.comments.filter(({ paragraphId }) => paragraphId === row.id))) updatedComments.set(comment.id, comment);
          byId.delete(row.id);
          return item.after;
        });
        if (byId.size) throw new Error('The chapter changed. Preview Virastar again.');
        return { ...records, rows, highlights: unchangedHighlights, comments: records.comments.map((comment) => updatedComments.get(comment.id) ?? comment) };
      });
      remember(change);
      setFeedback(`Virastar updated ${virastarPlan.length} paragraphs.`);
    });
  }

  function runParagraphVirastar() {
    const live = editor.current;
    if (live && !live.editor.isDestroyed) {
      const transaction = applyVirastarToTipTap(live.editor.state, virastar);
      if (transaction.docChanged) live.editor.view.dispatch(transaction);
      setFeedback(transaction.docChanged ? 'Virastar updated the Persian paragraph.' : 'No Virastar changes needed.');
      return;
    }
    if (!activeRow) return;
    void execute(async () => {
      const change = await changeChapter(chapter.id, (records) => {
        const row = records.rows.find(({ id }) => id === activeRow.id);
        if (!row) return records;
        const transaction = applyVirastarToTipTap(EditorState.create({ doc: persianSchema.nodeFromJSON(row.targetDoc) }), virastar);
        const next = { ...row, ...updateTarget(row, transaction.doc.toJSON()) };
        return { ...records, rows: records.rows.map((item) => item === row ? next : item), comments: targetCommentOffsets(next, records.comments), highlights: [
          ...records.highlights.filter((item) => item.paragraphId !== row.id || item.side !== 'target'), ...targetHighlights(next, records.highlights),
        ] };
      });
      remember(change);
      setFeedback(change.rows.after.length ? 'Virastar updated the Persian paragraph.' : 'No Virastar changes needed.');
    });
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector('[role="dialog"]')) return;
      const key = event.key.toLowerCase();
      if (key === 'escape') {
        if (lookup || document.querySelector('.selection-bubble')) return;
        if (zen) { setZen(false); zenButton.current?.focus({ preventScroll: true }); }
        else if (more.current?.open) { more.current.open = false; moreButton.current?.focus(); }
        else if (progress.current?.open) { progress.current.open = false; progress.current.querySelector('summary')?.focus(); }
        else if (searchOpen) { closeSearch(); searchButton.current?.focus(); }
        else if (repair) { toggleRepair(); moreButton.current?.focus(); }
        else if (panel) closePanel();
        else if (filtersOpen) setFiltersOpen(false);
        return;
      }
      const inField = event.target instanceof Element && !!event.target.closest('[contenteditable], input, textarea, select');
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !inField && (key === 'arrowup' || key === 'arrowdown')) {
        event.preventDefault();
        const index = visible.findIndex(({ id }) => id === activeId);
        const row = visible[index < 0 ? 0 : index + (key === 'arrowup' ? -1 : 1)];
        if (row) { navigation.current?.closeEditor(); revealId(row.id); }
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (key === '/' && !event.shiftKey) { event.preventDefault(); openShortcuts(); }
      if (key === 'enter' && !event.shiftKey && !event.repeat && !busy && !repair && !diff && activeRow && activeRow.status !== 'approved') {
        event.preventDefault(); approveNext(activeRow.id);
      }
      if (key === 'f' && !event.shiftKey) { event.preventDefault(); openSearch(); }
      if (key === 'f' && event.shiftKey) { event.preventDefault(); setZen(!zen); }
      if (key === 'd' && !event.shiftKey) { event.preventDefault(); setZen(false); toggleDiff(); }
      if (key === 'p' && event.shiftKey) { event.preventDefault(); setZen(false); if (panel === 'pdf' && !zen) closePanel(); else openPanel('pdf'); }
      if (key === 'v' && event.shiftKey && !busy && !diff && !repair && !(event.target instanceof Element && event.target.closest('input, textarea'))) {
        event.preventDefault(); runParagraphVirastar();
      }
      if (key === 'z' && !(event.target instanceof Element && event.target.closest('[contenteditable], input, textarea'))) {
        const entries = event.shiftKey ? history.redo : history.undo;
        if (entries.length) { event.preventDefault(); moveHistory(!event.shiftKey); }
      }
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  });

  function jump(page: number) {
    let nearest = -1;
    let distance = Infinity;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (!row.sourceText) continue;
      const gap = Math.max(row.sourcePageStart - page, page - row.sourcePageEnd, 0);
      if (gap < distance || (gap === distance && row.sourcePageStart > page && rows[nearest].sourcePageEnd < page)) {
        distance = gap;
        nearest = index;
        if (gap === 0) break;
      }
    }
    const store = useWorkspaceStore.getState();
    store.setPage(page);
    if (nearest === -1) { setJumpNotice(`PDF page ${page} · No extracted text`); return; }
    const row = rows[nearest];
    reveal(row);
    const nearestPage = Math.max(row.sourcePageStart, Math.min(page, row.sourcePageEnd));
    setJumpNotice(distance ? `PDF page ${page} · Nearest text on page ${nearestPage}` : '');
  }

  const baseline = diff ? snapshots.find(({ id }) => id === baselineId)?.paragraphPlainTexts ?? 'original' : null;
  const selectedSuggestion = suggestion?.data?.id === sourceSentence?.id && suggestion?.data?.text === sourceSentence?.text ? suggestion?.data?.entry : undefined;
  const matchingLookup = lookupResult?.data?.term === lookup?.term ? lookupResult?.data : null;
  const activeGlossary = [...new Map((glossaryMatches.get(activeId ?? '') ?? []).map(({ entry }) => [entry.id, entry])).values()];
  const lookupGlossary = lookup?.missing ?? (lookup ? [...new Map([
    ...matchGlossary(lookup.term),
    ...glossary.filter((entry) => findText(normalizeEnglish(entry.sourceTerm), normalizeEnglish(lookup.term), false)
      .some(({ from, to }) => !/[\p{L}\p{N}]/u.test(entry.normalizedSourceTerm[from - 1] ?? '') && !/[\p{L}\p{N}]/u.test(entry.normalizedSourceTerm[to] ?? '')))
      .map((entry) => ({ entry })),
  ].map(({ entry }) => [entry.id, entry])).values()] : []);
  const filterChips = [
    { label: filters.status === 'all' ? '' : statusLabels[filters.status], clear: { status: 'all' } as const },
    { label: filters.comments ? 'Unresolved comments' : '', clear: { comments: false } },
    { label: filters.highlights ? 'Highlights' : '', clear: { highlights: false } },
    { label: filters.glossary ? 'Glossary warnings' : '', clear: { glossary: false } },
  ].filter(({ label }) => label);
  const updateFilters = (value: typeof filters) => { navigation.current?.closeEditor(); setFilters(value); };
  const inspectorOpen = panel !== null && panel !== 'pdf';
  const chapterHistory = !!(history.undo.length || history.redo.length) && <>
    <button className="button" disabled={busy || !history.undo.length} onClick={() => moveHistory(true)}>Undo chapter change</button>
    <button className="button" disabled={busy || !history.redo.length} onClick={() => moveHistory(false)}>Redo chapter change</button>
  </>;
  const reading = preferences ?? defaultPreferences;
  const readingStyle = { '--reading-size': `${reading.fontSizePx}px`, '--reading-leading': reading.lineHeight } as CSSProperties;
  return <EditorialContext.Provider value={{ repair, selectedSentences: selection, toggleSentence, highlights: highlightRows, comments: commentRows,
    activeComment, search: searchRows, baseline, showComments, registerEditor, glossaryMatches, glossaryWarnings, openLookup, approveNext,
    setStatus: (id, status) => { void execute(() => setParagraphStatus(id, status), false); } }}><main className="studio" id="main" data-zen={zen} data-active-pair={!!activeRow} style={readingStyle}>
    <div className="studio-body">
    <header className="studio-heading">
      <div className="studio-title"><div>
      <nav className="breadcrumb" aria-label="Chapter breadcrumb"><ControlTooltip label="Library"><Link to="/" className="studio-home" aria-label="Library"><BookOpen size={18} /></Link></ControlTooltip>
        <ChevronRight size={14} aria-hidden="true" /><Link to={`/book/${book.id}`} title={book.title}>{book.title}</Link>
      </nav>
      <h1>{chapter.title}</h1></div></div>
      <span className="save-state" data-error={!!autosave.error} role="status"><Save size={14} aria-hidden="true" /> {autosave.error ? 'Save failed' : autosave.dirty ? 'Saving…' : 'Saved locally'}</span>
    </header>
       <div className="editorial-bar workspace-toolbar" role="group" aria-label="Workspace tools">
         <ControlTooltip label="Search"><button ref={searchButton} className="button" aria-label="Search" aria-expanded={searchOpen} onClick={searchOpen ? closeSearch : openSearch}><Search size={16} aria-hidden="true" /><span>Search</span></button></ControlTooltip>
         <ControlTooltip label="Filters"><button className="button" aria-label={filterChips.length ? `Filters (${filterChips.length})` : 'Filters'} data-filtered={filterChips.length > 0} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={16} aria-hidden="true" /><span>Filters{filterChips.length > 0 && ` (${filterChips.length})`}</span></button></ControlTooltip>
         <ControlTooltip label="Compare"><button className="button" aria-label="Compare" aria-pressed={diff} onClick={toggleDiff}><ArrowLeftRight size={16} aria-hidden="true" /><span>Compare</span></button></ControlTooltip>
         <ControlTooltip label="Source PDF"><button ref={pdfButton} className="button" aria-label="Source PDF" aria-expanded={panel === 'pdf'} onClick={() => panel === 'pdf' ? closePanel() : openPanel('pdf')}><FileText size={16} aria-hidden="true" /><span>Source PDF</span></button></ControlTooltip>
         <ControlTooltip label="Inspector"><button ref={inspectorButton} className="button" aria-label="Inspector" aria-expanded={inspectorOpen} aria-controls="workspace-inspector" onClick={() => {
          if (inspectorOpen) closePanel();
          else { openPanel(lastInspector.current); window.requestAnimationFrame(() => inspectorClose.current?.focus()); }
         }}><PanelRight size={16} aria-hidden="true" /><span>Inspector</span></button></ControlTooltip>
        <details ref={more} className="workspace-disclosure">
           <ControlTooltip label="More"><summary ref={moreButton} className="button" aria-label="More"><MoreHorizontal size={18} aria-hidden="true" /><span>More</span></summary></ControlTooltip>
          <div className="workspace-flyout more-actions">
            <div role="group" aria-label="Chapter editing">
              <button className="button" aria-pressed={repair} onClick={() => { toggleRepair(); if (more.current) more.current.open = false; moreButton.current?.focus(); }}>Repair alignment</button>
              <SnapshotManagerModal snapshots={snapshots} busy={busy} save={(name, id) => execute(() => saveSnapshot(chapter.id, name, id))}
                remove={(id) => execute(() => db.snapshots.delete(id))} />
              {chapterHistory}
            </div>
            <div role="group" aria-label="Persian typography">
              <VirastarModal config={virastar} busy={busy} preview={previewVirastar} apply={applyChapterVirastar}
                 save={(virastar: VirastarConfig) => execute(() => savePreferences({ virastar }), false)} />
              <button className="button" disabled={busy || !activeRow || diff || repair} onMouseDown={(event) => event.preventDefault()}
                onClick={() => { if (more.current) more.current.open = false; moreButton.current?.focus(); void runParagraphVirastar(); }}>Fix typography in selected paragraph</button>
            </div>
             <div role="group" aria-label="Translation suggestions"><button className="button" onClick={openSetup}>Set up AI suggestions</button></div>
             <div role="group" aria-label="Chapter tools"><ExportModal chapter={chapter} settle={autosave.settle} />
               <ReadingSettings preferences={preferences} /><button className="button" onClick={openShortcuts}>Keyboard shortcuts</button></div>
          </div>
        </details>
         <div className="chapter-navigation">
         <ControlTooltip label={zen ? 'Exit Zen mode' : 'Zen mode'}><button ref={zenButton} className="icon-button zen-toggle" aria-label="Zen mode" aria-keyshortcuts="Control+Shift+F Meta+Shift+F" aria-pressed={zen} onClick={() => setZen(!zen)}><Focus size={17} /></button></ControlTooltip>
         <PageIndicatorJump total={chapter.totalPdfPages} jump={jump} />
         <details ref={progress} className="workspace-disclosure chapter-progress">
          <summary className="button"><span className="progress-graphic" aria-hidden="true">{Object.entries(chapter.statusCounts).map(([status, count]) =>
             <i key={status} data-status={status} style={{ flexGrow: count }} />)}</span><span className="progress-label">Progress</span><span className="progress-compact">{chapter.statusCounts.approved}/{rows.length} approved</span></summary>
          <div className="workspace-flyout editorial-progress" aria-label="Chapter progress">{Object.entries(statusLabels).map(([status, label]) =>
            <span key={status}>{label} <strong>{chapter.statusCounts[status as keyof Chapter['statusCounts']]}</strong></span>)}<p>{rows.length} paragraph pairs</p></div>
         </details>
         </div>
      </div>
       {filtersOpen && !zen && <EditorialFilterBar filters={filters} setFilters={updateFilters} count={visible.length} total={rows.length} />}
       {filterChips.length > 0 && !zen && <div className="editorial-bar filter-chips" aria-label="Active filters">{filterChips.map(({ label, clear }) =>
        <button key={label} className="button" aria-label={`Remove ${label} filter`} onClick={() => updateFilters({ ...filters, ...clear })}>{label}<X size={12} aria-hidden="true" /></button>)}
        {!filtersOpen && <span role="status">{visible.length} of {rows.length} paragraphs</span>}
      </div>}
      {repair && <AlignmentRepairBar key={activeId} row={activeRow} selection={selection?.rowId === activeId ? selection : null} caret={caret} busy={busy}
        exit={() => { toggleRepair(); moreButton.current?.focus(); }} history={chapterHistory} structureOpen={structureOpen} setStructureOpen={setStructureOpen}
        run={(command) => { void execute(async () => { remember(await repairChapter(chapter.id, command)); setSelection(null); setCaret(null); }); }} />}
      {diff && <div className="editorial-bar mode-tray"><label>Compare with <select className="editorial-input" aria-label="Comparison baseline" value={baseline === 'original' ? 'original' : baselineId} onChange={(event) => setBaselineId(event.target.value)}>
        <option value="original">Original Draft</option>{snapshots.map((snapshot) => <option key={snapshot.id} value={snapshot.id}>{snapshot.name}</option>)}
      </select></label><span className="diff-overlay diff-legend"><ins>Added</ins><del>Removed</del></span></div>}
       {searchOpen && !zen && <DualSearchBar input={searchInput} query={query} setQuery={(value) => { setQuery(value); setMatches([]); setMatchIndex(0); }}
        count={matches.length} active={activeMatchIndex} move={moveMatch} close={() => { closeSearch(); searchButton.current?.focus(); }} />}
       {feedback && <p className="workspace-notice editorial-feedback" role="status">{feedback} <button className="text-button" onClick={() => setFeedback('')}>Dismiss</button></p>}
       {approval === history.undo.at(-1) && <div className="approval-feedback" role="status">Paragraph approved <button className="text-button" disabled={busy} onClick={() => moveHistory(true)}>Undo approval</button><button className="icon-button" aria-label="Dismiss approval notice" onClick={() => setApproval(null)}><X size={14} /></button></div>}
      {error && <div className="notice error workspace-notice" role="alert">{error} <button className="text-button" onClick={() => setError('')}>Dismiss</button></div>}
      {autosave.error && <div className="notice error workspace-notice" role="alert">{autosave.error} <button className="button" onClick={autosave.flushAll}>Retry save</button></div>}
       {mismatch && !dismissedMismatch && !zen && <div className="notice workspace-notice" role="status">Paragraph counts differ. Unmatched rows have an empty counterpart. <button className="text-button" onClick={() => setDismissedMismatch(true)}>Dismiss</button></div>}
      {jumpNotice && <PageNotice message={jumpNotice} dismiss={() => setJumpNotice('')} />}
      <div className="editorial-workspace">
          {visible.length ? <VirtualizedParagraphList rows={visible} autosave={autosave} navigation={navigation} showBoth={repair || diff}
            columnRatio={Math.round(reading.columnRatio * 100)} saveRatio={async (ratio) => {
              try { await savePreferences({ columnRatio: ratio / 100 }); return true; }
              catch (issue) { setError(storageError(issue, 'save column width')); return false; }
            }} /> : <div className="blank-note"><p>{rows.length ? 'No paragraphs match these filters.' : 'This chapter has no paragraph pairs.'}</p>{!!rows.length && <button className="button" onClick={() => updateFilters(defaultFilter)}>Clear filters</button>}</div>}
         <aside id="workspace-inspector" className="workspace-inspector comments-panel" aria-labelledby="inspector-heading" hidden={!inspectorOpen || zen}>
           <div className="comments-heading"><h2 id="inspector-heading">Inspector</h2><ControlTooltip label="Close inspector"><button ref={inspectorClose} className="icon-button" aria-label="Close inspector" onClick={closePanel}><X size={16} /></button></ControlTooltip></div>
          <div className="editorial-bar inspector-switch" role="group" aria-label="Inspector views">
            {(Object.keys(inspectorViews) as InspectorView[]).map((view) => <button key={view} className="button" aria-pressed={panel === view} onClick={() => openPanel(view)}>{inspectorViews[view]}</button>)}
          </div>
        {panel === 'comments' && <CommentsPanel key={commentAnchor ? `${commentAnchor.rowId}:${commentAnchor.from}:${commentAnchor.to}` : 'paragraph'}
          rowId={commentAnchor?.rowId ?? activeId} anchor={commentAnchor} comments={comments} highlight={setActiveComment} jump={revealId} busy={busy}
          save={(id, body, anchor) => execute(async () => { await addComment(book.id, chapter.id, id, body, anchor); setCommentAnchor(null); })}
          change={(id, edit) => execute(() => editComment(chapter.id, id, edit))} />}
        {panel === 'suggestions' && <SuggestionsInspector key={sourceSentence?.id} sentence={sourceSentence} suggestions={selectedSuggestion}
          targets={suggestionTargets} error={suggestion?.error ? storageError(suggestion.error, 'read suggestions') : ''}
           blocked={busy || repair || diff} apply={insertSuggestion} importSuggestions={openSetup} />}
        {panel === 'glossary' && <GlossaryPanel entries={glossary} matches={activeGlossary} save={saveTerm} error={glossaryError} busy={busy}
          remove={(id) => execute(() => db.glossary.delete(id), false)} />}
        <ScratchpadPanel book={book} chapter={chapter} open={panel === 'scratchpad'} />
        </aside>
         {panel === 'pdf' && <Suspense fallback={<p className="comments-panel pdf-peek" role="status">Loading PDF viewer…</p>}>
           <VisualPdfPeekDrawer chapterId={chapter.id} page={pdfPage} close={closePanel} />
        </Suspense>}
       </div>
        <ShortcutsModal open={shortcutsOpen} setOpen={setShortcutsOpen} returnFocus={() => {
          const trigger = shortcutFocus.current;
          (trigger?.getClientRects().length && trigger !== document.body ? trigger : zen ? zenButton.current : moreButton.current)?.focus({ preventScroll: true });
        }} />
        <EnrichmentSetupModal chapterId={chapter.id} title={chapter.title} rows={rows} count={packCount?.data ?? 0} open={setupOpen} setOpen={setSetupOpen}
         returnFocus={() => { const trigger = setupTrigger.current; (trigger?.getClientRects().length ? trigger : moreButton.current)?.focus(); }} />
      <UnifiedSelectionBubbleMenu getEditor={() => editor.current} disabled={repair || busy} setCaret={(anchor) => {
        setCaret(anchor);
        if (repair && anchor && anchor.rowId !== activeId) useWorkspaceStore.getState().select(anchor.rowId, null);
      }}
        getText={(id, side) => {
          const row = rows.find((item) => item.id === id);
          if (side === 'target' && editor.current?.rowId === id) return readRichText(editor.current.editor.state.doc).text;
          return row && (side === 'source' ? row.sourceText : autosave.current(row).targetPlainText);
        }} getHighlight={(id, highlightId) => highlightRows.get(id)?.find((item) => item.id === highlightId)}
        onHighlight={highlightSelection} onFormat={formatSelection} onLookup={openLookup}
         onComment={(anchor) => { openPanel('comments'); setCommentAnchor(anchor); window.requestAnimationFrame(() => inspectorClose.current?.focus()); }} />
      {lookup && <SmartContextualPopover key={`${lookup.term}:${lookup.tab}:${lookup.add}:${lookup.rect.left}:${lookup.rect.top}`} request={lookup}
        collocations={matchingLookup?.collocations ?? []} words={matchingLookup?.words ?? []} glossary={lookupGlossary}
        save={saveTerm} busy={busy} error={glossaryError || (lookupResult?.error ? storageError(lookupResult.error, 'read enrichment') : '')} close={() => setLookup(null)} />}
    </div>
  </main></EditorialContext.Provider>;
}

function PageNotice({ message, dismiss }: { message: string; dismiss: () => void }) {
  return <div className="notice workspace-notice" role="status">{message} <button className="text-button" onClick={dismiss}>Dismiss</button></div>;
}
