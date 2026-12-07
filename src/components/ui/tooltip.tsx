import * as Tooltip from '@radix-ui/react-tooltip';
import type { ReactElement } from 'react';

export function ControlTooltip({ label, children }: { label: string; children: ReactElement }) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="control-tooltip" sideOffset={5}>{label}</Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root>;
}
