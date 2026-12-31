"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/** Inhalt eines `<Link>`, der sofort zeigt, dass der Klick angekommen ist (pulsiert, bis die Seite da ist) */
export function LinkPending({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <span className="lp" data-pending={pending || undefined}>
      {children}
    </span>
  );
}
