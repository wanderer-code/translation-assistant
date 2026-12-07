import { useCallback, useEffect, useRef, useState } from 'react';
import { saveTarget, storageError, type TargetEdit } from '@/db/repository';
import type { ParagraphPair } from '@/types/schema';

interface PendingEdit {
  edit: TargetEdit;
  timer?: ReturnType<typeof setTimeout>;
  settled: boolean;
  saving: boolean;
  write?: Promise<void>;
  error?: string;
}

export function useAutosave() {
  const pending = useRef(new Map<string, PendingEdit>());
  const [notice, setNotice] = useState({ dirty: false, error: undefined as string | undefined });

  const publish = useCallback(() => {
    const edits = [...pending.current.values()];
    const dirty = edits.some((draft) => !draft.settled);
    const error = edits.find((draft) => draft.error)?.error;
    setNotice((current) => current.dirty === dirty && current.error === error ? current : { dirty, error });
  }, []);

  const flush = useCallback(async (id: string) => {
    const draft = pending.current.get(id);
    if (!draft || draft.settled) return;
    clearTimeout(draft.timer);
    draft.timer = undefined;
    if (draft.saving) return draft.write;
    draft.saving = true;
    draft.error = undefined;
    const edit = draft.edit;
    publish();
    draft.write = (async () => { try {
      await saveTarget(id, edit);
      draft.settled = draft.edit === edit;
    } catch (issue) {
      draft.error = storageError(issue, 'save your edits');
    } finally {
      draft.saving = false;
      publish();
      // An edit arrived while this transaction was in flight and its debounce already expired.
      if (!draft.error && !draft.settled && draft.timer === undefined) void flush(id);
    } })();
    return draft.write;
  }, [publish]);

  const queue = useCallback((id: string, edit: TargetEdit) => {
    const draft = pending.current.get(id) ?? { edit, saving: false, settled: false };
    draft.edit = edit;
    draft.settled = false;
    clearTimeout(draft.timer);
    draft.timer = setTimeout(() => { draft.timer = undefined; void flush(id); }, 400);
    pending.current.set(id, draft);
    publish();
  }, [flush, publish]);

  const flushAll = useCallback(() => {
    for (const id of pending.current.keys()) void flush(id);
  }, [flush]);

  const settle = useCallback(async () => {
    for (const [id, draft] of pending.current) {
      while (!draft.settled) {
        await flush(id);
        if (draft.error) throw new Error(draft.error);
      }
    }
    pending.current.clear();
  }, [flush]);

  useEffect(() => {
    function visibilityChanged() {
      if (document.visibilityState === 'hidden') flushAll();
    }
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [flushAll]);

  useEffect(() => {
    if (!notice.dirty) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      flushAll();
      if ([...pending.current.values()].some((draft) => !draft.settled)) {
        event.preventDefault();
        event.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [flushAll, notice.dirty]);

  const current = useCallback((row: ParagraphPair) => {
    const draft = pending.current.get(row.id);
    return draft ? { ...row, ...draft.edit } : row;
  }, []);

  const acknowledge = useCallback((rows: ParagraphPair[]) => {
    for (const row of rows) {
      const draft = pending.current.get(row.id);
      if (draft?.settled && JSON.stringify(row.targetDoc) === JSON.stringify(draft.edit.targetDoc)) pending.current.delete(row.id);
    }
  }, []);

  return { ...notice, queue, flush, flushAll, current, acknowledge, settle };
}
