/**
 * Arrow-key movement inside a radio group or a tab list, as the WAI-ARIA patterns describe it: the group is one tab stop,
 * arrows move and select, and they wrap at the ends.
 */

/** Where a key leads from `index` among `count` items, or null when the key is not ours to handle. */
export function rovingIndex(key: string, index: number, count: number, role: "radio" | "tab"): number | null {
  if (count === 0 || index < 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  // Tabs sit in a row, so up and down are left to scroll the page. Radios may wrap onto rows, so they take all four.
  const forward = key === "ArrowRight" || (role === "radio" && key === "ArrowDown");
  const back = key === "ArrowLeft" || (role === "radio" && key === "ArrowUp");
  if (!forward && !back) return null;
  return (index + (forward ? 1 : -1) + count) % count;
}

interface KeyEvent {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  target: EventTarget;
  currentTarget: HTMLElement;
  preventDefault: () => void;
}

/** `onKeyDown` for the group's container. Disabled and hidden options are passed over. */
export function onRovingKeyDown(event: KeyEvent, role: "radio" | "tab"): void {
  // Alt and Meta with an arrow is the browser's Back and Forward.
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(`[role="${role}"]`)]
    .filter((item) => !item.disabled && item.getClientRects().length > 0);
  const next = rovingIndex(event.key, items.indexOf(event.target as HTMLButtonElement), items.length, role);
  if (next === null) return;
  event.preventDefault();
  items[next]!.focus();
  items[next]!.click();
}
