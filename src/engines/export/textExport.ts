import type { Node } from '@tiptap/pm/model';
import type { Chapter, EditorialComment, ParagraphPair } from '@/types/schema';
import { statusLabels } from '@/db/editorial';
import { persianSchema } from '../richText';
import type { ExportOptions } from './docxExport';

const html = (text: string) => text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const markdown = (text: string) => text.replace(/[\\`*_{}[\]()#+\-.!<>|]/g, '\\$&');
const sourcePage = (row: ParagraphPair) => row.sourceText ? `p. ${row.sourcePageStart}${row.sourcePageEnd > row.sourcePageStart ? `–${row.sourcePageEnd}` : ''}` : 'No English source';

function renderHtml(node: Node): string {
  if (node.isText) return node.marks.reduce((content, { type }) => type.name === 'bold' ? `<strong>${content}</strong>` : type.name === 'italic' ? `<em>${content}</em>` : content, html(node.text ?? ''));
  if (node.type.name === 'hardBreak') return '<br>';
  const children: string[] = [];
  node.forEach((child) => children.push(renderHtml(child)));
  const tags: Record<string, string> = { paragraph: 'p', heading: `h${Math.max(1, Math.min(4, Number(node.attrs.level) || 1))}`, bulletList: 'ul', orderedList: 'ol', listItem: 'li' };
  const tag = tags[node.type.name];
  const attrs = tag === 'ol' ? ` start="${Number(node.attrs.start) || 1}"` : '';
  return tag ? `<${tag}${attrs}>${children.join('')}</${tag}>` : children.join('');
}

function renderMarkdown(node: Node): string {
  if (node.isText) {
    const value = markdown(node.text ?? '');
    const [, leading, core, trailing] = /^(\s*)(.*?)(\s*)$/s.exec(value)!;
    if (!core) return value;
    return leading + node.marks.reduce((content, { type }) => type.name === 'bold' ? `**${content}**` : type.name === 'italic' ? `*${content}*` : content, core) + trailing;
  }
  if (node.type.name === 'hardBreak') return '  \n';
  const children: string[] = [];
  node.forEach((child) => children.push(renderMarkdown(child)));
  switch (node.type.name) {
    case 'heading': return `${'#'.repeat(Math.max(1, Math.min(4, Number(node.attrs.level) || 1)))} ${children.join('')}`;
    case 'bulletList':
    case 'orderedList': return children.map((text, i) => {
      const prefix = node.type.name === 'bulletList' ? '- ' : `${(Number(node.attrs.start) || 1) + i}. `;
      return prefix + text.replace(/\n(?=.)/g, `\n${' '.repeat(prefix.length)}`);
    }).join('\n');
    case 'listItem': return children.join('\n');
    case 'doc': return children.join('\n\n');
    default: return children.join('');
  }
}

function sourceHtml(row: ParagraphPair) {
  let offset = 0;
  const runs = (row.sourceMarks ?? []).map((mark) => {
    const gap = html(row.sourceText.slice(offset, mark.from));
    let text = html(row.sourceText.slice(mark.from, mark.to));
    offset = mark.to;
    if (mark.bold) text = `<strong>${text}</strong>`;
    if (mark.italic) text = `<em>${text}</em>`;
    if (mark.superscript) text = `<sup>${text}</sup>`;
    return gap + text;
  }).join('') + html(row.sourceText.slice(offset));
  return row.sourceBlockStyle === 'heading' ? `<h3>${runs}</h3>` : row.sourceBlockStyle === 'list-item' ? `<ul class="source-list"><li>${runs}</li></ul>` : `<p>${runs}</p>`;
}

export function exportBilingualHtml(chapter: Chapter, rows: ParagraphPair[], comments: EditorialComment[], options: ExportOptions) {
  const content = rows.map((row) => `<tr><td lang="en" dir="ltr"><small>${sourcePage(row)}${options.status ? ` · ${statusLabels[row.status]}` : ''}</small>${sourceHtml(row)}${
    options.comments ? comments.filter(({ paragraphId }) => paragraphId === row.id).map(({ body }) => `<aside dir="auto">${html(body)}</aside>`).join('') : ''}</td><td lang="fa" dir="rtl">${renderHtml(persianSchema.nodeFromJSON(row.targetDoc))}</td></tr>`).join('\n');
  return new Blob([`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${html(chapter.title)}</title><style>body{margin:2rem auto;padding:0 1rem;max-width:72rem;font:16px/1.65 Georgia,serif}table{width:100%;table-layout:fixed;border-collapse:collapse}td,th{border:1px solid #ccc;padding:.8rem;vertical-align:top;overflow-wrap:anywhere}td{text-align:justify;white-space:pre-wrap}td[lang=fa]{font-family:Tahoma,serif}p,h3{margin:.25rem 0}small,aside{display:block;color:#555}aside{border-inline-start:2px solid #bbb;padding-inline-start:.5rem;white-space:pre-wrap}.source-list{list-style:none;padding-inline-start:0}</style><h1>${html(chapter.title)}</h1><table><thead><tr><th>English source</th><th lang="fa" dir="rtl">ترجمهٔ فارسی</th></tr></thead><tbody>${content}</tbody></table></html>`], { type: 'text/html;charset=utf-8' });
}

export function exportChapterMarkdown(chapter: Chapter, rows: ParagraphPair[], bilingual: boolean) {
  return new Blob([`# ${markdown(chapter.title)}\n\n`, rows.map((row) => {
    const target = renderMarkdown(persianSchema.nodeFromJSON(row.targetDoc));
    return bilingual && row.sourceText ? `> ${markdown(row.sourceText).replace(/\n/g, '\n> ')}\n\n${target}` : target;
  }).filter(Boolean).join('\n\n'), '\n'], { type: 'text/markdown;charset=utf-8' });
}
