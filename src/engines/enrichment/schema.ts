import { z } from 'zod';
import type { EnrichmentPack } from '@/types/schema';

const text = z.string();
const nonBlank = text.min(1).regex(/\S/u, 'Must contain visible text');

export const enrichmentSchema = z.strictObject({
  schemaVersion: z.literal('1.0'),
  chapterTitle: text.optional(),
  generatedBy: text.optional(),
  generatedAt: text.optional(),
  sentences: z.array(z.strictObject({
    sentenceId: nonBlank,
    sourceText: text.optional(),
    note: text.optional(),
    alternatives: z.array(z.strictObject({
      tone: z.enum(['faithful', 'fluent_literary', 'concise', 'technical', 'idiomatic', 'precision_faithful', 'academic_formal', 'smooth_faithful', 'engaging_lecture', 'refined_nonfiction', 'pedagogical_clarity', 'modern_popular_science', 'intellectual_essayist', 'plain_language', 'journalistic_analytical', 'warm_conversational', 'cultural_transcreation']),
      translation: nonBlank,
      note: text.optional(),
    })).min(1),
  })),
  collocations: z.array(z.strictObject({
    phrase: nonBlank,
    normalizedPhrase: text.optional(),
    persianEquivalents: z.array(text).min(1),
    register: z.enum(['formal', 'neutral', 'technical', 'literary', 'idiomatic']).optional(),
    note: text.optional(),
  })),
  words: z.array(z.strictObject({
    word: nonBlank,
    lemma: text.optional(),
    pos: text.optional(),
    meanings: z.array(text),
    contextualEquivalents: z.array(text),
    wordFormation: z.array(text).optional(),
    note: text.optional(),
  })),
});

export function parseEnrichment(input: string, label: string): EnrichmentPack {
  let json: unknown;
  try { json = JSON.parse(input); }
  catch (error) {
    const message = error instanceof SyntaxError ? error.message : 'Invalid JSON.';
    throw new Error(`${label}: ${message}`);
  }
  const result = enrichmentSchema.safeParse(json);
  if (!result.success) {
    throw new Error(result.error.issues.map(({ path, message }) => {
      const field = path.reduce<string>((field, part) => typeof part === 'number' ? `${field}[${part}]` : `${field}.${String(part)}`, '$');
      return `${label} ${field}: ${message}`;
    }).join('\n'));
  }
  return result.data;
}
