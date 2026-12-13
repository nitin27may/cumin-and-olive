/**
 * Stands in for a page while the server builds it, so a slow navigation shows at once that something is happening.
 *
 * Put a `loading.tsx` only where no page below it calls `notFound()`: once the fallback is streamed the response is
 * already 200, and an unknown item would no longer answer 404.
 */
export function PageSkeleton({ title }: { title?: string }) {
  return (
    <div role="status" aria-busy="true" className="px-4 pb-8 pt-5">
      {title ? <p className="text-2xl font-bold leading-tight">{title}</p> : <div aria-hidden="true" className="h-7 w-32 animate-pulse rounded-control bg-surface2" />}
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="mt-4 space-y-3">
        <div className="h-11 animate-pulse rounded-control bg-surface2 lg:max-w-xl" />
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-card bg-surface2" />)}
      </div>
    </div>
  );
}
