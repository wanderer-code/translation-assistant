export function placeContextualTool(element: HTMLElement, anchor: DOMRect, preferBelow = false) {
  const viewport = document.querySelector('.paragraph-scroll')?.getBoundingClientRect();
  const top = Math.max(8, viewport?.top ?? 0) + 4;
  const bottom = Math.min(window.visualViewport?.height ?? innerHeight, viewport?.bottom ?? innerHeight) - 8;
  if (element.classList.contains('contextual-popover')) element.style.maxHeight = `${Math.max(100, bottom - top)}px`;
  const { width, height } = element.getBoundingClientRect();
  const above = anchor.top - top - 8;
  const below = bottom - anchor.bottom - 8;
  const lower = below >= height && (preferBelow || above < height || below > above);
  let x = (anchor.left + anchor.right - width) / 2;
  let y = lower ? anchor.bottom + 8 : anchor.top - height - 8;
  if (above < height && below < height) {
    if (innerWidth - anchor.right >= width + 16 || anchor.left >= width + 16) {
      x = innerWidth - anchor.right >= anchor.left ? anchor.right + 8 : anchor.left - width - 8;
      y = anchor.top;
    } else {
      y = below >= above ? bottom - height : top;
    }
  }
  element.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, x))}px`;
  element.style.top = `${Math.max(top, Math.min(bottom - height, y))}px`;
}
