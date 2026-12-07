import Dexie, { type Table } from 'dexie';
import type {
  AnnotationHighlight, Book, Chapter, EditorialComment, GlossaryEntry, ParagraphPair,
  PdfAsset, StoredEnrichmentPack, UserPreferences, UUID, VersionSnapshot,
} from '@/types/schema';

export class BayanDatabase extends Dexie {
  declare books: Table<Book, UUID>;
  declare chapters: Table<Chapter, UUID>;
  declare pdfAssets: Table<PdfAsset, UUID>;
  declare paragraphs: Table<ParagraphPair, UUID>;
  declare highlights: Table<AnnotationHighlight, UUID>;
  declare comments: Table<EditorialComment, UUID>;
  declare glossary: Table<GlossaryEntry, UUID>;
  declare snapshots: Table<VersionSnapshot, UUID>;
  declare enrichmentPacks: Table<StoredEnrichmentPack, UUID>;
  declare preferences: Table<UserPreferences, 'default'>;

  constructor() {
    super('BayanStudioDB');
    this.version(1).stores({
      books: 'id, updatedAt, title',
      chapters: 'id, bookId, [bookId+orderIndex], updatedAt',
      pdfAssets: 'chapterId',
      paragraphs: 'id, chapterId, [chapterId+orderIndex], status, sourcePageStart',
      highlights: 'id, chapterId, paragraphId, [chapterId+side]',
      comments: 'id, bookId, chapterId, paragraphId, resolved',
      glossary: 'id, bookId, normalizedSourceTerm',
      snapshots: 'id, chapterId, createdAt',
      enrichmentPacks: 'chapterId, updatedAt',
      preferences: 'id',
    });
  }
}

export const db = new BayanDatabase();
