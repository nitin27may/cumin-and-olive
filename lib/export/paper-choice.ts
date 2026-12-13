/**
 * The paper size the person last chose, remembered on this device. The household's size until they pick one. Kept in the browser so it
 * needs no table; a blocked or missing store only means the choice is not remembered.
 */
import type { Paper } from "./schedule-url";

const KEY = "pk-paper";
const CHANGED = "pk:paper";

/** Null until this device has chosen, so the household's paper applies. */
export function readPaper(): Paper | null {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "letter" || saved === "a4" ? saved : null;
  } catch {
    return null;
  }
}

export function savePaper(paper: Paper): void {
  try {
    localStorage.setItem(KEY, paper);
  } catch {
    /* storage can be blocked */
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribePaper(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}
