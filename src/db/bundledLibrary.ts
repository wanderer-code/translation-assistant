import { db } from './database';
import { defaultPreferences } from './preferences';

const bundledLibraryVersion = 6;
const editedLessonId = 'f4dcd566-0f1b-4c1a-bf94-c810090530a0';
const introductionId = '2fd8f034-45fd-47b8-9afd-d6310fcd4716';

export async function installBundledLibrary() {
  if (((await db.preferences.get('default'))?.gameTheoryEnrichmentVersion ?? 0) >= bundledLibraryVersion) return;

  const [{ default: archive }, { readProjectBackup }] = await Promise.all([
    import('@/assets/game-theory-for-life.zip?url&inline'), import('@/engines/backup'),
  ]);
  const response = await fetch(archive, { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not load the bundled book.');
  const project = await readProjectBackup(new File([await response.blob()], 'game-theory-for-life.zip'));
  if (![editedLessonId, introductionId].every((requiredId) => project.chapters.some(({ id }) => id === requiredId))) {
    throw new Error('The bundled book is out of date.');
  }

  await db.transaction('rw', [db.preferences, db.books, db.chapters, db.paragraphs, db.pdfAssets, db.enrichmentPacks], async () => {
    const preferences = await db.preferences.get('default');
    if ((preferences?.gameTheoryEnrichmentVersion ?? 0) >= bundledLibraryVersion) return;
    const matchingBook = await db.books.get(project.book.id) ?? await db.books.where('title').equalsIgnoreCase(project.book.title).first();
    const book = matchingBook ?? project.book;
    if (!matchingBook) await db.books.add(book);

    const existingChapters = await db.chapters.where('bookId').equals(book.id).toArray();
    const missingChapters = project.chapters
      .filter((chapter) => !existingChapters.some((existing) =>
        existing.id === chapter.id || (existing.sourceFileName === chapter.sourceFileName && existing.targetFileName === chapter.targetFileName),
      ))
      .sort((first, second) => first.orderIndex - second.orderIndex);
    const prependIntroduction = missingChapters.some(({ id }) => id === introductionId);
    if (prependIntroduction) {
      await db.chapters.bulkPut(existingChapters.map((chapter) => ({ ...chapter, orderIndex: chapter.orderIndex + 1 })));
    }
    let nextOrderIndex = existingChapters.reduce((last, chapter) => Math.max(last, chapter.orderIndex), -1) + 1 + Number(prependIntroduction);
    const missingIds = new Set(missingChapters.map(({ id }) => id));
    await db.chapters.bulkAdd(missingChapters.map((chapter) => ({
      ...chapter, bookId: book.id, orderIndex: chapter.id === introductionId ? 0 : nextOrderIndex++,
    })));
    await db.paragraphs.bulkAdd(project.paragraphs.filter(({ chapterId }) => missingIds.has(chapterId)));
    await db.pdfAssets.bulkAdd(project.assets.filter(({ chapterId }) => missingIds.has(chapterId)));

    for (const bundled of project.enrichment) {
      const bundledChapter = project.chapters.find(({ id }) => id === bundled.chapterId);
      const chapter = existingChapters.find((item) => item.id === bundled.chapterId ||
        (item.sourceFileName === bundledChapter?.sourceFileName && item.targetFileName === bundledChapter?.targetFileName)) ??
        missingChapters.find((item) => item.id === bundled.chapterId);
      if (!chapter) continue;

      const current = await db.enrichmentPacks.get(chapter.id);
      const sentences = new Map((current?.pack.sentences ?? []).map((sentence) => [sentence.sentenceId, sentence]));
      for (const sentence of bundled.pack.sentences) {
        const previous = sentences.get(sentence.sentenceId);
        if (!previous) sentences.set(sentence.sentenceId, sentence);
        else sentences.set(sentence.sentenceId, {
          ...sentence,
          ...previous,
          alternatives: [...previous.alternatives, ...sentence.alternatives.filter((alternative) =>
            !previous.alternatives.some((item) => item.tone === alternative.tone && item.translation === alternative.translation))],
        });
      }
      await db.enrichmentPacks.put({ chapterId: chapter.id, updatedAt: new Date().toISOString(), pack: {
        ...bundled.pack, ...(current?.pack ?? {}),
        sentences: [...sentences.values()],
      } });
    }
    await db.preferences.put({ ...defaultPreferences, ...preferences, gameTheoryInstalled: true, gameTheoryEnrichmentVersion: bundledLibraryVersion });
  });
}
