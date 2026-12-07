import { db } from '@/db/database';
import type { CollocationEntry, EnrichmentPack, LexicalWordEntry, SentenceEnrichment } from '@/types/schema';

export const normalizeEnglish = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/[‘’]/gu, "'").replace(/\s+/gu, ' ');

export interface EnrichmentProvider {
  getSentenceSuggestions(chapterId: string, sentenceId: string, normalizedSourceText: string): Promise<SentenceEnrichment | undefined>;
  lookupCollocations(chapterId: string, tokenOrPhrase: string): Promise<CollocationEntry[]>;
  lookupWord(chapterId: string, word: string): Promise<LexicalWordEntry[]>;
}

export class StaticJsonEnrichmentProvider implements EnrichmentProvider {
  async getSentenceSuggestions(chapterId: string, sentenceId: string, normalizedSourceText: string) {
    const stored = await db.enrichmentPacks.get(chapterId);
    return stored?.pack.sentences.find((item) => item.sentenceId === sentenceId &&
      (!item.sourceText || normalizeEnglish(item.sourceText) === normalizedSourceText));
  }

  async lookupCollocations(chapterId: string, tokenOrPhrase: string) {
    const stored = await db.enrichmentPacks.get(chapterId);
    const query = normalizeEnglish(tokenOrPhrase);
    return stored?.pack.collocations.filter(({ phrase }) => {
      const tokens = normalizeEnglish(phrase).match(/[\p{L}\p{N}'-]+/gu) ?? [];
      return ` ${tokens.join(' ')} `.includes(` ${query} `) || normalizeEnglish(phrase) === query;
    }) ?? [];
  }

  async lookupWord(chapterId: string, word: string) {
    const stored = await db.enrichmentPacks.get(chapterId);
    const query = normalizeEnglish(word);
    return stored?.pack.words.filter(({ word, lemma }) => normalizeEnglish(word) === query || normalizeEnglish(lemma ?? '') === query) ?? [];
  }
}

function mergeBy<T>(items: T[], key: (value: T) => string, reconcile: (old: T, added: T) => T) {
  const merged = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    const old = merged.get(id);
    merged.set(id, old ? reconcile(old, item) : item);
  }
  return [...merged.values()];
}

const unique = (values: string[]) => [...new Set(values)];

export async function importEnrichment(chapterId: string, imports: { label: string; pack: EnrichmentPack }[], merge: boolean) {
  await db.transaction('rw', [db.chapters, db.paragraphs, db.enrichmentPacks], async () => {
    if (!await db.chapters.get(chapterId)) throw new Error('This chapter no longer exists.');
    const rows = await db.paragraphs.where('chapterId').equals(chapterId).toArray();
    const source = new Map(rows.flatMap((row) => row.sourceSentences.map(({ id, text }) => [id, text] as const)));
    const errors: string[] = [];
    const chunks = imports.map(({ label, pack }) => ({ ...pack, sentences: pack.sentences.map((item, index) => {
      const text = source.get(item.sentenceId);
      if (text === undefined) errors.push(`${label} $.sentences[${index}].sentenceId: ${item.sentenceId} is not in this chapter.`);
      else if (item.sourceText && normalizeEnglish(item.sourceText) !== normalizeEnglish(text)) {
        errors.push(`${label} $.sentences[${index}].sourceText: Does not match ${item.sentenceId} in this chapter.`);
      }
      return { ...item, sourceText: text };
    }) }));
    if (errors.length) throw new Error(errors.join('\n'));
    const previous = merge ? (await db.enrichmentPacks.get(chapterId))?.pack : undefined;
    const packs = previous ? [previous, ...chunks] : chunks;
    const pack: EnrichmentPack = {
      ...Object.assign({}, ...packs),
      schemaVersion: '1.0',
      sentences: mergeBy(packs.flatMap((item) => item.sentences), (item) => item.sentenceId, (old, added) => ({ ...added,
        alternatives: mergeBy([...old.alternatives, ...added.alternatives], (item) => `${item.tone}:${item.translation.trim()}`, (_old, next) => next),
      })),
      collocations: mergeBy(packs.flatMap((item) => item.collocations), (item) => normalizeEnglish(item.phrase), (old, added) => ({ ...old, ...added,
        persianEquivalents: unique([...old.persianEquivalents, ...added.persianEquivalents]),
      })),
      words: mergeBy(packs.flatMap((item) => item.words), (item) => normalizeEnglish(item.word), (old, added) => ({ ...old, ...added,
        meanings: unique([...old.meanings, ...added.meanings]), contextualEquivalents: unique([...old.contextualEquivalents, ...added.contextualEquivalents]),
        wordFormation: unique([...(old.wordFormation ?? []), ...(added.wordFormation ?? [])]),
      })),
    };
    await db.enrichmentPacks.put({ chapterId, pack, updatedAt: new Date().toISOString() });
  });
}
