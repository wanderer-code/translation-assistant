import { memo, useMemo, useRef, type MouseEvent } from 'react';
import { persianSchema, richRanges } from '@/engines/richText';
import { useWorkspaceStore } from '@/store/workspace';
import type { TargetEdit } from '@/db/repository';
import type { ParagraphPair } from '@/types/schema';
import { PersianTipTapEditor } from './PersianTipTapEditor';
import { StaticPersianView } from './StaticPersianView';
import { sentenceAtPosition } from './sentencePositions';
import { useEditorial } from './editorialContext';
import { DiffViewOverlay } from './DiffViewOverlay';
import { statusLabels } from '@/db/editorial';
import type { ParagraphStatus } from '@/types/schema';
import { Check, Pencil } from 'lucide-react';
import { ControlTooltip } from '@/components/ui/tooltip';
import { SourceBlock, SourceEmphasis } from '@/components/SourceFormatting';

interface Props {
  row: ParagraphPair;
  editing: boolean;
  initialPosition?: number;
  activate: (id: string, position?: number) => void;
  toolbar: HTMLElement | null;
  closeEditor: () => void;
  queue: (id: string, edit: TargetEdit) => void;
  current: (row: ParagraphPair) => ParagraphPair;
}

export const ParagraphRow = memo(function ParagraphRow({ row: persisted, editing, initialPosition, activate, toolbar, closeEditor, queue, current }: Props) {
  const selected = useWorkspaceStore((state) => state.activeParagraphId === persisted.id);
  const sentenceId = useWorkspaceStore((state) => state.activeParagraphId === persisted.id ? state.activeSentenceId : null);
  const row = current(persisted);
  const editorial = useEditorial();
  const hoveredWord = useRef<{ term: string; rect: DOMRect } | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const targetDoc = useMemo(() => persianSchema.nodeFromJSON(row.targetDoc), [row.targetDoc]);
  const sourceWords = useMemo(() => [...row.sourceText.matchAll(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)], [row.sourceText]);
  const highlight = useMemo(() => {
    if (!sentenceId) return [];
    const link = row.sentenceLinks.find((link) => link.sourceIds.includes(sentenceId) || link.targetIds.includes(sentenceId));
    return link ? [...link.sourceIds, ...link.targetIds] : [sentenceId];
  }, [row.sentenceLinks, sentenceId]);

  function select(sentence: string | null) {
    const store = useWorkspaceStore.getState();
    store.select(row.id, sentence);
    if (row.sourceText && (store.currentPdfPage < row.sourcePageStart || store.currentPdfPage > row.sourcePageEnd)) store.setPage(row.sourcePageStart);
  }

  const repairSelection = editorial.selectedSentences?.rowId === row.id ? editorial.selectedSentences : null;
  const search = editorial.search.get(row.id);
  const sourceHighlights = editorial.highlights.get(row.id)?.filter(({ side }) => side === 'source') ?? [];
  const comments = editorial.comments.get(row.id) ?? [];
  const sourceComments = comments.filter(({ side }) => side === 'source');
  const sourceSearch = search?.filter(({ side }) => side === 'source') ?? [];
  const glossary = editorial.glossaryMatches.get(row.id) ?? [];
  const warnings = editorial.glossaryWarnings.get(row.id);
  function wordAt(event: MouseEvent) {
    const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const legacy = caret ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = caret?.offsetNode ?? legacy?.startContainer;
    const run = node?.parentElement?.closest<HTMLElement>('[data-text-offset]');
    if (!node || !run || !event.currentTarget.contains(run)) return null;
    const prefix = document.createRange();
    prefix.setStart(run, 0);
    prefix.setEnd(node, caret?.offset ?? legacy?.startOffset ?? 0);
    const offset = Number(run.dataset.textOffset) + prefix.toString().length;
    const word = sourceWords.find((match) => match.index <= offset && offset <= match.index + match[0].length);
    if (!word || !run.firstChild) return null;
    const range = document.createRange();
    range.selectNodeContents(run);
    return { term: word[0], rect: range.getBoundingClientRect() };
  }
  function sourceText(from: number, to: number) {
    const cuts = [from, to, ...sourceHighlights.flatMap((item) => [item.startOffset, item.endOffset]),
      ...sourceSearch.flatMap((item) => [item.from, item.to]), ...sourceComments.flatMap((item) => [item.startOffset ?? 0, item.endOffset ?? 0]),
      ...glossary.flatMap((item) => [item.from, item.to]), ...(row.sourceMarks ?? []).flatMap((item) => [item.from, item.to])];
    const offsets = [...new Set(cuts.filter((offset) => offset >= from && offset <= to))].sort((a, b) => a - b);
    return offsets.slice(1).map((end, index) => {
      const start = offsets[index];
      const mark = sourceHighlights.filter((item) => item.startOffset <= start && item.endOffset >= end).at(-1);
      const comment = sourceComments.some((item) => item.id === editorial.activeComment && (item.startOffset ?? Infinity) <= start && (item.endOffset ?? -Infinity) >= end);
      const match = sourceSearch.find((item) => item.from <= start && item.to >= end);
      const term = glossary.find((item) => item.from <= start && item.to >= end)?.entry;
      const format = row.sourceMarks?.find((item) => item.from <= start && item.to >= end);
      return <span key={start} data-text-offset={start} data-highlight-id={mark?.id} data-color={mark?.color}
        data-glossary-term={term?.sourceTerm} title={term ? [term.targetEquivalents.join('، '), term.notes].filter(Boolean).join('\n') : undefined}
        className={`${comment ? 'comment-active' : ''} ${match ? match.active ? 'search-active' : 'search-hit' : ''}`}><SourceEmphasis mark={format}>{row.sourceText.slice(start, end)}</SourceEmphasis></span>;
    });
  }
  const selectSource = (id: string) => {
    select(id);
    if (editorial.repair) editorial.toggleSentence(row.id, 'source', id);
  };
  const selectTarget = (id: string | null) => {
    select(id);
    if (id && editorial.repair) editorial.toggleSentence(row.id, 'target', id);
  };

  function edit() {
    const sentence = row.targetSentences.find(({ id }) => highlight.includes(id));
    const position = sentence && richRanges(targetDoc, sentence.startOffset, sentence.endOffset)[0]?.from;
    select(sentence?.id ?? row.targetSentences[0]?.id ?? null);
    activate(row.id, position);
  }

  return <article className="paragraph-row" data-paragraph-id={row.id} data-active={selected} data-status={row.status} aria-label={`Paragraph ${row.orderIndex + 1}`}>
    <div className="row-meta"><span>{String(row.orderIndex + 1).padStart(2, '0')}</span>
      {!!row.sourceText && <span className="page-badge">p. {row.sourcePageStart}{row.sourcePageEnd > row.sourcePageStart ? `–${row.sourcePageEnd}` : ''}</span>}
      <span className="row-status-control">{row.status === 'approved' && <Check size={14} aria-hidden="true" />}<select className="row-status" title={statusLabels[row.status]} aria-label={`Status for paragraph ${row.orderIndex + 1}`} value={row.status}
        onChange={(event) => editorial.setStatus(row.id, event.target.value as ParagraphStatus)}>
        {Object.entries(statusLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
      </select></span>
      {!editorial.repair && !editorial.baseline && <ControlTooltip label="Approve and go to next unapproved"><button className="icon-button approve-next" data-available={selected && row.status !== 'approved'} aria-label="Approve and go to next unapproved" onClick={() => editorial.approveNext(row.id)}><Check size={16} /></button></ControlTooltip>}
      <button className="text-button row-comments" onClick={() => editorial.showComments(row.id)}>{comments.length ? `${comments.length} comments` : 'Comment'}</button>
      {!!warnings?.length && <button className="text-button consistency-hint" title={`${warnings.length} missing glossary terms`} onClick={(event) => {
         editorial.openLookup({ term: '', rect: event.currentTarget.getBoundingClientRect(), tab: 'glossary', missing: warnings, trigger: event.currentTarget });
      }}>{warnings.length} glossary {warnings.length === 1 ? 'warning' : 'warnings'}</button>}
    {!!row.sourceText && !editorial.repair && <button className="text-button hover-lookup" onClick={(event) => {
      const term = row.sourceSentences.find(({ id }) => id === sentenceId)?.text ?? row.sourceSentences[0]?.text ?? row.sourceText;
       editorial.openLookup({ ...(hoveredWord.current ?? { term: term.match(/[\p{L}\p{N}]+/u)?.[0] ?? term, rect: event.currentTarget.getBoundingClientRect() }), trigger: event.currentTarget });
    }}>Lookup</button>}
    </div>
    <div className="source-pane prose-content" data-text-side="source" dir="ltr" lang="en" onMouseMove={(event) => {
      if ((event.target as Element).closest('[data-text-offset]')) hoveredWord.current = wordAt(event);
    }} onClickCapture={(event) => {
      if (editorial.repair || !event.altKey) return;
      const request = wordAt(event);
      if (!request) return;
      event.preventDefault(); event.stopPropagation();
      editorial.openLookup(request);
    }} onClick={() => { if (!row.sourceText) select(null); }}>
      {row.sourceText ? <SourceBlock style={row.sourceBlockStyle}>{row.sourceSentences.map((sentence, index) => <SentenceSpan key={sentence.id}
        leading={sourceText(row.sourceSentences[index - 1]?.endOffset ?? 0, sentence.startOffset)}
        text={sourceText(sentence.startOffset, sentence.endOffset)} selected={(editorial.repair ? repairSelection?.source : highlight)?.includes(sentence.id) ?? false} select={() => selectSource(sentence.id)} />)}
        {sourceText(row.sourceSentences.at(-1)?.endOffset ?? 0, row.sourceText.length)}</SourceBlock>
        : <button className="text-button empty-counterpart" onClick={() => select(null)}>No English counterpart</button>}
    </div>
    <div className="target-pane" data-text-side={editorial.baseline ? undefined : 'target'} dir="rtl" lang="fa">
      {!editorial.repair && !editorial.baseline && <ControlTooltip label="Edit Persian paragraph"><button ref={editButton} type="button" className="icon-button edit-paragraph" aria-label={row.targetPlainText.trim() ? 'Edit Persian paragraph' : 'Add Persian text'} onClick={edit}><Pencil size={15} />{!row.targetPlainText.trim() && <span>Add Persian text</span>}</button></ControlTooltip>}
      {editorial.baseline ? <DiffViewOverlay baseline={editorial.baseline === 'original' ? row.originalDraftPlainText : editorial.baseline[row.id] ?? ''} text={row.targetPlainText} />
        : editing && !editorial.repair ? <PersianTipTapEditor row={row} initialPosition={initialPosition} highlights={highlight} select={select}
        save={(edit) => queue(row.id, edit)} toolbar={toolbar} done={() => { closeEditor(); editButton.current?.focus({ preventScroll: true }); }} />
        : <StaticPersianView doc={targetDoc} sentences={row.targetSentences} highlights={editorial.repair ? repairSelection?.target ?? [] : highlight}
          search={search?.filter(({ side }) => side === 'target') ?? []} activeComment={editorial.activeComment} repair={editorial.repair} selectSentence={selectTarget} edit={edit} selectAt={(position) => {
          selectTarget(position === undefined ? row.targetSentences[0]?.id ?? null : sentenceAtPosition(targetDoc, position, row.targetSentences));
        }} />}
    </div>
  </article>;
});

function SentenceSpan({ leading, text, selected, select }: { leading: React.ReactNode; text: React.ReactNode; selected: boolean; select: () => void }) {
  return <>{leading}<span className={selected ? 'source-sentence sentence-selected' : 'source-sentence'}
    role="button" tabIndex={0} aria-pressed={selected}
    onClick={(event) => { if (!event.altKey && window.getSelection()?.type !== 'Range') select(); }}
    onKeyDown={(event) => { if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); select(); } }}>{text}</span></>;
}
