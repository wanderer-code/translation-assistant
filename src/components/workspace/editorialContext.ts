import { createContext, useContext } from 'react';
import type { Editor } from '@tiptap/core';
import type { AnnotationHighlight, EditorialComment, GlossaryEntry, ParagraphStatus } from '@/types/schema';
import type { Side } from '@/engines/alignmentRepair';
import type { GlossaryMatch } from '@/engines/glossary';
import type { LookupRequest } from './SmartContextualPopover';

export interface SearchMatch { rowId: string; side: Side; from: number; to: number; active?: boolean }

export interface EditorialContextValue {
  repair: boolean;
  selectedSentences: { rowId: string; source: string[]; target: string[] } | null;
  toggleSentence: (rowId: string, side: Side, id: string) => void;
  highlights: Map<string, AnnotationHighlight[]>;
  comments: Map<string, EditorialComment[]>;
  activeComment: string | null;
  search: Map<string, SearchMatch[]>;
  baseline: Record<string, string> | 'original' | null;
  setStatus: (rowId: string, status: ParagraphStatus) => void;
  approveNext: (rowId: string) => void;
  showComments: (rowId: string) => void;
  registerEditor: (rowId: string, editor: Editor | null) => void;
  glossaryMatches: Map<string, GlossaryMatch[]>;
  glossaryWarnings: Map<string, GlossaryEntry[]>;
  openLookup: (request: LookupRequest) => void;
}

export const EditorialContext = createContext<EditorialContextValue>(null!);
export const useEditorial = () => useContext(EditorialContext);
