/** How many cards one press of "Show more" adds. Divisible by the one, two and three column grids. */
export const PAGE_SIZE = 36;

/** Pages to show for a `page` query value, kept between one and as many as the list needs. */
export function pageCount(value: string | null, total: number, size = PAGE_SIZE): number {
  const wanted = value !== null && /^\d{1,4}$/.test(value) ? Number(value) : 1;
  return Math.min(Math.max(wanted, 1), Math.max(Math.ceil(total / size), 1));
}

export function visiblePage<T>(items: readonly T[], pages: number, size = PAGE_SIZE): T[] {
  return items.slice(0, pages * size);
}
