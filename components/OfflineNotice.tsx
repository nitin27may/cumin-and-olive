"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/** One plain line while the device has no connection. The live region is always there, so it is announced. */
export function OfflineNotice() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const path = usePathname();
  return (
    <div role="status" data-print="hide" className="sticky top-14 z-[15] lg:top-0">
      {online ? null : (
        <p className="border-b border-warn/30 bg-warnsoft px-4 py-2 text-sm font-semibold text-warn">
          {/* Grocery ticks are queued on the device; nothing else is. */}
          {path === "/groceries" ? "You are offline. Ticks are kept on this device until you reconnect." : "You are offline. Reconnect to open pages and save changes."}
        </p>
      )}
    </div>
  );
}
