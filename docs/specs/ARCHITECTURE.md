# ARCHITECTURE.md — System Design & Engineering Blueprint

## 1. System Topology & Tech Stack
The application is a **100% client-side Static Single-Page Application (SPA)** deployed to GitHub Pages.

### Tech Stack & Justification
| Layer | Choice | Justification |
|---|---|---|
| **Build & Core** | React 19 + TypeScript (strict) + Vite | Fast HMR, strict type safety, configurable `base` path for GitHub Pages subpath hosting. |
| **Routing** | `react-router-dom` (`HashRouter`) | GitHub Pages does not support server-side SPA fallback rewrites without 404 hacks; `HashRouter` guarantees 100% reliable deep-linking on static hosting. |
| **UI & Motion** | Tailwind CSS + `shadcn/ui` (Radix) + Framer Motion | Accessible headless primitives (Popovers, Drawers, Dialogs) with full RTL awareness and lightweight animations. |
| **Rich Text** | TipTap v2 (ProseMirror) | Industry-grade immutable document model, custom marks (highlights, comment anchors, sentence spans), reliable transaction-based Undo/Redo, and native RTL support. |
| **Virtualization** | `@tanstack/react-virtual` | Essential for 500+ paragraph book chapters with dynamic row heights; prevents DOM bloat. |
| **Persistence** | `Dexie.js` (IndexedDB) + `dexie-react-hooks` | Ergonomic indexed queries, live reactive hooks, transactional integrity, and binary Blob support. |
| **Session State** | `Zustand` | Minimal boilerplate for high-frequency ephemeral UI state (active paragraph/sentence, active drawer, diff toggle, search query, selection menu). |
| **File Engines** | `pdfjs-dist`, `mammoth`, `docx`, `jszip` | Mature client-side parsers/generators; `jszip` enables compact portable `.zip` project backups including PDF blobs. |
| **Validation** | `zod` | Runtime schema validation for `EnrichmentPack` JSON imports and Project Backup restores with precise error paths. |
| **Diffing** | `diff-match-patch` (Token-Mode wrapper) | Proven Myers diff algorithm wrapped in a custom word-tokenizer to guarantee Persian ligature safety. |

---

## 2. Component Hierarchy

```text
App (ThemeProvider, TooltipProvider, HashRouter)
├── DashboardPage (Route: "/")
│   ├── TopNav (App Logo, Global Search, Import Backup, Storage Quota Pill, Theme Toggle)
│   ├── BookGrid / BookList
│   │   └── BookCard (Progress Bar, Chapter Count, Export/Backup/Delete Menu)
│   └── BookDetailView (Route: "/book/:bookId")
│       ├── ChapterList (Status Breakdown, Open, Rename, Delete)
│       ├── NewChapterWizardModal (PDF + DOCX Upload → Heuristic Preview → Ingest)
│       └── ProjectGlossaryModal (Book-wide Termbase CRUD)
│
└── WorkspacePage (Route: "/book/:bookId/chapter/:chapterId")
    ├── WorkspaceHeader
    │   ├── Breadcrumb (Book > Chapter) + PageIndicatorJump (e.g., "Pg 14 / 32")
    │   ├── ModeToggles (Diff Mode, Alignment Repair Mode, Focus Mode)
    │   └── ActionTriggers (Virastar Chapter, Enrichment Pack, PDF Peek, Export, Shortcuts)
    ├── EditorialFilterBar (Status Pills, Comments Filter, Glossary Warning Filter, Dual Search Bar)
    ├── MainWorkspaceBody (Split-pane flex/virtualizer container)
    │   ├── VirtualizedParagraphList (@tanstack/react-virtual)
    │   │   └── ParagraphRow (Memoized, data-active, Focus dimming)
    │   │       ├── RowGutter (Index, Page Badge, Status Dot, Comment Count, Glossary Warning)
    │   │       ├── SourceEnglishPane (LTR, Sentence Spans, Glossary Underlines, Highlights, Selection Listener)
    │   │       └── TargetPersianPane (RTL, Lazy TipTap Editor OR DiffViewOverlay OR StaticPreview)
    │   └── ResizableInspectorPanel (Collapsible Right/Side Drawer)
    │       ├── Tab: SuggestionsInspector (Multi-tone alternatives for active sentence)
    │       ├── Tab: CommentsPanel (Anchored + Paragraph comments)
    │       ├── Tab: GlossaryPanel (Book termbase + active paragraph matches)
    │       └── Tab: ScratchpadPanel (Book & Chapter notes)
    ├── VisualPdfPeekDrawer (Slide-over Drawer rendering pdfjs-dist Canvas synced to active page)
    ├── FloatingPortals
    │   ├── UnifiedSelectionBubbleMenu (Highlights, Comment, Format / Lookup / +Glossary)
    │   ├── SmartContextualPopover (Collocations | Single Word | Glossary)
    │   └── Modals (PromptGeneratorModal, EnrichmentImportModal, SnapshotManagerModal, ExportModal, ShortcutsModal)
```

---

## 3. State Management & Persistence Strategy

### Dual-Layer State Architecture
1. **Persisted Domain State (Dexie / IndexedDB):**
   - Source of truth for Books, Chapters, Paragraphs, Alignments, Annotations, Glossary, Snapshots, Enrichment Packs, Scratchpads, and PDF Blobs.
   - Components subscribe selectively via `useLiveQuery` (e.g., subscribing to chapter metadata or paragraph list IDs/statuses, NOT the entire PDF blob).
2. **Ephemeral Workspace UI State (Zustand `useWorkspaceStore`):**
   - `activeParagraphId`, `activeSentenceId`, `hoveredSentenceId`
   - `diffMode: { enabled: boolean; baselineId: 'original' | string }`
   - `alignmentRepairMode: boolean`
   - `focusMode: boolean`
   - `activeDrawerTab: 'suggestions' | 'comments' | 'glossary' | 'scratchpad' | null`
   - `pdfPeekOpen: boolean`, `currentPdfPage: number`
   - `filters: { status: ParagraphStatus | 'all'; hasComments: boolean; hasGlossaryWarning: boolean }`
   - `search: { open: boolean; query: string; matches: SearchMatch[]; activeMatchIndex: number }`
   - `selectionMenu: SelectionMenuState | null`
   - `contextualLookup: ContextualLookupState | null`

### Debounced Autosave & Undo/Redo
- **In-Editor Edits:** TipTap manages real-time keystrokes in memory. Changes flush to Dexie (`paragraphs.update`) after a **400ms debounce** (and immediately on editor blur or `beforeunload`).
- **Undo/Redo:**
  - *Paragraph-level:* Native ProseMirror `History` plugin handles typing, formatting, highlights, and single-paragraph Virastar.
  - *Chapter-level:* A lightweight `ChapterUndoStack` (in Zustand, max 20 entries) stores reversible command payloads for destructive/batch actions: Alignment Split/Merge/Insert and Full-Chapter Virastar.

---

## 4. Core Processing Pipelines

### 4.1 PDF Ingestion & Page-Aware Paragraph Reconstruction
Executed inside a dedicated **Web Worker** (`pdf.worker.ts`) using `pdfjs-dist`:
1. Extract `TextContent` items per page with transform matrices (`x`, `y`, `fontSize`, `fontName`, `hasEOL`).
2. **Header/Footer Detection:** Compute frequency of text blocks appearing in the top 10% and bottom 10% Y-bands across pages (matching digits as `\d+` wildcards). Present detected patterns to the user in the Import Wizard.
3. **Line & Paragraph Clustering:**
   - Sort items by reading order (detecting simple single-column vs. two-column X-band clusters if present).
   - Group lines into paragraphs using vertical gap thresholds (`deltaY > 1.35 * medianLineHeight`) or first-line indentation jumps.
   - Normalize ligatures (`NFKC`) and de-wrap end-of-line soft hyphens (`[a-z]-\n[a-z]`).
   - **Cross-Page Stitching:** If the final paragraph of Page *P* does not end with terminal punctuation (`.`, `?`, `!`, `:`, `”`) and the first paragraph of Page *P+1* starts with a lowercase letter, merge them and tag `pageStart: P, pageEnd: P+1`.
4. Store the raw `ArrayBuffer`/`Blob` in `db.pdfAssets` keyed by `chapterId`.

### 4.2 DOCX Ingestion Pipeline
1. Pass Persian `.docx` `ArrayBuffer` to `mammoth.convertToHtml` with a custom style map preserving `h1`–`h4`, `strong`, `em`, `ul`, `ol`, `li`, and `p`.
2. Sanitize HTML via a strict allowlist (stripping arbitrary Word inline styles, fonts, and empty spacers).
3. Split top-level block elements (`p`, `h1`–`h4`, `ul`, `ol`) into individual paragraph units, converting each into **TipTap/ProseMirror JSON** (`JSONContent`).
4. Deep-clone each paragraph's initial `JSONContent` and plain text into `originalDraft` (immutable).

### 4.3 Segmentation & M:N Alignment Engine
- **Sentence Segmentation:**
  - Uses `Intl.Segmenter('en', { granularity: 'sentence' })` and `Intl.Segmenter('fa', { granularity: 'sentence' })` as the baseline, wrapped in a **Pre/Post-Processing Protector** that masks known abbreviations (`Dr.`, `Mr.`, `Mrs.`, `Ms.`, `Prof.`, `St.`, `Fig.`, `Eq.`, `Ch.`, `No.`, `Vol.`, `e.g.`, `i.e.`, `etc.`, `vs.`, `et al.`, `U.S.`, initials like `J. K.`, and decimal figures `1.2`) before segmentation and unmasks afterward.
- **M:N Alignment Storage:**
  - Each `ParagraphPair` stores `sourceSentences: SentenceNode[]`, `targetSentences: SentenceNode[]`, and `sentenceLinks: SentenceAlignmentLink[]`.
  - Each `SentenceAlignmentLink` maps `sourceIds: string[]` to `targetIds: string[]`.
  - Clicking any `sourceId` looks up all links containing that ID and highlights the union of `sourceIds` and `targetIds`.

### 4.4 Mark-Safe TipTap & Virastar Engine
To guarantee Virastar **never destroys** inline marks (`bold`, `italic`, `highlight`, `commentAnchor`), Virastar does NOT run on raw HTML or full-paragraph plain text. Instead:
1. Traverse the active ProseMirror `doc` (or serialized `JSONContent` for batch chapter mode) visiting every `text` node.
2. For each `text` node, split into directional runs (Persian/Arabic runs vs. Latin/URL/code runs). Apply Virastar regex rules **only to Persian/Arabic runs**, skipping Latin runs.
3. Compute minimal localized edits (offset `from`, `to`, `replacement`) within that text node.
4. For the active TipTap editor, batch all replacements into a **single ProseMirror Transaction** (`tr.insertText(replacement, mappedFrom, mappedTo)` in reverse document order or via `tr.mapping.map()`).
   - **Result:** All existing marks (`bold`, `italic`, `highlight`, `comment`) automatically expand/shrink with the text, and a single `Ctrl+Z` reverts the entire Virastar pass cleanly.

### 4.5 Word-Level Persian Diff Engine
Character-level diffing splits Persian words mid-stem, breaking cursive ligatures (e.g., turning `کتاب` into broken isolated glyphs).
1. **Tokenizer:** Split `baselineText` and `currentText` into atomic tokens preserving whitespace and punctuation: `(\s+|[^\s\u200C]+(?:\u200C[^\s\u200C]+)*|[،؛؟.!:,;«»()[\]"])`. Note that ZWNJ (`\u200C`) stays bound inside its word token so `می‌شود` diffs as a single indivisible word unit.
2. **Token-to-Char Encoding:** Map each unique token to a unique Unicode character (starting at Private Use Area `U+E000` or safe surrogate-free code points, falling back to a chunked map if unique tokens exceed 6,000).
3. **Myers Diff:** Run `diff-match-patch` on the encoded token strings (`diff_main` + `diff_cleanupSemantic`).
4. **Decode & Render:** Map encoded characters back to word tokens and render in a dedicated `DiffViewOverlay` component over the Persian pane (never mutating the TipTap document).

### 4.6 Enrichment Provider Abstraction
```text
EnrichmentProvider (Interface)
  ├── getSentenceSuggestions(chapterId, sentenceId, normalizedSourceText)
  ├── lookupCollocations(chapterId, tokenOrPhrase)
  └── lookupWord(chapterId, word)
        ▲
        ├── StaticJsonEnrichmentProvider (v1: reads from IndexedDB enrichmentPacks table)
        └── [Future] LiveByokEnrichmentProvider (v2: calls user-configured LLM API)
```

### 4.7 RTL DOCX Export Pipeline
Using the `docx` library:
1. Walk each chapter's `ParagraphPair[]` target `JSONContent`.
2. Map TipTap block nodes (`paragraph`, `heading`, `bulletList`, `orderedList`) to `docx.Paragraph` instances with `bidirectional: true` and `alignment: AlignmentType.RIGHT` (or `JUSTIFIED` per user export option).
3. Walk inline text nodes, splitting mixed Persian/Latin segments so:
   - Persian runs get `rightToLeft: true` and configured font (`Vazirmatn` / `B Nazanin`).
   - Embedded Latin/number runs get `rightToLeft: false` to prevent BiDi reversal in Microsoft Word.
   - Bold/italic marks map to `bold: true` / `italics: true`.
4. Pack into a Blob via `Packer.toBlob(doc)` and trigger browser download.

---

## 5. Performance & Storage Strategy
- **Lazy TipTap Editor Mounting (Critical for Large Books):**
  - Mounting 300+ live ProseMirror editors simultaneously consumes hundreds of MB of RAM and causes severe jank.
  - **Pattern:** Inside the virtualized list (`@tanstack/react-virtual`), inactive rows render a lightweight, pixel-identical static React representation of the TipTap `JSONContent` (supporting highlights, sentence clicks, and RTL typography).
  - The moment a user clicks, focuses, or keyboard-navigates into a Persian paragraph, that single row mounts the live `<TipTapEditor/>` seamlessly with zero layout shift (`min-height` matched). When blurred, changes flush to IndexedDB and the row reverts to static rendering after a short grace window (keeping at most 1–2 editors mounted at any time).
- **Blob Isolation:** `pdfAssets` is stored in a separate Dexie table and never joined during dashboard or paragraph queries.
- **Web Workers:** PDF parsing, full-chapter Virastar, and Dual-Pane Search normalization run off the main thread (or in chunked `requestIdleCallback` slices) to keep UI responsiveness under 16ms per frame.