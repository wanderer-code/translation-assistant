import mammoth from 'mammoth';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/core';
import { parseRichBlock, readRichText } from './richText';

export interface ImportedTarget {
  targetDoc: JSONContent;
  targetPlainText: string;
  originalDraftDoc: JSONContent;
  originalDraftPlainText: string;
}

const allowed = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'strong', 'em', 'ul', 'ol', 'li', 'br']);
const discarded = new Set(['script', 'style', 'iframe', 'object', 'template', 'svg', 'math']);
const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const mathNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const drawingNamespace = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';

async function prepareDocx(file: File): Promise<ArrayBuffer> {
  const data = await file.arrayBuffer();
  const archive = await JSZip.loadAsync(data);
  const documentPart = archive.file('word/document.xml');
  if (!documentPart) return data;
  const xml = new DOMParser().parseFromString(await documentPart.async('string'), 'application/xml');
  let changed = false;

  for (const box of Array.from(xml.getElementsByTagNameNS(wordNamespace, 'txbxContent'))) {
    const text = Array.from(box.getElementsByTagNameNS(wordNamespace, 't')).map((node) => node.textContent).join('');
    if (!/^\p{Nd}{1,5}$/u.test(text.trim())) continue;
    // The fallback copy shares the drawing metadata through AlternateContent.
    const drawing = box.closest('anchor, AlternateContent');
    const properties = drawing?.getElementsByTagNameNS(drawingNamespace, 'docPr').item(0);
    if (!/^page\s*(?:number|marker)/i.test(properties?.getAttribute('name') ?? '')) continue;
    box.remove();
    changed = true;
  }

  // Preserve inline symbols stored as simple Word equations in the surrounding paragraph.
  for (const math of Array.from(xml.getElementsByTagNameNS(mathNamespace, 'oMath'))) {
    if (math.parentElement?.namespaceURI !== wordNamespace || math.parentElement.localName !== 'p' ||
        !Array.from(math.children).every((child) => child.namespaceURI === mathNamespace && child.localName === 'r')) continue;
    const text = Array.from(math.getElementsByTagNameNS(mathNamespace, 't')).map((node) => node.textContent).join('');
    if (!text) continue;
    const run = xml.createElementNS(wordNamespace, 'w:r');
    const value = xml.createElementNS(wordNamespace, 'w:t');
    value.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    value.textContent = text;
    run.append(value);
    math.replaceWith(run);
    changed = true;
  }

  if (!changed) return data;
  archive.file('word/document.xml', new XMLSerializer().serializeToString(xml));
  return archive.generateAsync({ type: 'arraybuffer' });
}

function sanitize(node: Node, destination: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    destination.appendChild(document.createTextNode(node.textContent ?? ''));
    return;
  }
  if (!(node instanceof HTMLElement) || discarded.has(node.localName)) return;
  const clean = allowed.has(node.localName) ? document.createElement(node.localName) : destination;
  if (clean !== destination) destination.appendChild(clean);
  if (clean instanceof HTMLOListElement && node instanceof HTMLOListElement && node.hasAttribute('start')) {
    clean.start = node.start;
  }
  node.childNodes.forEach((child) => sanitize(child, clean));
}

export async function ingestDocx(file: File): Promise<ImportedTarget[]> {
  if (!/\.docx$/i.test(file.name) || !file.size) throw new Error('Choose a non-empty Persian DOCX file.');
  let html: string;
  try {
    const result = await mammoth.convertToHtml({ arrayBuffer: await prepareDocx(file) }, {
      styleMap: [1, 2, 3, 4].map((level) => `p[style-name='Heading ${level}'] => h${level}:fresh`),
      ignoreEmptyParagraphs: true,
      convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
    });
    html = result.value;
  } catch {
    throw new Error('This DOCX could not be read. Open it in Word or LibreOffice and save a fresh .docx copy.');
  }
  // Parse into inert template content and rebuild only the permitted nodes and attributes.
  const template = document.createElement('template');
  template.innerHTML = html;
  const clean = document.createElement('div');
  template.content.childNodes.forEach((node) => sanitize(node, clean));
  const paragraphs = Array.from(clean.children).flatMap((block) => {
    if (!(block instanceof HTMLElement)) return [];
    const node = parseRichBlock(block);
    const { text } = readRichText(node);
    if (!text.trim()) return [];
    const doc: JSONContent = node.toJSON();
    return [{ targetDoc: doc, targetPlainText: text, originalDraftDoc: structuredClone(doc), originalDraftPlainText: text }];
  });
  if (!paragraphs.length) throw new Error('The Persian DOCX has no readable paragraphs. Choose a draft containing text.');
  return paragraphs;
}
