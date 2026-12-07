import { create } from 'zustand';

interface WorkspaceState {
  activeParagraphId: string | null;
  activeSentenceId: string | null;
  currentPdfPage: number;
  select: (paragraphId: string, sentenceId: string | null) => void;
  setPage: (page: number) => void;
  reset: () => void;
}

const initialState = { activeParagraphId: null, activeSentenceId: null, currentPdfPage: 1 };

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  ...initialState,
  select: (activeParagraphId, activeSentenceId) => set({ activeParagraphId, activeSentenceId }),
  setPage: (currentPdfPage) => set((state) => state.currentPdfPage === currentPdfPage ? state : { currentPdfPage }),
  reset: () => set(initialState),
}));
