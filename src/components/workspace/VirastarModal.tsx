import { useState } from 'react';
import { Modal } from '@/components/ui/dialog';
import type { VirastarConfig } from '@/types/schema';

const labels: Record<keyof VirastarConfig, string> = {
  fixArabicChars: 'Standardize Arabic yeh and kaf', fixHalfSpace: 'Apply Persian half-spaces',
  fixPunctuationSpacing: 'Normalize punctuation spacing', convertLatinPunctuation: 'Use Persian punctuation',
  convertQuotesToGuillemets: 'Use Persian guillemets', convertDigitsToPersian: 'Convert digits to Persian',
};

export function VirastarModal({ config, save, preview, apply, busy }: {
  config: VirastarConfig; save: (value: VirastarConfig) => Promise<boolean>; preview: () => Promise<number | undefined>;
  apply: () => void; busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<number>();
  return <Modal title="Fix Persian typography" description="Review Virastar’s rules and preview how many paragraphs will change. You can undo the update from More."
    trigger={<button className="button">Fix Persian typography</button>} open={open} onOpenChange={(next) => { setOpen(next); setCount(undefined); }} busy={busy}>
    <div className="editorial-bar typography-example"><span>Example</span><del lang="fa" dir="rtl">مي شود</del><span aria-hidden="true">→</span><ins lang="fa" dir="rtl">می‌شود</ins></div>
    <div className="virastar-rules">{(Object.keys(labels) as (keyof VirastarConfig)[]).map((key) =>
      <label key={key}><input type="checkbox" checked={config[key]} disabled={busy} onChange={(event) => {
        setCount(undefined); void save({ ...config, [key]: event.target.checked });
      }} /> {labels[key]}</label>)}</div>
    <div className="editorial-bar">
      <button className="button" disabled={busy} onClick={async () => setCount(await preview())}>Preview changes</button>
      {count !== undefined && <span role="status">{count} {count === 1 ? 'paragraph' : 'paragraphs'} to update</span>}
      <button className="button primary" disabled={!count || busy} onClick={() => { setOpen(false); setCount(undefined); apply(); }}>Apply to chapter</button>
    </div>
  </Modal>;
}
