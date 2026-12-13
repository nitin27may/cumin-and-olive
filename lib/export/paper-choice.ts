/**
 * The paper size the person last chose, remembered on this device. A4 until they pick Letter. Kept in the browser so it
 * needs no table; a blocked or missing store only means the choice is not remembered.
 */
import type { Paper } from "./schedule-url";

const KEY = "pk-paper";
const CHANGED = "pk:paper";

export function readPaper(): Paper {
  try {
    return localStorage.getItem(KEY) === "letter" ? "letter" : "a4";
  } catch {
    return "a4";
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
