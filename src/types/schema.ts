import type { JSONContent } from '@tiptap/core';

export type ISOString = string;
export type UUID = string;
export type ParagraphStatus = 'untouched' | 'in_progress' | 'needs_attention' | 'approved';
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';
export type SourceMark = { from: number; to: number; bold?: boolean; italic?: boolean; superscript?: boolean };
export type SourceBlockStyle = 'heading' | 'list-item';
export type SuggestionTone = 'faithful' | 'fluent_literary' | 'concise' | 'technical' | 'idiomatic' | 'precision_faithful' | 'academic_formal' | 'smooth_faithful' | 'engaging_lecture' | 'refined_nonfiction' | 'pedagogical_clarity' | 'modern_popular_science' | 'intellectual_essayist' | 'plain_language' | 'journalistic_analytical' | 'warm_conversational' | 'cultural_transcreation';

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
  chapterId: UUID;
  fileName: string;
  mimeType: 'application/pdf';
  byteSize: number;
  data: Blob;
  uploadedAt: ISOString;
}

export interface SentenceNode {
  id: UUID;
  text: string;
  normalizedText: string;
  startOffset: number;
  endOffset: number;
}

export interface SentenceAlignmentLink {
  id: UUID;
  sourceIds: UUID[];
  targetIds: UUID[];
}

export interface ParagraphPair {
  id: UUID;
  chapterId: UUID;
  orderIndex: number;
  sourceText: string;
  sourceHtml?: string;
  sourceMarks?: SourceMark[];
  sourceBlockStyle?: SourceBlockStyle;
  sourcePageStart: number;
  sourcePageEnd: number;
  sourceSentences: SentenceNode[];
  targetDoc: JSONContent;
  targetPlainText: string;
  targetSentences: SentenceNode[];
  originalDraftDoc: JSONContent;
  originalDraftPlainText: string;
  sentenceLinks: SentenceAlignmentLink[];
  manualAlignment?: boolean;
  manualTargetBoundaries?: boolean;
  status: ParagraphStatus;
  updatedAt: ISOString;
}

export interface AnnotationHighlight {
  id: UUID;
  chapterId: UUID;
  paragraphId: UUID;
  side: 'source' | 'target';
  color: HighlightColor;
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
  anchorId?: UUID;
  startOffset?: number;
  endOffset?: number;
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
  normalizedSourceTerm: string;
  targetEquivalents: string[];
  normalizedTargets: string[];
  category?: string;
  notes?: string;
  createdAt: ISOString;
  updatedAt: ISOString;
}

export interface VersionSnapshot {
  id: UUID;
  chapterId: UUID;
  name: string;
  createdAt: ISOString;
  paragraphPlainTexts: Record<UUID, string>;
  paragraphDocs?: Record<UUID, JSONContent>;
}

export interface VirastarConfig {
  fixArabicChars: boolean;
  fixHalfSpace: boolean;
  fixPunctuationSpacing: boolean;
  convertLatinPunctuation: boolean;
  convertQuotesToGuillemets: boolean;
  convertDigitsToPersian: boolean;
}

export interface UserPreferences {
  id: 'default';
  gameTheoryInstalled?: boolean;
  gameTheoryEnrichmentVersion?: number;
  theme: 'light' | 'sepia' | 'dark';
  fontSizePx: number;
  lineHeight: number;
  columnRatio: number;
  virastar: VirastarConfig;
  pdfPeekWidthPx: number;
}

export interface SentenceAlternative {
  tone: SuggestionTone;
  translation: string;
  note?: string;
}

export interface SentenceEnrichment {
  sentenceId: string;
  sourceText?: string;
  alternatives: SentenceAlternative[];
  note?: string;
}

export interface CollocationEntry {
  phrase: string;
  normalizedPhrase?: string;
  persianEquivalents: string[];
  register?: 'formal' | 'neutral' | 'technical' | 'literary' | 'idiomatic';
  note?: string;
}

export interface LexicalWordEntry {
  word: string;
  lemma?: string;
  pos?: string;
  meanings: string[];
  contextualEquivalents: string[];
  wordFormation?: string[];
  note?: string;
}

export interface EnrichmentPack {
  schemaVersion: '1.0';
  chapterTitle?: string;
  generatedBy?: string;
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
