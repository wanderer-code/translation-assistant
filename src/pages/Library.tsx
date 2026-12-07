import { ArrowRight, BookOpen, ChevronRight, FileText, HardDrive, Library, Plus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { NewChapterWizardModal } from '@/components/NewChapterWizardModal';
import { ProjectGlossaryModal } from '@/components/workspace/GlossaryPanel';
import { Modal } from '@/components/ui/dialog';
import { createBook, deleteChapter, getBook, listBooks, listChapters, renameChapter, storageError } from '@/db/repository';
import { useLocalQuery } from '@/db/useLocalQuery';
import { db } from '@/db/database';
import { ProjectBackup } from '@/components/ProjectBackup';
import { ExportModal } from '@/components/ExportModal';
import { ReadingSettings } from '@/components/ReadingSettings';
import type { Chapter } from '@/types/schema';
import { statusLabels } from '@/db/editorial';

export function Brand() {
  return <Link to="/" className="brand"><span className="brand-mark"><BookOpen size={17} strokeWidth={1.8} /></span><span>Bayan <span>Studio</span></span></Link>;
}

function NewBook() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) { setTitle(''); setAuthor(''); setError(''); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) { setError('Enter a book title.'); return; }
    setBusy(true);
    setError('');
    try {
      const id = await createBook(title, author);
      changeOpen(false);
      navigate(`/book/${id}`);
    } catch (issue) {
      setError(storageError(issue, 'create this book'));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="New book" description="Create a book to organize your translated chapters." open={open}
    onOpenChange={changeOpen} busy={busy} trigger={<button className="button primary"><Plus size={16} /> New book</button>}>
    <form className="dialog-form" onSubmit={submit}>
      <label className="field">Book title<input required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. The Art of Translation" /></label>
      <label className="field">Author <span className="field-optional">Optional</span><input maxLength={180} value={author} onChange={(event) => setAuthor(event.target.value)} /></label>
      {error && <p role="alert" className="notice error">{error}</p>}
      <div className="dialog-actions"><button className="button primary" disabled={busy}>{busy ? 'Creating book…' : 'Create book'} <ArrowRight size={15} /></button></div>
    </form>
  </Modal>;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Progress({ chapters }: { chapters: Chapter[] }) {
  const segments = Object.entries(statusLabels).map(([status, label]) => ({ status, label,
    count: chapters.reduce((total, chapter) => total + chapter.statusCounts[status as keyof Chapter['statusCounts']], 0) }));
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  return <span className="library-progress"><small>{segments.find(({ status }) => status === 'approved')?.count ?? 0}/{total} approved</small>
    <span className="progress-graphic" role="img" aria-label={segments.map(({ label, count }) => `${label}: ${count}`).join(', ')}>
      {segments.map(({ status, count }) => <i key={status} data-status={status} style={{ flexGrow: count }} />)}
    </span></span>;
}

function StorageQuota() {
  const [estimate, setEstimate] = useState<StorageEstimate>();
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    function refresh() {
      if (!navigator.storage?.estimate) { setUnavailable(true); return; }
      void navigator.storage.estimate().then((value) => { if (active) setEstimate(value); }, () => { if (active) setUnavailable(true); });
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, []);
  if (!estimate?.quota || estimate.usage === undefined) return <p className="quota"><HardDrive size={16} />{unavailable ? 'Storage estimate unavailable' : 'Estimating browser storage…'}</p>;
  const size = (bytes: number) => `${(bytes / (bytes >= 1024 ** 3 ? 1024 ** 3 : 1024 ** 2)).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${bytes >= 1024 ** 3 ? 'GB' : 'MB'}`;
  return <p className="quota"><HardDrive size={16} /> Browser storage: {size(estimate.usage)} used of {size(estimate.quota)} <progress aria-label="Browser storage used" value={estimate.usage} max={estimate.quota} /></p>;
}

function ChapterActions({ chapter }: { chapter: Chapter }) {
  const [action, setAction] = useState<'rename' | 'delete'>();
  const [title, setTitle] = useState(chapter.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (action === 'rename') await renameChapter(chapter.id, title);
      else await deleteChapter(chapter.id);
      setAction(undefined);
    } catch (issue) { setError(storageError(issue, `${action} this chapter`)); }
    finally { setBusy(false); }
  }
  return <div className="chapter-card-actions"><ExportModal chapter={chapter} />
    <button className="button" onClick={() => { setTitle(chapter.title); setError(''); setAction('rename'); }}>Rename</button>
    <button className="button" onClick={() => { setError(''); setAction('delete'); }}>Delete</button>
    <Modal title={action === 'rename' ? 'Rename chapter' : 'Delete chapter'} description={action === 'rename' ? chapter.title : `Permanently remove ${chapter.title} and its editorial work from this browser.`}
      open={!!action} busy={busy} onOpenChange={(open) => { if (!open) setAction(undefined); }}>
      <form className="dialog-form" onSubmit={submit}>
        {action === 'rename' && <label className="field">Chapter title<input required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} /></label>}
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="dialog-actions"><button type="button" className="button" disabled={busy} onClick={() => setAction(undefined)}>Cancel</button>
          <button className="button primary" disabled={busy || (action === 'rename' && !title.trim())}>{action === 'rename' ? 'Save chapter title' : 'Delete chapter'}</button></div>
      </form>
    </Modal>
  </div>;
}

export function LibraryPage() {
  const { bookId } = useParams();
  const books = useLocalQuery(listBooks, []);
  const book = useLocalQuery(() => bookId ? getBook(bookId) : Promise.resolve(undefined), [bookId]);
  const selected = book?.data?.id === bookId ? book?.data : undefined;
  const chapters = useLocalQuery(() => bookId ? listChapters(bookId) : Promise.resolve([]), [bookId]);
  const chapterList = chapters?.data?.filter((chapter) => chapter.bookId === bookId);
  const allChapters = useLocalQuery(() => db.chapters.toArray(), []);
  const preferences = useLocalQuery(() => db.preferences.get('default'), [])?.data;
  const wordCounts = useLocalQuery(async () => {
    const result: Record<string, number> = {};
    if (!bookId) return result;
    const ids = (await listChapters(bookId)).map(({ id }) => id);
    await db.paragraphs.where('chapterId').anyOf(ids).each(({ chapterId, targetPlainText }) => {
      result[chapterId] = (result[chapterId] ?? 0) + (targetPlainText.match(/[\p{L}\p{N}]+(?:[\u200c’'-][\p{L}\p{N}]+)*/gu)?.length ?? 0);
    });
    return result;
  }, [bookId]);
  const [query, setQuery] = useState({ bookId, text: '' });
  const searchText = query.bookId === bookId ? query.text : '';
  const term = searchText.trim().toLocaleLowerCase();
  const matchesChapter = (chapter: Chapter) => [chapter.title, chapter.sourceFileName, chapter.targetFileName].some((text) => text.toLocaleLowerCase().includes(term));
  const matchingChapters = chapterList?.filter(matchesChapter);
  const matchingBooks = books?.data?.filter((book) => [book.title, book.author ?? ''].some((text) => text.toLocaleLowerCase().includes(term)) ||
    allChapters?.data?.some((chapter) => chapter.bookId === book.id && matchesChapter(chapter)));
  const reducedMotion = useReducedMotion();
  const issue = books?.error || allChapters?.error || (bookId && (book?.error || chapters?.error));
  const search = <label className="library-search">{bookId ? 'Search chapters' : 'Search books and chapters'}<input type="search" value={searchText}
    onChange={(event) => setQuery({ bookId, text: event.target.value })} /></label>;

  return <div className="library-shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Library navigation">
        <Link className="nav-item" to="/" aria-current={!bookId ? 'page' : undefined}><Library size={17} /> Library</Link>
        {!!books?.data?.length && <div className="nav-books">
          <span>Books</span>
          {books.data.map(({ id, title }) => <Link key={id} className="nav-item" to={`/book/${id}`} aria-current={id === bookId ? 'page' : undefined} title={title}><BookOpen size={15} /><span>{title}</span></Link>)}
        </div>}
      </nav>
      <div className="sidebar-foot"><HardDrive size={15} /> <span>Stored on this device</span></div>
    </aside>
    <main className="library-main" id="main">
      {bookId && <header className="library-top"><Link to="/">‹ Back to library</Link></header>}
      <motion.div className="library-content" key={bookId ?? 'library'} initial={reducedMotion ? false : { opacity: .75 }} animate={{ opacity: 1 }} transition={{ duration: .15 }}>
        {issue ? <p role="alert" className="notice error">{storageError(issue, 'open the library')} <button className="button" onClick={() => window.location.reload()}>Retry</button></p>
          : bookId ? <>
            {selected ? <>
              <div className="library-title"><div><h1>{selected.title}</h1>{selected.author && <p>{selected.author}</p>}</div><div className="library-actions">
                 <ProjectBackup key={`backup-${selected.id}`} book={selected} /><ProjectGlossaryModal key={`glossary-${selected.id}`} bookId={selected.id} />{chapterList?.length ? <NewChapterWizardModal key={selected.id} bookId={selected.id} /> : null}
              </div></div>
               {chapterList?.length ? <>{search}<div className="entry-list">
                 {matchingChapters?.map((chapter) => <article className="chapter-card" key={chapter.id}><Link className="entry" to={`/book/${selected.id}/chapter/${chapter.id}?resume`}>
                  <span className="entry-icon"><FileText size={19} /></span>
                   <span className="entry-text"><strong>{chapter.title}</strong><small>{chapter.totalPdfPages} PDF pages · {(wordCounts?.data?.[chapter.id] ?? 0).toLocaleString()} Persian words</small>
                     <small>Edited <time dateTime={chapter.updatedAt}>{dateFormat.format(new Date(chapter.updatedAt))}</time></small><Progress chapters={[chapter]} /></span>
                  <span className="entry-resume">Continue editing</span>
                  <ChevronRight size={16} className="entry-arrow" />
                 </Link><ChapterActions chapter={chapter} /></article>)}
                 {!matchingChapters?.length && <p role="status">No chapters match your search.</p>}
               </div></> : chapterList && <div className="blank-note"><FileText size={24} /><h2>No chapters yet</h2><p>Import an English PDF and its Persian DOCX draft to begin.</p><NewChapterWizardModal key={selected.id} bookId={selected.id} /></div>}
            </> : book ? <div className="blank-note"><h1>Book unavailable</h1><Link className="button" to="/">Back to library</Link></div> : <p role="status">Opening book…</p>}
          </> : <>
             <div className="library-title"><h1>Your library</h1><div className="library-actions"><ReadingSettings preferences={preferences} /><ProjectBackup />{books?.data?.length ? <NewBook /> : null}</div></div>
             <StorageQuota />
             {books?.data?.length ? <>{search}<div className="entry-list">
               {matchingBooks?.map((item) => {
                 const chapters = allChapters?.data?.filter(({ bookId }) => bookId === item.id) ?? [];
                 const edited = [item.updatedAt, ...chapters.map(({ updatedAt }) => updatedAt)].sort().at(-1)!;
                 return <article className="chapter-card" key={item.id}><Link className="entry" to={`/book/${item.id}`}>
                   <span className="entry-icon"><BookOpen size={19} /></span><span className="entry-text"><strong>{item.title}</strong><small>{item.author && `${item.author} · `}{chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'}</small>
                     <small>Edited <time dateTime={edited}>{dateFormat.format(new Date(edited))}</time></small><Progress chapters={chapters} /></span><ChevronRight size={16} className="entry-arrow" />
                 </Link>{term && chapters.some(matchesChapter) && <div className="chapter-card-actions">{chapters.filter(matchesChapter).map((chapter) => <Link className="button" key={chapter.id} to={`/book/${item.id}/chapter/${chapter.id}?resume`}>{chapter.title}</Link>)}</div>}</article>;
               })}
               {!matchingBooks?.length && <p role="status">No books or chapters match your search.</p>}
             </div></> : books?.data ? <section className="library-empty" aria-labelledby="empty-title">
              <div className="empty-copy"><div className="entry-icon"><BookOpen size={20} /></div><h2 id="empty-title">Start a translation project</h2><p>Create a book, then import an English PDF and its Persian draft as a chapter.</p><NewBook /></div>
              <div className="specimen" aria-hidden="true">
                <div className="specimen-spread"><div lang="en" dir="ltr"><small>English source</small><span>Between the lines</span><i /><i /></div>
                  <div lang="fa" dir="rtl"><small>ترجمهٔ فارسی</small><span>میان سطرها</span><i /><i /></div></div>
              </div>
            </section> : <p role="status">Opening library…</p>}
          </>}
      </motion.div>
    </main>
  </div>;
}
