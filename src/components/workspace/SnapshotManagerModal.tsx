import { useState } from 'react';
import { Modal } from '@/components/ui/dialog';
import type { VersionSnapshot } from '@/types/schema';

export function SnapshotManagerModal({ snapshots, save, remove, busy }: {
  snapshots: VersionSnapshot[]; save: (name: string, id?: string) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>; busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  return <Modal title="Version snapshots" description="Save the Persian draft as a baseline for word-level comparisons."
    trigger={<button className="button">Version snapshots</button>} open={open} onOpenChange={setOpen} busy={busy}>
    <form className="editorial-bar" onSubmit={async (event) => {
      event.preventDefault();
      if (name.trim() && await save(name.trim(), editing)) { setName(''); setEditing(undefined); }
    }}>
      <input className="editorial-input" aria-label="Snapshot name" placeholder="Snapshot name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
      <button className="button" disabled={!name.trim() || busy}>{editing ? 'Save name' : 'Create snapshot'}</button>
      {editing && <button className="button" type="button" onClick={() => { setName(''); setEditing(undefined); }}>Cancel rename</button>}
    </form>
    <ul className="editorial-items">{snapshots.map((snapshot) => <li key={snapshot.id}>
      <strong dir="auto">{snapshot.name}</strong>
      <div className="editorial-bar">
        <button className="text-button" onClick={() => { setEditing(snapshot.id); setName(snapshot.name); }}>Rename</button>
        <button className="text-button" disabled={busy} onClick={async () => {
          if (deleting !== snapshot.id) { setDeleting(snapshot.id); return; }
          if (await remove(snapshot.id)) { setDeleting(undefined); if (editing === snapshot.id) { setEditing(undefined); setName(''); } }
        }}>{deleting === snapshot.id ? 'Confirm delete' : 'Delete'}</button>
        {deleting === snapshot.id && <button className="text-button" onClick={() => setDeleting(undefined)}>Cancel</button>}
      </div>
    </li>)}</ul>
  </Modal>;
}
