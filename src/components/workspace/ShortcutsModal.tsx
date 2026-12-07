import { Modal } from '@/components/ui/dialog';

const shortcuts = [
  ['Alt + ↑ / ↓', 'Select the previous or next paragraph'],
  ['Ctrl/Cmd + Enter', 'Approve and go to next unapproved'],
  ['Ctrl/Cmd + F', 'Search both languages'],
  ['Ctrl/Cmd + D', 'Toggle comparison'],
  ['Ctrl/Cmd + Shift + F', 'Toggle Zen mode'],
  ['Ctrl/Cmd + Shift + P', 'Toggle Source PDF'],
  ['Ctrl/Cmd + Shift + V', 'Fix Persian typography in the active paragraph'],
  ['Ctrl/Cmd + Z / Shift + Z', 'Undo or redo in the active editor or chapter'],
  ['Alt + F10', 'Focus the text selection toolbar'],
  ['Ctrl/Cmd + /', 'Open keyboard shortcuts'],
];

export function ShortcutsModal({ open, setOpen, returnFocus }: { open: boolean; setOpen: (value: boolean) => void; returnFocus: () => void }) {
  return <Modal title="Keyboard shortcuts" description="Use these shortcuts in a chapter." open={open} onOpenChange={setOpen} returnFocus={returnFocus}>
    <dl className="dialog-form shortcut-list">{shortcuts.map(([keys, action]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{action}</dd></div>)}</dl>
  </Modal>;
}
