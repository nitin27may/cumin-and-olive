import type { InputHTMLAttributes } from "react";
import { CheckIcon } from "@/components/icons";

/**
 * A 24 px checkbox for list rows. The native one is a filled grey square in the dark theme, which reads as disabled,
 * so this draws its own box: an outline when empty, filled with a check when ticked.
 */
export function Tick(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  return (
    <span className="relative inline-flex size-6 shrink-0">
      <input {...props} type="checkbox" className="peer size-6 cursor-pointer appearance-none rounded-md border-2 border-strong bg-transparent checked:border-primary checked:bg-primary disabled:cursor-not-allowed disabled:opacity-50" />
      <CheckIcon className="pointer-events-none absolute left-1 top-1 size-4 text-primaryfg opacity-0 peer-checked:opacity-100" />
    </span>
  );
}
