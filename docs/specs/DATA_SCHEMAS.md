# DATA_SCHEMAS.md — TypeScript Interfaces, IndexedDB & Enrichment Schema

## 1. Core TypeScript Interfaces

```typescript
import type { JSONContent } from '@tiptap/core';

export type ISOString = string;
export type UUID = string;

export type ParagraphStatus =
  | 'untouched'
  | 'in_progress'
  | 'needs_attention'
  | 'approved';

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';

export type SuggestionTone =
  | 'faithful'
  | 'fluent_literary'
  | 'concise'
  | 'technical'
  | 'idiomatic';

export interface Book {
  id: UUID;
  title: string;
  author?: string;
  sourceLang: 'en';
  targetLang: 'fa';
  scratchpad: string;
  createdAt: ISOString;
  updatedAt: ISOString;
}

export interface Chapter {
  id: UUID;
  bookId: UUID;
  title: string;
  orderIndex: number;
  sourceFileName: string;
  targetFileName: string;
  totalPdfPages: number;
  hasPdfAsset: boolean;
  scratchpad: string;
  paragraphCount: number;
  statusCounts: Record<ParagraphStatus, number>;
  createdAt: ISOString;
  updatedAt: ISOString;
}

export interface PdfAsset {
  chapterId: UUID; // Primary Key (1:1 with Chapter)
  fileName: string;
  mimeType: 'application/pdf';
  byteSize: number;
  data: Blob;
  uploadedAt: ISOString;
}

export interface SentenceNode {
  id: UUID; // Stable ID used by alignment links & enrichment packs (e.g., "p12_s2")
  text: string;
  normalizedText: string; // Lowercased, trimmed, punctuation-normalized for resilient lookup
  startOffset: number; // Character offset within parent paragraph plainText
  endOffset: number;
}

export interface SentenceAlignmentLink {
  id: UUID;
  sourceIds: UUID[]; // 1 or more English SentenceNode IDs
  targetIds: UUID[]; // 1 or more Persian SentenceNode IDs
}

export interface ParagraphPair {
  id: UUID;
  chapterId: UUID;
  orderIndex: number; // Fractional or integer index for fast ordering/inserts

  // Source (English LTR)
  sourceText: string;
  sourceHtml?: string; // Optional basic inline emphasis extracted from PDF
  sourcePageStart: number; // 1-indexed PDF page
  sourcePageEnd: number;
  sourceSentences: SentenceNode[];

  // Target (Persian RTL)
  targetDoc: JSONContent; // Active TipTap/ProseMirror document
  targetPlainText: string; // Cached plain text for fast search, diff, & glossary checks
  targetSentences: SentenceNode[];

  // Immutable Import Baseline (for Diff Mode)
  originalDraftDoc: JSONContent;
  originalDraftPlainText: string;

  // M:N Sentence Mapping
  sentenceLinks: SentenceAlignmentLink[];
  manualAlignment?: boolean; // Preserve explicit link/unlink decisions through Persian editing.
  manualTargetBoundaries?: boolean; // Remap manually edited Persian boundaries through text changes.

  // Editorial State
  status: ParagraphStatus;
  updatedAt: ISOString;
}

export interface AnnotationHighlight {
  id: UUID;
  chapterId: UUID;
  paragraphId: UUID;
  side: 'source' | 'target';
  color: HighlightColor;
  // For source (read-only plain/HTML): exact offsets.
  // For target (TipTap): mirrored in TipTap Highlight mark attrs { highlightId, color }
  startOffset: number;
  endOffset: number;
  quotedText: string;
  createdAt: ISOString;
}

export interface EditorialComment {
  id: UUID;
  bookId: UUID;
  chapterId: UUID;
  paragraphId: UUID;
  side: 'source' | 'target' | 'paragraph';
  anchorId?: UUID; // Links to TipTap CommentAnchor mark or source span
  startOffset?: number; // UTF-16 offsets in the selected pane's plain text.
  endOffset?: number; // For Persian, derived from the live mark. Absent if the anchor text is deleted.
  quotedText?: string;
  body: string;
  resolved: boolean;
  createdAt: ISOString;
  updatedAt: ISOString;
}

export interface GlossaryEntry {
  id: UUID;
  bookId: UUID;
  sourceTerm: string;
  normalizedSourceTerm: string; // Lowercased & trimmed for fast matching
  targetEquivalents: string[]; // 1+ approved Persian translations
  normalizedTargets: string[]; // Virastar/ZWNJ-stripped variants for consistency checking
  category?: string;
  notes?: string;
  createdAt: ISOString;
  updatedAt: ISOString;
}

export interface VersionSnapshot {
  id: UUID;
  chapterId: UUID;
  name: string; // e.g., "First Pass Complete"
  createdAt: ISOString;
  // Map of paragraphId -> plainText (and optional JSONContent) at snapshot time
  paragraphPlainTexts: Record<UUID, string>;
  paragraphDocs?: Record<UUID, JSONContent>;
}

export interface VirastarConfig {
  fixArabicChars: boolean; // ي -> ی, ك -> ک
  fixHalfSpace: boolean; // می‌, ‌ها, ‌تر, ‌ترین, خانه‌ای
  fixPunctuationSpacing: boolean;
  convertLatinPunctuation: boolean; // , ; ? -> ، ؛ ؟ inside Persian runs
  convertQuotesToGuillemets: boolean; // "..." -> «...»
  convertDigitsToPersian: boolean; // 0-9 -> ۰-۹ (default false for technical books)
}

export interface UserPreferences {
  id: 'default';
  theme: 'light' | 'sepia' | 'dark';
  fontSizePx: number; // 14..24
  lineHeight: number; // 1.5..2.2
  columnRatio: number; // 0.35..0.65 (English width fraction)
  virastar: VirastarConfig;
  pdfPeekWidthPx: number;
}
```

---

## 2. M:N Alignment Model Invariants
1. **Row Coupling:** Every `ParagraphPair` represents one synchronized horizontal row. Either `sourceText` or `targetPlainText` may be empty (e.g., after `Insert Empty Counterpart`), but never both simultaneously unless explicitly created during repair.
2. **M:N Link Integrity:**
   - Every `sourceId` in `sentenceLinks` MUST exist in `sourceSentences`.
   - Every `targetId` in `sentenceLinks` MUST exist in `targetSentences`.
   - A sentence ID belongs to at most **one** `SentenceAlignmentLink` (partitioning the bipartite graph into disjoint M:N groups).
3. **Repair Operations:**
   - `Split Paragraph (side)`: Creates a new `ParagraphPair` at `orderIndex + 0.5` (re-normalized to integers), moves trailing sentences/content of `side` into the new row, and shifts/inserts empty counterpart as chosen by user.
   - `Merge with Next (side)`: Concatenates `targetDoc` (or `sourceText`) of Row *N* and Row *N+1*, merges their `sentenceLinks`, and removes the vacated slot.
   - `Re-link Sentences`: Removes selected `sourceIds` and `targetIds` from any existing links, prunes empty links, and inserts one new `SentenceAlignmentLink`.

---

## 3. IndexedDB (`Dexie.js`) Schema

```typescript
import Dexie, { type Table } from 'dexie';

export class BayanDatabase extends Dexie {
  books!: Table<Book, UUID>;
  chapters!: Table<Chapter, UUID>;
  pdfAssets!: Table<PdfAsset, UUID>;
  paragraphs!: Table<ParagraphPair, UUID>;
  highlights!: Table<AnnotationHighlight, UUID>;
  comments!: Table<EditorialComment, UUID>;
  glossary!: Table<GlossaryEntry, UUID>;
  snapshots!: Table<VersionSnapshot, UUID>;
  enrichmentPacks!: Table<StoredEnrichmentPack, UUID>;
  preferences!: Table<UserPreferences, 'default'>;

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
```

---

## 4. Static AI Enrichment Pack (`EnrichmentPack`) Schema

### 4.1 TypeScript Interface
```typescript
export interface SentenceAlternative {
  tone: SuggestionTone;
  translation: string;
  note?: string;
}

export interface SentenceEnrichment {
  sentenceId: string; // Matches SentenceNode.id (e.g., "p0_s0")
  sourceText?: string; // Optional fallback for fuzzy/normalized matching if IDs drift
  alternatives: SentenceAlternative[];
}

export interface CollocationEntry {
  phrase: string; // e.g., "bear the brunt of"
  normalizedPhrase?: string;
  persianEquivalents: string[];
  register?: 'formal' | 'neutral' | 'technical' | 'literary' | 'idiomatic';
  note?: string;
}

export interface LexicalWordEntry {
  word: string; // Base/surface English word (e.g., "brunt")
  lemma?: string;
  pos?: string; // noun, verb, adj, adv, prep
  meanings: string[]; // General Persian meanings
  contextualEquivalents: string[]; // Best fits for this chapter's domain
  wordFormation?: string[]; // Persian derivations/compounds (e.g., "بار اصلی، فشار عمده")
  note?: string;
}

export interface EnrichmentPack {
  schemaVersion: '1.0';
  chapterTitle?: string;
  generatedBy?: string; // e.g., "Claude 3.7 / Gemini 2.5"
  generatedAt?: ISOString;
  sentences: SentenceEnrichment[];
  collocations: CollocationEntry[];
  words: LexicalWordEntry[];
}

export interface StoredEnrichmentPack {
  chapterId: UUID;
  pack: EnrichmentPack;
  updatedAt: ISOString;
}
```

### 4.2 JSON Schema (Draft 2020-12 — Embedded in "Copy LLM Prompt" Modal)
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "BayanEnrichmentPack",
  "type": "object",
  "required": ["schemaVersion", "sentences", "collocations", "words"],
  "additionalProperties": false,
  "properties": {
    "schemaVersion": { "const": "1.0" },
    "chapterTitle": { "type": "string" },
    "generatedBy": { "type": "string" },
    "generatedAt": { "type": "string" },
    "sentences": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["sentenceId", "alternatives"],
        "properties": {
          "sentenceId": { "type": "string", "minLength": 1 },
          "sourceText": { "type": "string" },
          "alternatives": {
            "type": "array",
            "minItems": 1,
            "items": {
              "type": "object",
              "required": ["tone", "translation"],
              "properties": {
                "tone": {
                  "enum": ["faithful", "fluent_literary", "concise", "technical", "idiomatic"]
                },
                "translation": { "type": "string", "minLength": 1 },
                "note": { "type": "string" }
              }
            }
          }
        }
      }
    },
    "collocations": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["phrase", "persianEquivalents"],
        "properties": {
          "phrase": { "type": "string", "minLength": 1 },
          "persianEquivalents": {
            "type": "array",
            "minItems": 1,
            "items": { "type": "string" }
          },
          "register": {
            "enum": ["formal", "neutral", "technical", "literary", "idiomatic"]
          },
          "note": { "type": "string" }
        }
      }
    },
    "words": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["word", "meanings", "contextualEquivalents"],
        "properties": {
          "word": { "type": "string", "minLength": 1 },
          "lemma": { "type": "string" },
          "pos": { "type": "string" },
          "meanings": { "type": "array", "items": { "type": "string" } },
          "contextualEquivalents": { "type": "array", "items": { "type": "string" } },
          "wordFormation": { "type": "array", "items": { "type": "string" } },
          "note": { "type": "string" }
        }
      }
    }
  }
}
```

### 4.3 Concrete EnrichmentPack Example
```json
{
  "schemaVersion": "1.0",
  "chapterTitle": "Chapter 1: Distributed Consensus",
  "sentences": [
    {
      "sentenceId": "p0_s0",
      "sourceText": "Distributed systems must bear the brunt of partial network failures.",
      "alternatives": [
        {
          "tone": "faithful",
          "translation": "سامانه‌های توزیع‌شده باید بار اصلی خطاهای جزئی شبکه را به دوش بکشند."
        },
        {
          "tone": "technical",
          "translation": "سیستم‌های توزیع‌شده ناگزیر به تحمل پیامدهای اصلی اختلالات جزئی شبکه هستند.",
          "note": "Uses standard Persian CS terminology (اختلالات جزئی شبکه)."
        },
        {
          "tone": "concise",
          "translation": "سامانه‌های توزیع‌شده بیشترین آسیب را از قطعی‌های جزئی شبکه می‌بینند."
        }
      ]
    }
  ],
  "collocations": [
    {
      "phrase": "bear the brunt of",
      "persianEquivalents": ["بار اصلیِ ... را به دوش کشیدن", "بیشترین فشارِ ... را تحمل کردن"],
      "register": "idiomatic",
      "note": "Avoid literal translation of 'brunt'."
    }
  ],
  "words": [
    {
      "word": "brunt",
      "lemma": "brunt",
      "pos": "noun",
      "meanings": ["ضربه اصلی", "فشار عمده", "سنگینی بار"],
      "contextualEquivalents": ["بار اصلی", "بیشترین پیامد"],
      "wordFormation": ["فشارپذیری", "تحمل بار اصلی"]
    }
  ]
}
```

---

## 5. Portable Project Backup Format (`.zip` / `.json`)
- **`.zip` Archive Structure (Recommended when PDFs are included):**
  - `manifest.json`: `{ backupVersion: "1.0", exportedAt, appVersion, includesPdfAssets: boolean, bookId }`
  - `book.json`: Full serialized `Book`, `Chapter[]`, `ParagraphPair[]`, `AnnotationHighlight[]`, `EditorialComment[]`, `GlossaryEntry[]`, `VersionSnapshot[]`, `StoredEnrichmentPack[]`.
  - `assets/{chapterId}.pdf`: Raw PDF binaries (omitted if user selects lightweight `.json`-only export).
