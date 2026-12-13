"use client";

import { useEffect } from "react";
import { openForPrint } from "@/lib/print";

/** Gets the page ready when the browser prints it. The layout of the printed page is in `app/print.css`. */
export function PrintPreparer() {
  useEffect(() => {
    let restore: (() => void) | null = null;
    const before = () => { restore ??= openForPrint(document); };
    const after = () => { restore?.(); restore = null; };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return null;
}
