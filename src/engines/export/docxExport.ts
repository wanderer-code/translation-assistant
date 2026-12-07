import { AlignmentType, Document, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, type INumberingOptions, type IParagraphOptions } from 'docx';
import type { Node } from '@tiptap/pm/model';
import type { Chapter, EditorialComment, ParagraphPair } from '@/types/schema';
import { persianSchema } from '../richText';
import { statusLabels } from '@/db/editorial';
import { leftToRightRanges } from '@/components/workspace/sentencePositions';

const headings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];

type Numbering = INumberingOptions['config'][number];

function targetParagraphs(row: ParagraphPair, numbering: Numbering[]) {
  const paragraphs: Paragraph[] = [];
  function visit(node: Node, list?: IParagraphOptions, depth = 0) {
    if (node.isTextblock) {
      const children: TextRun[] = [];
      // Find direction across the whole text block, then retain each run's marks.
      const inline = node.textBetween(0, node.content.size, '', '\n');
      const ltr = leftToRightRanges(inline);
      node.forEach((run, offset) => {
        if (run.type.name === 'hardBreak') { children.push(new TextRun({ break: 1 })); return; }
        const text = run.text ?? '';
        const edges = [...new Set([0, text.length, ...ltr.flatMap(({ from, to }) => [from - offset, to - offset]).filter((point) => point > 0 && point < text.length)])].sort((a, b) => a - b);
        edges.slice(1).forEach((end, i) => {
          const start = edges[i];
          const rightToLeft = !ltr.some(({ from, to }) => from <= offset + start && to >= offset + end);
          const bold = run.marks.some(({ type }) => type.name === 'bold');
          const italics = run.marks.some(({ type }) => type.name === 'italic');
          children.push(new TextRun({ text: text.slice(start, end), rightToLeft, bold, boldComplexScript: bold, italics, italicsComplexScript: italics,
            language: { value: 'en-US', bidirectional: 'fa-IR' } }));
        });
      });
      paragraphs.push(new Paragraph({ bidirectional: true, alignment: AlignmentType.JUSTIFIED, ...list,
        heading: node.type.name === 'heading' ? headings[Number(node.attrs.level) - 1] : undefined, children }));
      return;
    }
    if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
      const level = Math.min(depth, 8);
      const reference = `list-${numbering.length}`;
      const ordered = node.type.name === 'orderedList';
      numbering.push({ reference, levels: [{ level, format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET, text: ordered ? `%${level + 1}.` : '•', start: Number(node.attrs.start) || 1,
        alignment: AlignmentType.RIGHT, style: { paragraph: { indent: { right: 360 * (level + 1), hanging: 240 } } } }] });
      node.forEach((item) => item.forEach((child, _, index) => visit(child, index === 0 ? { numbering: { reference, level } } : undefined, depth + 1)));
      return;
    }
    node.forEach((child) => visit(child, undefined, depth));
  }
  visit(persianSchema.nodeFromJSON(row.targetDoc));
  return paragraphs;
}

export type ExportOptions = { status: boolean; comments: boolean };

function sourceParagraph(row: ParagraphPair) {
  const children: TextRun[] = [];
  let cursor = 0;
  function append(text: string, style: { bold?: boolean; italics?: boolean; superScript?: boolean } = {}) {
    text.split('\n').forEach((part, index) => children.push(new TextRun({ text: part, ...style, break: index ? 1 : undefined })));
  }
  for (const mark of row.sourceMarks ?? []) {
    append(row.sourceText.slice(cursor, mark.from));
    append(row.sourceText.slice(mark.from, mark.to), { bold: mark.bold, italics: mark.italic, superScript: mark.superscript });
    cursor = mark.to;
  }
  append(row.sourceText.slice(cursor));
  return new Paragraph({ children, alignment: AlignmentType.JUSTIFIED, heading: row.sourceBlockStyle === 'heading' ? HeadingLevel.HEADING_3 : undefined });
}

export function sourcePages(row: ParagraphPair) {
  return row.sourceText ? `Source p. ${row.sourcePageStart}${row.sourcePageEnd > row.sourcePageStart ? `–${row.sourcePageEnd}` : ''}` : 'No English source';
}

export function exportChapterDocx(chapter: Chapter, rows: ParagraphPair[], comments: EditorialComment[], bilingual: boolean, options: ExportOptions) {
  const numbering: Parameters<typeof targetParagraphs>[1] = [];
  const pairs = rows.map((row) => ({ row, target: targetParagraphs(row, numbering) }));
  const title = new Paragraph({ text: chapter.title, heading: HeadingLevel.TITLE, bidirectional: !bilingual });
  const width = 4500;
  const cell = (children: Paragraph[]) => new TableCell({ width: { size: width, type: WidthType.DXA }, children });
  const table = bilingual && pairs.length ? new Table({ width: { size: width * 2, type: WidthType.DXA }, columnWidths: [width, width], rows: [
    new TableRow({ tableHeader: true, children: [cell([new Paragraph('English source')]), cell([new Paragraph({ text: 'ترجمهٔ فارسی', bidirectional: true })])] }),
    ...pairs.map(({ row, target }) => new TableRow({ children: [cell([
      new Paragraph({ text: `${sourcePages(row)}${options.status ? ` · ${statusLabels[row.status]}` : ''}` }),
      sourceParagraph(row),
      ...(options.comments ? comments.filter(({ paragraphId }) => paragraphId === row.id).flatMap(({ body }) => body.split('\n').map((text) => new Paragraph({ children: [new TextRun({ text, italics: true })] }))) : []),
    ]), cell(target)] })),
  ] }) : undefined;
  const styles = Object.fromEntries(headings.map((_, i) => [`heading${i + 1}`, { run: { font: 'Tahoma', size: 32 - i * 2, bold: true, boldComplexScript: true },
    paragraph: { spacing: { before: 220, after: 100 }, keepNext: true } }]));
  return Packer.toBlob(new Document({ title: chapter.title,
    numbering: { config: numbering }, styles: { default: { ...styles, document: { run: { font: 'Tahoma', size: 24, sizeComplexScript: 24 } } } },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 } } }, children: [title, ...(table ? [table] : pairs.flatMap(({ target }) => target))] }],
  }));
}
