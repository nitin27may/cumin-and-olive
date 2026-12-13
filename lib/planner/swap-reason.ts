import type { Candidate, PersonTarget } from "./types";

/** Why a suggestion is offered, in the terms the person chooses by: taste, protein against the current meal, and time. */
export function swapReason(candidate: Candidate, currentProteinG: number | undefined, people: readonly PersonTarget[]): string {
  const parts: string[] = [];
  if (people.some((p) => [...p.liked].some((l) => candidate.ingredients.has(l)))) parts.push("uses an ingredient you like");
  if (candidate.favourite) parts.push("a favourite");
  if (currentProteinG !== undefined) {
    const diff = Math.round(candidate.perServing.protein_g - currentProteinG);
    parts.push(diff >= 2 ? `${diff} g more protein per serving` : diff <= -2 ? `${-diff} g less protein per serving` : "similar protein");
  }
  parts.push(`${candidate.activeMin} min of work`);
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
