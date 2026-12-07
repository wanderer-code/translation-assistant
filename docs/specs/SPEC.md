# SPEC.md — Product & Functional Specification

## 1. Product Overview & Scope
**Product Name (Working):** *Bayan Studio* (English LTR ↔ Persian RTL Translation Post-Editing & Editorial Workspace)  
**Target Users:** Literary and technical translators, book editors, and bilingual proofreaders post-editing AI-assisted Persian book translations against digital English PDF originals.  
**Core Value Proposition:** A calm, distraction-free, 100% client-side CAT (Computer-Assisted Translation) and editorial review studio that eliminates scroll drift, preserves rich DOCX formatting, enforces native Persian typography (Virastar), and delivers offline linguistic intelligence without requiring live API keys or cloud accounts.

### Non-Goals (Out of Scope for v1)
- Cloud sync, user authentication, or real-time multi-user collaboration.
- OCR for scanned/image-only PDFs (source PDFs must contain selectable text; users with scanned PDFs must pre-OCR them externally).
- Direct live LLM API calls during v1 runtime (abstracted via `EnrichmentProvider` for future BYOK support).

---

## 2. Core UX Flows & Workspace Architecture

### 2.1 Project & Chapter Management (Dashboard)
- **Hierarchy:** `Book (Project)` → `Chapter` → `ParagraphPair[]`.
- **Dashboard View:**
  - Displays all Books as clean editorial cards showing title, author, chapter count, aggregate progress bar (`Approved` / `Needs Attention` / `In Progress` / `Untouched`), and last-edited timestamp.
  - Expanding or opening a Book lists its Chapters with individual progress metrics, word counts, and quick actions (Open Workspace, Rename, Export, Delete).
  - Global quick search across book/chapter titles and chapter metadata.
  - **Portability Controls:** One-click `Export Project Backup (.zip / .json)` and `Import Project Backup` with conflict handling (import as new copy or overwrite by ID).

### 2.2 Ingestion & Alignment Flow (New Chapter Wizard)
1. **File Upload:** User selects an English source `.pdf` (or `.docx`/`.txt` fallback) and a pre-translated Persian `.docx`.
2. **PDF Header/Footer & Artifact Cleaning Preview:**
   - System analyzes repeating top/bottom Y-coordinate bands across pages to propose header/footer/page-number stripping rules.
   - User can toggle stripping of headers, footers, page numbers, and hyphenation de-wrapping before committing.
3. **Extraction & Immutable Baseline:**
   - English text is segmented into paragraphs with exact source PDF page references (`pageStart`, `pageEnd`) and basic inline emphasis where detectable. Original PDF binary is stored in IndexedDB for Visual Peek.
   - Persian `.docx` is converted via `mammoth` into structured TipTap/ProseMirror JSON preserving `bold`, `italic`, `headings` (H1–H4), and `bulleted`/`numbered` lists.
   - An immutable copy of the imported Persian paragraphs is saved as the **Original Imported Draft** baseline for Diff comparisons.
4. **Automatic Paragraph & Sentence Alignment:**
   - Paragraphs are paired 1:1 sequentially by default, with a mismatch warning banner if paragraph counts differ.
   - Each paragraph is segmented into sentences using abbreviation-safe rules (preventing false splits on `Dr.`, `Mr.`, `Mrs.`, `Prof.`, `e.g.`, `i.e.`, `et al.`, `vs.`, `Fig. 1.2`, `Ch. 3`, `No. 4`, decimal numbers, and ellipses).
   - Initial sentence links are generated sequentially; uneven sentence counts within a paragraph automatically group trailing sentences into an M:N link rather than dropping text.
5. **Non-Destructive Alignment Repair Mode:**
   - Toggleable from the workspace toolbar (or triggered automatically if import counts mismatch).
   - **Paragraph Operations:** `Split Paragraph` (at cursor/sentence boundary), `Merge with Next`, `Insert Empty Counterpart` (shifts remaining paragraphs in one column down by 1), and `Delete Empty Slot`.
   - **Sentence M:N Operations:** Select 1 or more English sentences and 1 or more Persian sentences within a row and click `Link Selected` to create/update an M:N mapping, or `Split/Merge Sentence Boundary` to fix segmentation errors.
   - All repair operations are non-destructive (no text is ever lost) and support Undo.

### 2.3 Bilingual Synchronized Workspace (Primary UI)
- **Synchronized Paragraph Grid:**
  - Horizontal row layout: English (LTR) on the left, Persian (RTL) on the right (column width ratio adjustable via draggable splitter, default 48% / 52%).
  - Styled as a clean, borderless literary page with generous vertical rhythm and subtle active-row elevation.
  - Because Paragraph *N* English and Paragraph *N* Persian share the same flex/grid row container, **zero scroll drift** is structurally guaranteed regardless of text length differences.
- **Bidirectional Sentence Highlighting:**
  - Clicking any sentence in either column softly highlights that sentence and all mapped counterpart sentence(s) in the opposite column (supporting 1:1, 1:N, N:1, and M:N links).
  - Updating the active sentence immediately updates the **Translation Suggestions Inspector** (if open) and the **Page Indicator**.
- **Rich In-Place Persian Editing:**
  - Active Persian paragraph renders in a full **TipTap (ProseMirror)** RTL editor (`dir="rtl"`).
  - Floating formatting controls for `Bold`, `Italic`, `Heading (H1–H3)`, `Bullet List`, `Ordered List`, and `Clear Formatting`.
  - Full per-paragraph `Undo`/`Redo` plus chapter-level undo for batch operations (Virastar, Alignment Repair).
- **Page Navigation & Visual PDF Peek:**
  - Top bar displays the current English PDF page number (e.g., `Page 14 / 32`) synced to the active/visible paragraph, with a direct jump-to-page input.
  - Toggleable slide-over **Visual PDF Peek Drawer** renders the exact original PDF page via `pdfjs-dist` canvas, automatically navigating when the user moves to a paragraph on a different page, with zoom controls (`Fit Width`, `100%`, `125%`, `150%`).

### 2.4 Static AI Enrichment Pack & Smart Contextual Lookup
- **Built-in "Copy LLM Prompt" Modal:**
  - Extracts the chapter's source sentences with their stable `sentenceId`s.
  - Supports automatic **Chunking** (e.g., 25, 50, or 100 sentences per chunk) for long chapters so users never hit external LLM output limits.
  - Embeds the exact target `EnrichmentPack` JSON schema and strict formatting instructions.
  - Provides one-click `Copy Prompt` per chunk.
- **Enrichment Pack Importer & Validator:**
  - Users can paste JSON or upload one or multiple `.json` chunk files.
  - Validates against the strict Zod / JSON Schema; displays line/field-specific human-readable errors if malformed.
  - Supports **Merge** (combining multiple chunks into the chapter's pack) or **Replace**.
- **Ergonomic Lookup UX (Zero Click-Conflict):**
  - **Single Click on Sentence:** Highlights the aligned sentence pair and updates the collapsible right-hand **Translation Suggestions Inspector**, showing multi-tone Persian alternatives (`faithful`, `fluent_literary`, `concise`, `technical`, `idiomatic`) with optional translator notes, `Copy`, and `Replace Sentence` actions.
  - **Phrase Selection OR `Alt+Click` on an English Word (or subtle hover trigger):** Opens the **Smart Contextual Popover** anchored to the word/phrase with three tabbed/layered sections:
    1. **Phrase / Collocation:** Multi-word expressions from the Enrichment Pack containing the clicked/selected word, with contextual Persian equivalents and register notes.
    2. **Single Word:** Exact word meanings, part of speech, contextual equivalents, and Persian word-formation/terminology suggestions.
    3. **Project Glossary:** Matching termbase entries + a 1-click `+ Save to Glossary` form pre-filled with the English term.

### 2.5 Active Project Glossary (Termbase) & Scratchpad
- **Glossary Scope:** Shared across all chapters in a Book.
- **Entry Structure:** `Source Term` (case-insensitive / lemmatized prefix matching), `Approved Persian Equivalent(s)` (array of 1+ valid translations), `Category/Domain` (optional), and `Usage Notes`.
- **In-Text Integration:**
  - Matched glossary terms in the English source column receive a subtle dotted underline. Hovering or clicking opens a compact tooltip displaying approved Persian equivalents and notes.
  - **Consistency Hint Badge:** If a glossary term appears in the English paragraph and *none* of its approved Persian equivalents (normalized for Arabic/Persian chars and ZWNJ) appear in the Persian paragraph, a subtle amber dot/badge appears in the row gutter. Clicking it lists the missing term(s) with one-click copy.
- **Scratchpad:** Collapsible drawer tab for free-form Book-level and Chapter-level editorial notes (Markdown-lite or plain text with autosave).

### 2.6 Native Persian Orthography Engine (Virastar)
- **Scope:** Run on active paragraph (`Ctrl+Shift+V`) or entire chapter (toolbar button with preview count).
- **Configurable Ruleset (Toggleable in Settings):**
  1. **Character Standardization:** Arabic `ي` (U+064A) → Persian `ی` (U+06CC); Arabic `ك` (U+0643) → Persian `ک` (U+06A9); Arabic digits `٠-٩` → Persian digits `۰-۹` (optional toggle for technical books).
  2. **Half-Space (ZWNJ / U+200C) Rules:**
     - Verbal prefixes: `می ` / `نمی ` → `می‌` / `نمی‌` (preserving standalone words like `می` if followed by punctuation).
     - Plural suffix: ` ها` / ` های` / ` هایی` → `‌ها` / `‌های` / `‌هایی` (avoiding false positives on standalone `ها`).
     - Comparative/superlative suffixes: ` تر` / ` ترین` → `‌تر` / `‌ترین`.
     - Common compound suffixes: ` ای` (indefinite after silent ه, e.g., `خانه ای` → `خانه‌ای`).
  3. **Punctuation & Spacing:** Remove space before `،` `؛` `.` `:` `!` `؟`; ensure single space after; collapse multiple spaces; convert Latin `,` `;` `?` inside Persian runs to `،` `؛` `؟` (while leaving embedded English LTR spans untouched).
  4. **Guillemets:** Convert straight quotes `"..."` around Persian text to `«...»` (configurable toggle).
- **Safety Invariant:** Virastar MUST preserve all TipTap marks (`bold`, `italic`, highlights, comment anchors) and be 100% Undoable via `Ctrl+Z` and inspectable in Diff Mode.

### 2.7 Editorial Workflow: Annotations, Statuses, Search & Diff
- **Unified Selection Bubble Menu (No Popover Collisions):**
  - Selecting text in either pane triggers a single floating bubble menu positioned cleanly above the selection.
  - **Shared Actions:** 4 Highlight color swatches (Yellow, Green, Blue, Pink) + `Add Comment`. Clicking an existing highlight opens a compact swatch switcher + `Remove Highlight`.
  - **English-Only Actions:** `Lookup Phrase` (opens Contextual Popover), `+ Glossary`.
  - **Persian-Only Actions:** `Bold`, `Italic`, `Clear Formatting`.
- **Anchored & Paragraph Comments:**
  - Comments can anchor to a specific text span (highlighted softly when hovered in the Comments inspector) or to a whole paragraph.
  - Support `Edit`, `Resolve / Reopen`, and `Delete`. Resolved comments collapse cleanly.
- **Paragraph Statuses & Filter Bar:**
  - States: `Untouched`, `In Progress`, `Needs Attention`, `Approved`.
  - Top filter bar filters rows by status, `Has Unresolved Comments`, `Has Glossary Warning`, or `Has Highlights`, showing `Showing X of Y paragraphs`.
- **Dual-Pane Search (`Ctrl+F`):**
  - Searches English and Persian simultaneously.
  - Persian search normalizes `ي`/`ی`, `ك`/`ک`, diacritics, and optionally ignores ZWNJ differences so searching `می شود`, `میشود`, and `می‌شود` all match.
  - Shows match count (`3 of 18`), highlights matches in-place, and supports `Enter` / `Shift+Enter` jump-to-match.
- **Word-Level Diff Mode & Version Snapshots:**
  - Toggle `Diff Mode` (`Ctrl+D`) to view word-level insertions (soft green underline/tint) and deletions (soft red strikethrough) in the Persian column.
  - Character-level diffing is strictly forbidden to prevent broken Persian cursive ligatures.
  - Comparison target selector: **Original Imported Draft** (default) or any user-created **Named Version Snapshot** (e.g., "First Pass Complete").

### 2.8 Export Suite
- **Clean RTL Persian `.docx`:** Production-ready Word document preserving headings, bold, italic, bulleted/numbered lists, proper RTL paragraph direction (`w:bidi`), RTL run properties (`w:rtl`) for Persian text, LTR run properties for embedded English/numbers, and configurable Persian font metadata (default `Vazirmatn` or `B Nazanin`).
- **Bilingual Aligned Export (`.docx` & `.html`):** Clean two-column table (Source LTR | Target RTL) with page numbers and optional comments/statuses for editorial review.
- **Markdown Export (`.md`):** Clean Persian Markdown (or bilingual interleaved Markdown).
- **Portable Project Backup (`.zip` / `.json`):** Full book serialization (metadata, chapters, alignments, annotations, glossary, scratchpad, snapshots, enrichment packs, and optional toggle to include/exclude source PDF binaries to manage file size).

---

## 3. UI/UX Design & Keyboard Shortcuts
- **Themes:** `Light (Clean Paper)`, `Sepia (Warm Book Paper)`, `Dark (Low-Glare Slate)` implemented via CSS custom properties.
- **Typography:** `Vazirmatn` for Persian RTL, `Inter` (UI) and `Source Serif 4` (English literary body) bundled/self-hosted or cached cleanly. User sliders for font size (14px–24px), line-height (1.5–2.2), and column ratio.
- **Focus / Zen Mode:** Dims all rows except the active paragraph to ~35% opacity; smoothly restores opacity on hover or navigation.
- **Micro-Interactions:** Framer Motion transitions strictly under 180ms with `prefers-reduced-motion` compliance.

| Shortcut | Action |
|---|---|
| `Alt + Down` / `Alt + Up` | Select next / previous aligned sentence pair |
| `Ctrl/Cmd + Enter` | Mark active paragraph `Approved` & advance to next paragraph |
| `Ctrl/Cmd + D` | Toggle Word-Level Diff Mode |
| `Ctrl/Cmd + F` | Open / focus Dual-Pane Search bar |
| `Ctrl/Cmd + Shift + V` | Run Virastar on active Persian paragraph |
| `Ctrl/Cmd + Shift + P` | Toggle Visual PDF Peek Drawer |
| `Ctrl/Cmd + Shift + F` | Toggle Focus / Zen Mode |
| `Ctrl/Cmd + Z` / `Ctrl/Cmd + Shift + Z` | Undo / Redo (within active editor or chapter batch) |
| `Ctrl/Cmd + /` | Open Keyboard Shortcuts Cheat Sheet modal |
| `Escape` | Close active popover, search bar, or exit Alignment Repair Mode |

---

## 4. Critical Edge Cases & Mitigations
1. **BiDi Text Mixing (English Terms/Numbers Inside Persian RTL):**
   - Embedded English terms (e.g., `API`, `ProseMirror`, `Fig. 2`) or numbers inside Persian RTL paragraphs can jump to the wrong side of punctuation.
   - *Mitigation:* Set `dir="rtl"` and `unicode-bidi: plaintext` or explicit `<bdi>` isolation on Latin runs during rendering/export; Virastar strictly skips Latin/numeric tokens when normalizing punctuation.
2. **PDF Extraction Artifacts:**
   - Soft hyphens across line breaks (`inter-\nnational` → `international`), ligatures (`ﬁ` → `fi`, `ﬂ` → `fl`), repeating running headers/footers, and paragraphs split across two PDF pages.
   - *Mitigation:* Normalize Unicode NFKC ligatures, rejoin line-end hyphens when the next line starts with a lowercase letter, strip detected repeating header/footer Y-bands, and merge cross-page paragraphs when the final line of page *P* lacks terminal punctuation and page *P+1* begins lowercase (recording `pageStart: P, pageEnd: P+1`).
3. **Editing Breaks Sentence Boundaries in Persian:**
   - When the translator edits a Persian paragraph heavily (adding/deleting sentences), static character offsets become stale.
   - *Mitigation:* Persian sentence boundaries are re-segmented live on edit (debounced) or anchored via ProseMirror sentence decorations/marks; if sentence count changes within an edited paragraph, the alignment engine gracefully preserves the paragraph-level sync and flags/adjusts the local sentence link without crashing or corrupting neighboring paragraphs.
4. **Virastar Destroying Rich Formatting & Highlights:**
   - Naive `text.replace(...)` on HTML or plain text wipes out bold, italic, highlights, and comment anchors.
   - *Mitigation:* Virastar operates strictly on individual ProseMirror text nodes via mapped transactions (`tr.insertText`), automatically remapping all inline marks and comment ranges.
5. **IndexedDB Storage Quota & Eviction:**
   - Large books with multi-megabyte PDFs can approach browser storage limits.
   - *Mitigation:* Isolate PDF binary blobs in a dedicated `pdfAssets` table (loaded only on-demand by Visual Peek), display storage usage via `navigator.storage.estimate()`, call `navigator.storage.persist()` on first project creation, and warn users before backups/imports exceed safe thresholds.

---

## 5. Acceptance Criteria (High-Level)
- **AC-1 (Zero Drift):** Scrolling through a 500-paragraph chapter maintains strict horizontal alignment between Paragraph *N* EN and Paragraph *N* FA with 60fps scroll performance.
- **AC-2 (Formatting Round-Trip):** Importing a Persian `.docx` containing H1/H2, bold, italic, and bulleted/numbered lists renders faithfully in TipTap and exports back to a valid RTL `.docx` that opens in Microsoft Word and LibreOffice Writer with RTL directionality (`w:bidi`) intact.
- **AC-3 (Mark-Safe Virastar):** Running Virastar on a paragraph containing bold text, a yellow highlight, and an anchored comment fixes Arabic `ي`/`ك` and `می‌` ZWNJs without losing any mark, and `Ctrl+Z` reverts the entire pass in one step.
- **AC-4 (Persian-Safe Diff):** Diff Mode highlights whole Persian words without ever splitting a connected Persian word mid-ligature.
- **AC-5 (Offline Enrichment):** Generating a prompt via the modal, importing a valid `EnrichmentPack` JSON, clicking a sentence to view tone alternatives, and `Alt+Click`ing a word to inspect collocations/meanings works with zero network requests.
- **AC-6 (Full Portability):** Exporting a Book backup and importing it into a fresh browser profile (incognito window) restores all chapters, formatting, alignments, comments, highlights, glossary, snapshots, enrichment packs, and PDF Visual Peek identically.