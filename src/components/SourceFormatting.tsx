import type { ReactNode } from 'react';
import type { SourceBlockStyle, SourceMark } from '@/types/schema';

export function SourceBlock({ style, children }: { style?: SourceBlockStyle; children: ReactNode }) {
  if (style === 'heading') return <h3>{children}</h3>;
  if (style === 'list-item') return <ul className="source-list"><li>{children}</li></ul>;
  return <p>{children}</p>;
}

export function SourceEmphasis({ mark, children }: { mark?: SourceMark; children: ReactNode }) {
  let content = children;
  if (mark?.bold) content = <strong>{content}</strong>;
  if (mark?.italic) content = <em>{content}</em>;
  if (mark?.superscript) content = <sup className="source-superscript">{content}</sup>;
  return content;
}
