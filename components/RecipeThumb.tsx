import type { SVGProps } from "react";
import { BlockIcon, JarIcon, LeafIcon, NutIcon, WheatIcon } from "@/components/icons";
import type { RecipeCardData } from "@/lib/filters/recipes";
import { MIN_COLLAGE_PHOTOS } from "@/lib/recipes/thumbs";

/** Whether there is anything to draw: a cover photo, or enough ingredient photos for a collage. */
export const hasPicture = (image: string | null, thumbs: string[]) => image !== null || thumbs.length >= MIN_COLLAGE_PHOTOS;

/**
 * Recipe photo, or a collage of its main ingredients when it has none (three or more photos, see `recipeThumbs`). One or
 * two ingredient photos never stand in for a dish: a lone romaine leaf is not a falafel bowl.
 *
 * With neither it draws nothing, so no card reserves a photo's height for a blank block. The hidden marker lets
 * `globals.css` restore the top padding of a card that relied on the photo for it.
 */
export function RecipeThumb({ image, thumbs, className = "" }: { image: string | null; thumbs: string[]; label?: string; className?: string }) {
  if (!hasPicture(image, thumbs)) return <span data-no-photo hidden />;
  const frame = `flex items-center justify-center overflow-hidden bg-primarysoft ${className}`;
  if (image) return <div className={frame}><img src={image} alt="" loading="lazy" className="size-full object-cover" /></div>;
  const shown = thumbs.length === 3 ? thumbs : thumbs.slice(0, 4);
  return (
    <div className={`${frame} grid grid-cols-2 grid-rows-2 gap-px`} aria-hidden="true">
      {shown.map((f, i) => (
        <img key={f} src={f} alt="" loading="lazy" className={`size-full min-h-0 object-cover ${shown.length === 3 && i === 0 ? "row-span-2" : ""}`} />
      ))}
    </div>
  );
}

function Line({ d, ...props }: SVGProps<SVGSVGElement> & { d: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      <path d={d} />
    </svg>
  );
}
const BowlIcon = (p: SVGProps<SVGSVGElement>) => <Line {...p} d="M3 10h14a7 7 0 01-14 0zM7 17h6M8 3v4M12 3v4" />;
const CupIcon = (p: SVGProps<SVGSVGElement>) => <Line {...p} d="M5 4h10l-1.5 13h-7zM5.7 9h8.6" />;

const COURSE_ICONS = {
  main: BowlIcon,
  side: LeafIcon,
  bread: WheatIcon,
  accompaniment: JarIcon,
  snack: NutIcon,
  drink: CupIcon,
};

/**
 * The stand-in on a recipe card without a picture: a small course icon on a cuisine tint. Teal and amber only, because the
 * other tints mean a state. Decorative: the course and cuisine are written on the card.
 */
export function CourseTile({ course, cuisine }: Pick<RecipeCardData, "course" | "cuisine">) {
  const Icon = course ? COURSE_ICONS[course] : BlockIcon;
  const tint = cuisine === "indian" || cuisine === "indian-fusion" ? "bg-accentsoft text-accent" : "bg-primarysoft text-primary";
  return (
    <span className={`flex size-11 shrink-0 items-center justify-center self-start rounded-control ${tint}`} data-course={course ?? "part"} aria-hidden="true">
      <Icon className="size-6" />
    </span>
  );
}
