/**
 * Paper cannot be tapped open. Sections marked `data-print="open"` are opened before the browser lays out the page and
 * closed again afterwards, leaving alone any the person had already opened.
 */
export function openForPrint(root: { querySelectorAll: (selector: string) => Iterable<{ open: boolean }> }): () => void {
  const closed = [...root.querySelectorAll('details[data-print="open"]')].filter((d) => !d.open);
  for (const d of closed) d.open = true;
  return () => {
    for (const d of closed) d.open = false;
  };
}
