import { db } from './database';
import { defaultVirastar } from '@/engines/virastar';
import type { UserPreferences } from '@/types/schema';

export const defaultPreferences: UserPreferences = { id: 'default', theme: 'light', fontSizePx: 16, lineHeight: 1.85, columnRatio: .48, pdfPeekWidthPx: 440, virastar: defaultVirastar };

export function savePreferences(patch: Partial<Omit<UserPreferences, 'id'>>) {
  return db.transaction('rw', db.preferences, async () => {
    await db.preferences.put({ ...defaultPreferences, ...await db.preferences.get('default'), ...patch });
  });
}
