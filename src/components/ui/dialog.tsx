import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { ControlTooltip } from './tooltip';

interface ModalProps {
  title: string;
  description: string;
  trigger?: ReactNode;
  returnFocus?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy?: boolean;
  children: ReactNode;
}

export function Modal({ title, description, trigger, open, onOpenChange, busy, children, returnFocus }: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content" onInteractOutside={(event) => event.preventDefault()} onCloseAutoFocus={returnFocus ? (event) => { event.preventDefault(); returnFocus(); } : undefined}>
          <div className="dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Description>{description}</Dialog.Description>
          </div>
          <ControlTooltip label="Close dialog"><Dialog.Close className="icon-button dialog-close" aria-label="Close dialog" disabled={busy}><X size={18} /></Dialog.Close></ControlTooltip>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
