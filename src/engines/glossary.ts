import { db } from '@/db/database';
import type { GlossaryEntry } from '@/types/schema';
import { normalizeEnglish } from './enrichment/provider';
import { normalizeText } from './search';

export interface GlossaryMatch { from: number; to: number; entry: GlossaryEntry }
export type GlossaryDraft = Pick<GlossaryEntry, 'sourceTerm' | 'targetEquivalents' | 'category' | 'notes'>;

const tokenPattern = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function glossaryMatcher(entries: GlossaryEntry[]) {
  const patterns = entries.map((entry) => {
    const phrase = normalizeEnglish(entry.sourceTerm);
    return { entry, phrase, wordCount: [...phrase.matchAll(tokenPattern)].length };
  }).filter(({ wordCount }) => wordCount > 0);
  return (text: string): GlossaryMatch[] => {
    if (!patterns.length) return [];
    const matches: GlossaryMatch[] = [];
    const tokens = [...text.matchAll(tokenPattern)];
    for (const { entry, phrase, wordCount } of patterns) {
      for (let index = 0; index + wordCount <= tokens.length; index++) {
        const first = tokens[index];
        const last = tokens[index + wordCount - 1];
        const from = first.index;
        const to = last.index + last[0].length;
        const found = normalizeEnglish(text.slice(from, to));
        const suffix = found.startsWith(phrase) ? found.slice(phrase.length) : '';
        if (found === phrase || /^(?:s|es|'s|ed|ing)$/u.test(suffix) || (phrase.endsWith('y') && found === `${phrase.slice(0, -1)}ies`)) {
          matches.push({ from, to, entry });
        }
      }
    }
    return matches;
  };
}

export function missingTerms(matches: GlossaryMatch[], target: string) {
  const normalized = normalizeText(target, true);
  return [...new Map(matches.map(({ entry }) => [entry.id, entry])).values()]
    .filter((entry) => !entry.normalizedTargets.some((equivalent) => equivalent && normalized.includes(equivalent)));
}

export async function saveGlossary(bookId: string, draft: GlossaryDraft, id?: string) {
  const sourceTerm = draft.sourceTerm.trim();
  const normalizedSourceTerm = normalizeEnglish(sourceTerm);
  const equivalents = new Map<string, string>();
  for (const item of draft.targetEquivalents) {
    const normalized = normalizeText(item.trim(), true);
    if (normalized && !equivalents.has(normalized)) equivalents.set(normalized, item.trim());
  }
  if (!/^[\p{L}\p{N}]/u.test(sourceTerm) || !equivalents.size) throw new Error('Enter an English source term and at least one Persian equivalent.');
  await db.transaction('rw', [db.books, db.glossary], async () => {
    if (!await db.books.get(bookId)) throw new Error('This book no longer exists.');
    const entries = await db.glossary.where('bookId').equals(bookId).toArray();
    const previous = entries.find((item) => item.id === id);
    if (id && !previous) throw new Error('This glossary entry no longer exists.');
    if (entries.some((item) => item.id !== id && item.normalizedSourceTerm === normalizedSourceTerm)) throw new Error('This term already exists in the project glossary.');
    const updatedAt = new Date().toISOString();
    await db.glossary.put({ ...draft, id: id ?? crypto.randomUUID(), bookId, sourceTerm, normalizedSourceTerm,
      targetEquivalents: [...equivalents.values()], normalizedTargets: [...equivalents.keys()],
      category: draft.category?.trim() || undefined, notes: draft.notes?.trim() || undefined,
      createdAt: previous?.createdAt ?? updatedAt, updatedAt });
  });
}
