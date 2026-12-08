import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, it, vi } from 'vitest';
import { readProjectBackup, restoreProject } from '@/engines/backup';
import { installBundledLibrary } from './bundledLibrary';
import { db } from './database';
import { defaultPreferences } from './preferences';

it('retries the missed upgrade and adds the edited lesson without replacing local work', async () => {
  const bundle = readFileSync('src/assets/game-theory-for-life.zip');
  const archive = await JSZip.loadAsync(bundle);
  const project = await readProjectBackup(new File([bundle], 'book.zip'));
  const edited = project.chapters.find(({ title }) => title === 'lesson 1 edited')!;
  const introduction = project.chapters.find(({ title }) => title === 'Lesson 0')!;
  const original = project.chapters.find(({ title }) => title === 'Lesson 1')!;
  const localRow = project.paragraphs.find(({ chapterId }) => chapterId === original.id)!;
  const previous = JSON.parse(await archive.file('project.json')!.async('string'));
  const missingIds = new Set([edited.id, introduction.id]);
  previous.chapters = previous.chapters.filter(({ id }: { id: string }) => !missingIds.has(id));
  previous.chapters.forEach((chapter: { orderIndex: number }) => chapter.orderIndex--);
  for (const key of ['paragraphs', 'enrichment', 'pdfs']) {
    previous[key] = previous[key].filter(({ chapterId }: { chapterId: string }) => !missingIds.has(chapterId));
  }
  archive.file('project.json', JSON.stringify(previous));
  archive.remove(`pdfs/${edited.id}.pdf`);
  archive.remove(`pdfs/${introduction.id}.pdf`);
  const oldBundle = new Uint8Array(await archive.generateAsync({ type: 'uint8array' }));
  await restoreProject(await readProjectBackup(new File([oldBundle], 'old.zip')), false);
  await db.paragraphs.update(localRow.id, { status: 'approved' });
  await db.preferences.put({ ...defaultPreferences, gameTheoryEnrichmentVersion: 4 });

  const fetchArchive = vi.fn().mockResolvedValueOnce(new Response(oldBundle)).mockResolvedValueOnce(new Response(bundle));
  vi.stubGlobal('fetch', fetchArchive);
  try {
    await expect(installBundledLibrary()).rejects.toThrow('out of date');
    expect((await db.preferences.get('default'))?.gameTheoryEnrichmentVersion).toBe(4);
    await installBundledLibrary();
    await installBundledLibrary();
    expect(await db.chapters.orderBy('[bookId+orderIndex]').primaryKeys()).toEqual(
      project.chapters.map(({ id }) => id),
    );
    expect(await db.paragraphs.where('chapterId').equals(introduction.id).count()).toBe(17);
    const suggestions = (await db.enrichmentPacks.get(introduction.id))?.pack.sentences;
    expect(suggestions).toHaveLength(100);
    expect(suggestions?.every(({ alternatives }) => alternatives.length === 12)).toBe(true);
    expect((await db.pdfAssets.get(introduction.id))?.fileName).toBe('00.pdf');
    expect(await db.paragraphs.where('chapterId').equals(edited.id).count()).toBe(58);
    expect((await db.enrichmentPacks.get(edited.id))?.pack.sentences).toHaveLength(221);
    expect((await db.pdfAssets.get(edited.id))?.data.size).toBeGreaterThan(0);
    expect((await db.paragraphs.get(localRow.id))?.status).toBe('approved');
    expect(fetchArchive).toHaveBeenCalledTimes(2);
    expect(fetchArchive.mock.calls.every(([url]) => /^data:[^,]*;base64,/.test(url))).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    await db.delete();
  }
});
