import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useWorkspaceStore } from '@/store/workspace';
import { ControlTooltip } from '@/components/ui/tooltip';

export function PageIndicatorJump({ total, jump }: { total: number; jump: (page: number) => void }) {
  const current = useWorkspaceStore((state) => state.currentPdfPage);
  const [draft, setDraft] = useState<string>();

  function submit(event: FormEvent) {
    event.preventDefault();
    const page = Number(draft ?? current);
    if (Number.isInteger(page) && page >= 1 && page <= total) jump(page);
    setDraft(undefined);
  }

  return <form className="page-jump" onSubmit={submit} aria-label="PDF page navigation">
    <ControlTooltip label="Previous PDF page"><button type="button" className="icon-button" aria-label="Previous PDF page" disabled={current <= 1}
      onClick={() => { setDraft(undefined); jump(current - 1); }}><ChevronLeft size={17} /></button></ControlTooltip>
    <label>Page <input type="number" aria-label="PDF page number" min={1} max={total} required inputMode="numeric"
      value={draft ?? current} onFocus={(event) => event.currentTarget.select()} onBlur={() => setDraft(undefined)}
      onChange={(event) => setDraft(event.target.value)} /></label><span className="page-total">/ {total}</span>
    <button type="submit" className="sr-only">Jump to PDF page</button>
    <ControlTooltip label="Next PDF page"><button type="button" className="icon-button" aria-label="Next PDF page" disabled={current >= total}
      onClick={() => { setDraft(undefined); jump(current + 1); }}><ChevronRight size={17} /></button></ControlTooltip>
  </form>;
}
