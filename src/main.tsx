import { StrictMode, Suspense, lazy, use, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Provider as TooltipProvider } from '@radix-ui/react-tooltip';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/source-serif-4/wght.css';
import '@fontsource-variable/source-serif-4/wght-italic.css';
import '@fontsource-variable/vazirmatn/wght.css';
import './styles.css';
import { useLocalQuery } from '@/db/useLocalQuery';
import { db } from '@/db/database';
import { savePreferences } from '@/db/preferences';
import { installBundledLibrary } from '@/db/bundledLibrary';

function StudioTheme() {
  const preferences = useLocalQuery(() => db.preferences.get('default'), []);
  const theme = preferences?.data?.theme;
  useEffect(() => { document.documentElement.dataset.theme = theme ?? 'light'; }, [theme]);
  useEffect(() => {
    const current = preferences?.data;
    if (current?.fontSizePx === 18 && current.lineHeight === 1.75) void savePreferences({ fontSizePx: 16, lineHeight: 1.85 });
  }, [preferences?.data]);
  return null;
}

const LibraryPage = lazy(() => import('@/pages/Library').then(({ LibraryPage }) => ({ default: LibraryPage })));
const WorkspacePage = lazy(() => import('@/pages/Workspace').then(({ WorkspacePage }) => ({ default: WorkspacePage })));

const bundledLibrary = installBundledLibrary().then(() => true, () => false);

function StudioRoutes() {
  const libraryReady = use(bundledLibrary);
  return <>
    {!libraryReady && <p className="notice error" role="alert">Could not load the bundled book. <button className="button" onClick={() => window.location.reload()}>Retry</button></p>}
    <Routes>
      <Route path="/" element={<LibraryPage />} />
      <Route path="/book/:bookId" element={<LibraryPage />} />
      <Route path="/book/:bookId/chapter/:chapterId" element={<WorkspacePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </>;
}

const root = document.getElementById('root');
if (!root) throw new Error('The studio could not start.');

createRoot(root).render(
  <StrictMode>
    <TooltipProvider>
      <StudioTheme />
      <HashRouter>
        <Suspense fallback={<p className="route-loading" role="status">Opening Bayan Studio…</p>}>
          <StudioRoutes />
        </Suspense>
      </HashRouter>
    </TooltipProvider>
  </StrictMode>,
);
