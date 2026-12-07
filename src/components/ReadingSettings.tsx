import { useState } from 'react';
import { Modal } from './ui/dialog';
import { defaultPreferences, savePreferences } from '@/db/preferences';
import { storageError } from '@/db/repository';
import type { UserPreferences } from '@/types/schema';

export function ReadingSettings({ preferences = defaultPreferences }: { preferences?: UserPreferences }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  function update(patch: Partial<UserPreferences>) {
    setError('');
    void savePreferences(patch).catch((issue) => setError(storageError(issue, 'save reading settings')));
  }
  return <Modal title="Reading settings" description="Adjust the appearance of both reading panes." open={open} onOpenChange={setOpen}
    trigger={<button className="button">Reading settings</button>}>
    <div className="dialog-form">
      <label className="field">Theme<select className="editorial-input" value={preferences.theme} onChange={(event) => update({ theme: event.target.value as UserPreferences['theme'] })}>
        <option value="light">Light</option><option value="sepia">Sepia</option><option value="dark">Dark</option>
      </select></label>
      <label className="field">Text size <span aria-hidden="true">{preferences.fontSizePx} px</span><input type="range" min={14} max={24} value={preferences.fontSizePx} aria-valuetext={`${preferences.fontSizePx} pixels`} onChange={(event) => update({ fontSizePx: event.target.valueAsNumber })} /></label>
      <label className="field">Line spacing <span aria-hidden="true">{preferences.lineHeight}</span><input type="range" min={1.5} max={2.2} step={.05} value={preferences.lineHeight} onChange={(event) => update({ lineHeight: event.target.valueAsNumber })} /></label>
      <label className="field">English column width <span aria-hidden="true">{Math.round(preferences.columnRatio * 100)}%</span><input type="range" min={35} max={65} value={Math.round(preferences.columnRatio * 100)} aria-valuetext={`${Math.round(preferences.columnRatio * 100)} percent`} onChange={(event) => update({ columnRatio: event.target.valueAsNumber / 100 })} /></label>
      {error && <p className="notice error" role="alert">{error}</p>}
    </div>
  </Modal>;
}
