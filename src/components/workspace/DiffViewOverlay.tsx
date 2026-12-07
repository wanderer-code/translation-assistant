import { useMemo } from 'react';
import { persianDiff } from '@/engines/persianDiff';

export function DiffViewOverlay({ baseline, text }: { baseline: string; text: string }) {
  const changes = useMemo(() => persianDiff(baseline, text), [baseline, text]);
  return <div className="diff-overlay prose-content" aria-label="Persian word diff">{changes.map(({ operation, text }, index) => {
    if (operation === -1) return <del key={index}>{text}</del>;
    if (operation === 1) return <ins key={index}>{text}</ins>;
    return text;
  })}</div>;
}
