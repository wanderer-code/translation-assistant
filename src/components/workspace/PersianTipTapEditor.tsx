import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { Bold, Eraser, Italic, List, ListOrdered, Redo2, Undo2 } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ControlTooltip } from '@/components/ui/tooltip';
import { updateTarget } from '@/engines/segmentation';
import { persianExtensions, readRichText, richRanges } from '@/engines/richText';
import type { TargetEdit } from '@/db/repository';
import type { ParagraphPair } from '@/types/schema';
import { leftToRightRanges, sentenceAtPosition } from './sentencePositions';
import { useEditorial } from './editorialContext';

function directionDecorations(doc: Editor['state']['doc']) {
  const { runs, text } = readRichText(doc);
  const ranges = leftToRightRanges(text);
  return DecorationSet.create(doc, runs.flatMap((run) => ranges.flatMap(({ from, to }) => {
    const start = Math.max(run.start, from);
    const end = Math.min(run.end, to);
    return start < end ? [Decoration.inline(run.position + start - run.start, run.position + end - run.start, { dir: 'ltr' })] : [];
  })));
}

const alignmentKey = new PluginKey<DecorationSet>('sentenceAlignment');
const alignmentDecorations = Extension.create({
  name: 'sentenceAlignment',
  addProseMirrorPlugins: () => [new Plugin<DecorationSet>({
    key: alignmentKey,
    state: {
      init: () => DecorationSet.empty,
      apply(transaction, previous) {
        const replacement: unknown = transaction.getMeta(alignmentKey);
        return replacement instanceof DecorationSet ? replacement : previous.map(transaction.mapping, transaction.doc);
      },
    },
    props: { decorations: (state) => alignmentKey.getState(state) },
  })],
});
const inlineDirection = Extension.create({
  name: 'inlineDirection',
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>('inlineDirection');
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => directionDecorations(state.doc),
        apply: (transaction, previous) => transaction.docChanged ? directionDecorations(transaction.doc) : previous,
      },
      props: { decorations: (state) => key.getState(state) },
    })];
  },
});
const extensions = [...persianExtensions, alignmentDecorations, inlineDirection];

interface Props {
  row: ParagraphPair;
  initialPosition?: number;
  highlights: string[];
  select: (sentenceId: string | null) => void;
  save: (edit: TargetEdit) => void;
  toolbar: HTMLElement | null;
  done: () => void;
}

export function PersianTipTapEditor({ row, initialPosition, highlights, select, save, toolbar, done }: Props) {
  const latest = useRef(row);
  const { registerEditor, search, activeComment } = useEditorial();
  const matches = search.get(row.id);
  const editor = useEditor({
    extensions,
    content: row.targetDoc,
    autofocus: initialPosition ?? 'start',
    editorProps: {
      attributes: { dir: 'rtl', lang: 'fa', class: 'prose-content', 'aria-label': 'Persian paragraph editor', role: 'textbox', 'aria-multiline': 'true' },
      handleClick(view, position, event) {
        const domPosition = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? position;
        select(sentenceAtPosition(view.state.doc, domPosition, latest.current.targetSentences));
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      const edit = updateTarget(latest.current, editor.getJSON());
      latest.current = { ...latest.current, ...edit };
      save(edit);
    },
  });

  useEffect(() => {
    if (!editor) return;
    registerEditor(row.id, editor);
    return () => registerEditor(row.id, null);
  }, [registerEditor, row.id, editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const doc = editor.state.doc;
    const { runs } = readRichText(doc);
    const decorations = latest.current.targetSentences.filter(({ id }) => highlights.includes(id)).flatMap((sentence) =>
      runs.flatMap((run) => {
        const start = Math.max(run.start, sentence.startOffset);
        const end = Math.min(run.end, sentence.endOffset);
        return start < end ? [Decoration.inline(run.position + start - run.start, run.position + end - run.start, { class: 'sentence-selected' })] : [];
      }));
    for (const match of matches ?? []) {
      if (match.side !== 'target') continue;
      for (const range of richRanges(doc, match.from, match.to)) decorations.push(Decoration.inline(range.from, range.to, { class: match.active ? 'search-active' : 'search-hit' }));
    }
    if (activeComment) doc.descendants((node, position) => {
      if (node.isText && node.marks.some((mark) => mark.type.name === 'commentAnchor' && mark.attrs.anchorId === activeComment)) {
        decorations.push(Decoration.inline(position, position + node.nodeSize, { class: 'comment-active' }));
      }
    });
    editor.view.dispatch(editor.state.tr.setMeta(alignmentKey, DecorationSet.create(doc, decorations)).setMeta('addToHistory', false));
  }, [editor, highlights, matches, activeComment]);

  return <div className="editing-persian">
    {editor && toolbar && createPortal(<FormattingBar editor={editor} done={done} />, toolbar)}
    <EditorContent editor={editor} />
  </div>;
}

function FormattingBar({ editor, done }: { editor: Editor; done: () => void }) {
  const heading = ([1, 2, 3] as const).find((level) => editor.isActive('heading', { level }));
  const controls: { label: string; icon: ReactNode; active?: boolean; disabled?: boolean; run: () => boolean }[] = [
    { label: 'Bold', icon: <Bold size={14} />, active: editor.isActive('bold'), run: () => editor.chain().focus().toggleBold().run() },
    { label: 'Italic', icon: <Italic size={14} />, active: editor.isActive('italic'), run: () => editor.chain().focus().toggleItalic().run() },
    { label: 'Bullet list', icon: <List size={15} />, active: editor.isActive('bulletList'), run: () => editor.chain().focus().toggleBulletList().run() },
    { label: 'Numbered list', icon: <ListOrdered size={15} />, active: editor.isActive('orderedList'), run: () => editor.chain().focus().toggleOrderedList().run() },
    { label: 'Clear formatting', icon: <Eraser size={14} />, run: () => editor.chain().focus().unsetMark('bold').unsetMark('italic').clearNodes().run() },
    { label: 'Undo', icon: <Undo2 size={15} />, run: () => editor.chain().focus().undo().run(), disabled: !editor.can().undo() },
    { label: 'Redo', icon: <Redo2 size={15} />, run: () => editor.chain().focus().redo().run(), disabled: !editor.can().redo() },
  ];
  return <div className="formatting-bar" dir="ltr" role="group" aria-label="Persian formatting">
    {controls.map(({ label, icon, active, run, disabled }) => <ControlTooltip key={label} label={label}><button type="button" className="format-control"
      aria-label={label} aria-pressed={active} disabled={disabled}
      onMouseDown={(event) => event.preventDefault()} onClick={run}>{icon}</button></ControlTooltip>)}
    <ControlTooltip label="Paragraph or heading"><select className="format-style" aria-label="Paragraph or heading" value={heading ?? 0}
      onChange={(event) => {
        const level = Number(event.target.value);
        if (level === 1 || level === 2 || level === 3) editor.chain().focus().setHeading({ level }).run();
        else editor.chain().focus().setParagraph().run();
      }}>
      <option value={0}>Text</option><option value={1}>Heading 1</option><option value={2}>Heading 2</option><option value={3}>Heading 3</option>
    </select></ControlTooltip>
    <button type="button" className="button finish-editing" onClick={done}>Done</button>
  </div>;
}
