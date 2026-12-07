# TASKS.md — Phased Implementation Roadmap

Each phase is strictly gated. Implementation of Phase *N+1* begins only after all verification checks in Phase *N* pass.

## Phase 1 — Foundation & Core Bilingual Studio (MVP)
- **P1-T1: Project Scaffolding & GitHub Pages Config**
  - Initialize Vite + React + TypeScript (`strict: true`), Tailwind CSS, `shadcn/ui`, `Vazirmatn` + `Inter` + `Source Serif 4` fonts, `HashRouter`, and configurable `base` in `vite.config.ts`.
- **P1-T2: IndexedDB & Domain Layer**
  - Implement `src/types/schema.ts` and `src/db/database.ts` (`BayanDatabase` with Dexie v1 schema) plus repository helpers for CRUD and atomic chapter creation.
- **P1-T3: PDF & DOCX Ingestion Engines**
  - Build `src/engines/pdfIngest.ts` (`pdfjs-dist` worker, header/footer band detector, hyphenation de-wrapper, cross-page stitcher, page tracking).
  - Build `src/engines/docxIngest.ts` (`mammoth` → sanitized HTML → TipTap `JSONContent` + immutable `originalDraft`).
  - Build `src/engines/segmentation.ts` (abbreviation-safe EN/FA sentence segmenter + initial M:N `SentenceAlignmentLink` generator).
- **P1-T4: Minimal Chapter Import Flow**
  - Create `NewChapterWizardModal` supporting PDF + DOCX upload, header/footer strip toggles, and chapter creation into IndexedDB.
- **P1-T5: Synchronized Bilingual Workspace & Virtualized Grid**
  - Build `WorkspacePage`, `VirtualizedParagraphList` (`@tanstack/react-virtual`), resizable split column layout, and `ParagraphRow` (LTR EN left, RTL FA right).
- **P1-T6: Lazy TipTap RTL Rich Editor**
  - Implement `StaticPersianView` (for inactive rows) and `PersianTipTapEditor` (mounted on focus/click) with `dir="rtl"`, floating formatting bar (`Bold`, `Italic`, `H1–H3`, `Lists`, `Clear`), 400ms debounced Dexie autosave, and `Undo`/`Redo`.
- **P1-T7: Bidirectional Sentence Highlighting & Page Navigation**
  - Wire sentence click selection in both panes to highlight M:N mapped counterparts via `useWorkspaceStore`.
  - Add top-bar `PageIndicatorJump` displaying current PDF page and jumping to any page's first paragraph.

### Phase 1 Verification Checklist
- [x] `npm run build` succeeds cleanly with zero TypeScript errors and loads under a non-root `base` path. Verified at `/bayan-studio/` with both PDF workers and bundled fonts.
- [x] Uploading a multi-page English PDF + formatted Persian DOCX creates a chapter with accurate page numbers and preserved bold/italic/headings/lists. Verified with a 12-page PDF, including cleanup toggles, a cross-page paragraph, and an unmatched draft tail.
- [x] Scrolling a 200+ paragraph chapter maintains zero drift and mounts at most 2 TipTap instances concurrently. In the Chromium run, 249 pairs stayed aligned, with at most 19 rows and one TipTap editor mounted.
- [x] Clicking any English or Persian sentence highlights its mapped counterpart(s); editing Persian text persists across page reload; `Ctrl+Z` / `Ctrl+Shift+Z` works reliably. The browser run also verified retry after an IndexedDB quota error and checked that edits left the original draft unchanged.

**Phase 1 integration notes**

- Production Chromium imports of the three supplied Game Theory lessons matched the original English and Persian text in reading order. Lessons 1, 2, and 3 produced 58, 37, and 49 paired blocks with 221, 134, and 181 corresponding sentence or standalone text units. The check also covered source page ranges, sentence highlights, and persistence across reload.
- Page jumps include paragraphs spanning the requested page. When the page has no remaining source text, the workspace shows the nearest source paragraph and identifies the fallback page. Target-only rows have no displayed page reference.
- The browser starts a save before unload and warns while writes are pending. Unload cannot guarantee that an asynchronous IndexedDB transaction commits before the tab closes.
- The architecture specifies TipTap v2. `npm audit --omit=dev` reports that the latest v2 release is affected by [GHSA-cp6q-959q-f8rh](https://github.com/advisories/GHSA-cp6q-959q-f8rh). Proposed spec update: permit TipTap v3.30.4 or newer, subject to re-verifying import, RTL editing, and undo/redo after upgrading.

---

## Phase 2 — Editorial & Linguistic Power Tools
- **P2-T1: Non-Destructive Alignment Repair Mode**
  - Implement paragraph `Split`, `Merge with Next`, `Insert Empty Counterpart`, and interactive M:N sentence `Link Selected` / `Unlink` with chapter-level Undo.
- **P2-T2: Unified Selection Bubble Menu & Multi-Color Highlights**
  - Build custom TipTap `HighlightMark` (4 colors) + source-side offset highlight renderer.
  - Build `UnifiedSelectionBubbleMenu` (zero popover collision, context-aware actions for EN vs. FA, click-existing-highlight to recolor/remove).
- **P2-T3: Anchored & Paragraph Comments**
  - Add TipTap `CommentAnchorMark` and `CommentsPanel` inspector tab with create, edit, resolve/reopen, delete, and click-to-scroll.
- **P2-T4: Paragraph Statuses & Filter Bar**
  - Implement status selector (`Untouched`, `In Progress`, `Needs Attention`, `Approved`) in row gutter, live progress counters on `Chapter`, and `EditorialFilterBar`.
- **P2-T5: Dual-Pane Search**
  - Build Persian/Arabic + ZWNJ-agnostic normalizer (`src/engines/search.ts`), `DualSearchBar` (`Ctrl+F`), match counters, in-text highlight badges, and Next/Prev jump navigation.
- **P2-T6: Word-Level Persian Diff & Version Snapshots**
  - Build `src/engines/persianDiff.ts` (token-encoded `diff-match-patch` preserving ZWNJ and Persian ligatures).
  - Build `DiffViewOverlay` (`Ctrl+D`), `SnapshotManagerModal` (create/rename/delete named snapshots), and baseline selector (`Original Draft` vs. any Snapshot).
- **P2-T7: Mark-Safe Native Persian Virastar Engine**
  - Build `src/engines/virastar.ts` (configurable ruleset skipping embedded Latin runs) and `applyVirastarToTipTap` (single-transaction mapped `tr.insertText` preserving all marks).
  - Add single-paragraph (`Ctrl+Shift+V`) and batch-chapter Virastar actions with Undo support.

### Phase 2 Verification Checklist
- [x] Chromium verified that English and Persian splits preserve text and that splitting the Persian draft preserves bold and the imported baseline. Merge, insert/delete empty counterpart, chapter undo, and M:N links persisted as expected. The test reloaded after linking two English sentences to two Persian sentences.
- [x] Chromium verified one selection bubble, source highlight creation and recoloring, Persian highlight and comment marks, and source comment hover, edit, resolve, and reopen. Highlights and comment anchors survived reload.
- [x] `میشود`, `می‌شود`, and `می شود` each returned the same three matches. Enter advanced the active match. The named snapshot comparison rendered changes at whole-word boundaries, including `می‌شود`.
- [x] Active-paragraph Virastar corrected Arabic `ي`/`ك` and inserted the Persian half-space. Bold, highlight, and comment marks survived the pass, and one `Ctrl+Z` reverted it. Chapter Virastar preview, apply, undo, and redo also passed.

**Phase 2 integration notes**

- TypeScript, ESLint, the production build at `/bayan-studio/`, and the Phase 1 Chromium regression all passed. The 249-row test mounted at most 18 rows and one TipTap editor. All three supplied Game Theory pairs still imported with their verified sentence alignments.
- Browser checks also covered status counts and filtering, snapshot creation, rename and deletion, and the 375 px workspace layout.
- Lookup Phrase, Add to Glossary, and the glossary-warning filter depend on Phase 3 glossary and lookup features. Proposed specification clarification for §2.7 of `SPEC.md` is to schedule those controls with their Phase 3 data and UI.
- Paragraph repair requires a split point outside an annotation that would otherwise span two rows. Proposed specification clarification for §2 of `DATA_SCHEMAS.md` is to define whether a single annotation may span multiple paragraph IDs. Chapter undo history is session-local. The saved chapter remains available after reload.

---

## Phase 3 — Offline AI Enrichment, Glossary & Visual Peek
- **P3-T1: EnrichmentProvider Interface, Zod Validator & Importer**
  - Implement `src/engines/enrichment/provider.ts` (`EnrichmentProvider` + `StaticJsonEnrichmentProvider`), Zod validator matching `EnrichmentPack` schema, and `EnrichmentImportModal` with chunk-merge support and detailed validation error reporting.
- **P3-T2: Built-in "Copy LLM Prompt" Generator**
  - Build `PromptGeneratorModal` with configurable sentence chunk sizes (25/50/100), embedded JSON Schema, and one-click copy per chunk.
- **P3-T3: Translation Suggestions Inspector**
  - Build `SuggestionsInspector` tab synced to the active sentence, displaying tone-tagged alternatives (`faithful`, `fluent_literary`, `concise`, `technical`, `idiomatic`), notes, `Copy`, and `Insert/Replace`.
- **P3-T4: Smart Contextual Lookup Popover**
  - Wire `Alt+Click`, hover trigger, and bubble menu `Lookup Phrase` on English text to open `SmartContextualPopover` with tabs: `Phrase / Collocation`, `Single Word`, and `Project Glossary` (with 1-click `+ Save to Glossary`).
- **P3-T5: Active Project Glossary & Consistency Hints**
  - Build Book-wide `GlossaryPanel` & CRUD modal, dotted-underline highlighter in English source text, hover tooltip, and non-intrusive row-gutter **Consistency Hint** badge when approved Persian equivalents are absent.
- **P3-T6: Scratchpad & Visual PDF Peek Drawer**
  - Implement `ScratchpadPanel` (Book + Chapter tabs with autosave).
  - Implement `VisualPdfPeekDrawer` (`pdfjs-dist` canvas renderer, page sync to active paragraph, zoom controls, lazy Blob loading from `db.pdfAssets`).

### Phase 3 Verification Checklist
- [x] Chromium verified a 28-sentence chapter produced chunks of 25 and 3, then a single chunk at size 50. The copied prompt included the schema used by the importer. Malformed JSON, invalid tone, and an unknown sentence ID showed specific errors. Paste and multiple-file import, merge with an existing pack, and replace passed.
- [x] Clicking a sentence updated its tone alternatives. Copy, replace, insert for an unlinked sentence, and chapter undo passed. `Alt+Click` and the selection menu opened contextual lookup, and Chromium verified all three tabs. Enrichment and glossary interactions made zero network requests.
- [x] Saving a glossary term from lookup underlined the source phrase and surfaced a Consistency Hint. The warning filter, copy action, book-wide sharing, and edit/delete flows passed. The hint cleared when an equivalent matched after Persian normalization.
- [x] PDF Peek rendered the original page from the stored PDF. Chromium verified different canvas pixels for the two pages, page synchronization, zoom, and worker loading under `/bayan-studio/`.

Book and chapter scratchpads survived reload. The book note appeared in a second chapter, which kept its own chapter note. TypeScript, ESLint, the production build, the Phase 1 and 2 Chromium regressions, and fresh imports of all three Game Theory lessons passed.

The importer rejects unknown nested fields and checks sentence IDs against the current chapter. Glossary matching uses case-insensitive terms and common English inflections. Suggestion replacement preserves marks shared across the replaced text. For a sentence spanning multiple rich-text blocks, the inspector offers copying instead of replacing across block boundaries.

---

## Phase 4 — Project Management, Exports & Craft Polish
- **P4-T1: Multi-Book / Multi-Chapter Dashboard**
  - Complete `DashboardPage` and `BookDetailView` with progress bars, last-edited timestamps, quick search, and Storage Quota monitor (`navigator.storage.estimate()`).
- **P4-T2: Export Suite (RTL DOCX, Bilingual, Markdown)**
  - Build `src/engines/export/docxExport.ts` (`docx` library with `bidirectional: true`, mixed-script RTL/LTR run handling, headings, bold/italic, lists).
  - Build `src/engines/export/bilingualExport.ts` (`.docx` & `.html`) and `markdownExport.ts` (`.md`) + `ExportModal`.
- **P4-T3: Portable Project Backup & Restore**
  - Build `src/engines/backup.ts` using `jszip` for full `.zip` (with PDFs) and lightweight `.json` (without PDFs) export/import with Zod validation and ID collision handling.
- **P4-T4: Themes, Typography, Focus Mode & Micro-Interactions**
  - Implement `Light`, `Sepia`, and `Dark` CSS theme tokens, typography controls (font size, line height, column ratio), Focus/Zen mode (`Ctrl+Shift+F`), and subtle Framer Motion transitions (under 180ms).
- **P4-T5: Keyboard Shortcuts & Cheat Sheet**
  - Implement global shortcut manager (`Alt+Up/Down`, `Ctrl+Enter`, `Ctrl+D`, `Ctrl+F`, `Ctrl+Shift+V`, `Ctrl+Shift+P`, `Ctrl+/`) and `ShortcutsModal`.
- **P4-T6: Automated Test Suite & GitHub Pages CI/CD**
  - Write Vitest unit/integration tests covering: Segmentation & M:N Alignment, Mark-Safe Virastar, Word-Level Persian Diff, Enrichment Zod Validation, and RTL DOCX AST generation.
  - Add `.github/workflows/deploy.yml` for automated build, test, and GitHub Pages deployment.

### Phase 4 Verification Checklist
- [x] Microsoft Word opened the Persian `.docx` with 252 RTL paragraphs, three headings, four list paragraphs, and `API (v2.1)` intact. The DOCX XML test verifies bold, italic, and LTR runs for embedded English.
- [x] A full `.zip` restored the book in a fresh Chromium profile, including approval status and a working Visual PDF Peek. Browser checks also covered all five export formats, lightweight JSON copy restore, search, reading settings, shortcuts, and chapter actions.
- [x] All six Vitest tests, lint, and production builds passed. The Phases 1–3 Chromium checks and all three Game Theory import regressions passed on the production build.
- [ ] Confirm the first GitHub Actions deployment after the workflow is pushed to `main` in a repository with Pages configured for GitHub Actions. The workflow YAML and relative-base build were checked locally.
