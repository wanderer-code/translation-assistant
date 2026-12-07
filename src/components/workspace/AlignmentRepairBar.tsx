import { useState, type ReactNode } from 'react';
import { Link2 } from 'lucide-react';
import type { Repair, Side } from '@/engines/alignmentRepair';
import type { TextAnchor } from '@/db/editorial';
import type { ParagraphPair } from '@/types/schema';

export function AlignmentRepairBar({ row, selection, caret, run, busy, exit, history, structureOpen, setStructureOpen }: {
  row?: ParagraphPair; selection: { source: string[]; target: string[] } | null; caret: TextAnchor | null;
  run: (repair: Repair) => void; busy: boolean; exit: () => void; history: ReactNode;
  structureOpen: boolean; setStructureOpen: (open: boolean) => void;
}) {
  const [chosenSide, setSide] = useState<Side | null>(null);
  const [boundary, setBoundary] = useState('');
  const side = chosenSide ?? caret?.side ?? 'source';
  const sentences = side === 'source' ? row?.sourceSentences : row?.targetSentences;
  const first = sentences?.[0];
  const cursor = caret?.rowId === row?.id && caret?.side === side ? caret.from : undefined;
  const offset = boundary ? Number(boundary) : cursor;
  const splitOffset = offset ?? sentences?.[1]?.startOffset;
  const text = side === 'source' ? row?.sourceText : row?.targetPlainText;
  const rowId = row?.id;
  return <div className="repair-tray" aria-label="Alignment repair">
    <div className="editorial-bar">
      <strong>Repair alignment</strong><span>{row ? `Paragraph ${row.orderIndex + 1}` : 'Select a paragraph'}</span>
      <button className="button mode-exit" onClick={exit}>Exit repair</button>
    </div>
    <div className="editorial-bar" role="group" aria-label="Sentence links">
      <span className="alignment-count"><span>{selection?.source.length ?? 0} English</span><Link2 size={15} aria-hidden="true" /><span>{selection?.target.length ?? 0} Persian</span> selected</span>
      <button className="button" disabled={busy || !rowId || !selection?.source.length || !selection.target.length} onClick={() => rowId && selection && run({ kind: 'link', rowId, ...selection })}>Link selected</button>
      <button className="button" disabled={busy || !rowId || !selection || !(selection.source.length || selection.target.length)} onClick={() => rowId && selection && run({ kind: 'unlink', rowId, ...selection })}>Unlink selected</button>
    </div>
    <details className="repair-structure" open={structureOpen} onToggle={(event) => setStructureOpen(event.currentTarget.open)}>
      <summary>Split, merge, or adjust rows</summary>
      <p>Split or merge text in one column. Insert or delete empty slots to shift paragraph pairing.</p>
      <div className="editorial-bar">
      <select aria-label="Column to repair" className="editorial-input" value={side} onChange={(event) => { setSide(event.target.value as Side); setBoundary(''); }}>
        <option value="source">English</option><option value="target">Persian</option>
      </select>
      <select aria-label="Split boundary" className="editorial-input" disabled={!rowId} value={boundary} onChange={(event) => setBoundary(event.target.value)}>
        <option value="">{cursor === undefined ? 'Sentence boundary' : 'Text position'}</option>
        {sentences?.slice(1).map((sentence, index) => <option key={sentence.id} value={sentence.startOffset}>Before sentence {index + 2}</option>)}
      </select>
      <button className="button" disabled={busy || !rowId || !splitOffset || splitOffset >= (text?.length ?? 0)} onClick={() => rowId && run({ kind: 'split', side, rowId, offset: splitOffset })}>Split paragraph</button>
      <button className="button" disabled={busy || !rowId} onClick={() => rowId && run({ kind: 'merge', side, rowId })}>Merge with next</button>
      <button className="button" disabled={busy || !rowId} onClick={() => rowId && run({ kind: 'insert', side, rowId })}>Insert empty counterpart</button>
      <button className="button" disabled={busy || !rowId || !!text?.length} onClick={() => rowId && run({ kind: 'delete', side, rowId })}>Delete empty slot</button>
    </div>
    <div className="editorial-bar">
      <button className="button" disabled={busy || !rowId || cursor === undefined || !first} onClick={() => rowId && cursor !== undefined && run({ kind: 'split-sentence', side, rowId, offset: cursor })}>Split sentence at text position</button>
      <button className="button" disabled={busy || !rowId || !first || (sentences?.length ?? 0) < 2} onClick={() => rowId && first && run({ kind: 'merge-sentence', side, rowId, offset: offset ?? first.startOffset })}>Merge with next sentence</button>
    </div>
    </details>
    {history && <div className="editorial-bar" role="group" aria-label="Repair history">{history}</div>}
  </div>;
}
