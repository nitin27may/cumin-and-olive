/**
 * Says that the list is filtered because of the person's saved default, which otherwise looks like filters that switched
 * themselves on. Shown only while the view on screen is exactly the saved one.
 */
export function SavedViewNote({ savedDefault, query, onClear }: { savedDefault: string | null; query: string; onClear: () => void }) {
  if (!savedDefault || query !== savedDefault) return null;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted">
      <span>Your saved view is on.</span>
      <button type="button" onClick={onClear} className="min-h-11 font-semibold text-primary underline-offset-2 hover:underline">Show everything</button>
    </p>
  );
}
