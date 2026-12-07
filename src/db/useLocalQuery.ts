import { useLiveQuery } from 'dexie-react-hooks';
import type { DependencyList } from 'react';

export function useLocalQuery<T>(query: () => Promise<T>, deps: DependencyList) {
  return useLiveQuery(async () => {
    try {
      return { data: await query(), error: null };
    } catch (error) {
      return { data: undefined, error };
    }
  }, [...deps]);
}
