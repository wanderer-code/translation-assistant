import { useState } from 'react';
import type { TextAnchor } from '@/db/editorial';
import type { EditorialComment } from '@/types/schema';

export function CommentsPanel({ comments, rowId, anchor, save, change, jump, highlight, busy }: {
  comments: EditorialComment[]; rowId: string | null; anchor: TextAnchor | null;
  save: (rowId: string, body: string, anchor?: TextAnchor) => Promise<boolean>;
  change: (id: string, edit: { body?: string; resolved?: boolean } | null) => Promise<boolean>;
  jump: (rowId: string) => void; highlight: (id: string | null) => void; busy: boolean;
}) {
  const [body, setBody] = useState('');
  const [editing, setEditing] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const [resolved, showResolved] = useState(false);
  const visible = comments.filter((comment) => resolved || !comment.resolved);
  return <section aria-label="Comments">
    {(rowId || editing) && <form className="comment-composer" onSubmit={async (event) => {
      event.preventDefault();
      if (!body.trim() || busy) return;
      if (editing ? await change(editing, { body: body.trim() }) : rowId && await save(rowId, body.trim(), anchor ?? undefined)) {
        setBody(''); setEditing(undefined);
      }
    }}>
      {anchor && !editing && <blockquote dir="auto">{anchor.text}</blockquote>}
      <textarea className="editorial-input" aria-label={editing ? 'Edit comment' : 'New comment'} placeholder={anchor ? 'Comment on selection' : 'Comment on paragraph'} dir="auto" value={body} onChange={(event) => setBody(event.target.value)} />
      <div className="editorial-bar"><button className="button" disabled={busy || !body.trim()}>{editing ? 'Save comment' : 'Add comment'}</button>
        {editing && <button type="button" className="text-button" onClick={() => { setEditing(undefined); setBody(''); }}>Cancel edit</button>}</div>
    </form>}
    {!rowId && !editing && <p>Select a paragraph or text to add a comment.</p>}
    <label><input type="checkbox" checked={resolved} onChange={(event) => showResolved(event.target.checked)} /> Show resolved</label>
    <ul className="editorial-items">{visible.map((comment) => <li key={comment.id}
      onMouseEnter={() => highlight(comment.id)} onMouseLeave={() => highlight(null)} onFocus={() => highlight(comment.id)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) highlight(null); }}>
      <button className="text-button comment-jump" onClick={() => jump(comment.paragraphId)}>{comment.quotedText || 'Jump to paragraph'}</button>
      <p dir="auto">{comment.body}</p>
      <div className="editorial-bar">
        <button className="text-button" disabled={busy} onClick={() => { setEditing(comment.id); setBody(comment.body); }}>Edit</button>
        <button className="text-button" disabled={busy} onClick={() => void change(comment.id, { resolved: !comment.resolved })}>{comment.resolved ? 'Reopen' : 'Resolve'}</button>
        <button className="text-button" disabled={busy} onClick={async () => {
          if (deleting === comment.id) { if (await change(comment.id, null)) { setDeleting(undefined); if (editing === comment.id) { setEditing(undefined); setBody(''); } } }
          else setDeleting(comment.id);
        }}>{deleting === comment.id ? 'Confirm delete' : 'Delete'}</button>
        {deleting === comment.id && <button className="text-button" onClick={() => setDeleting(undefined)}>Cancel</button>}
      </div>
    </li>)}</ul>
  </section>;
}
