"use client";

import { usePathname } from "next/navigation";
import { PageIcon } from "@/components/PageIcon";

/** Symbol der aktuellen Seite im Seitenkopf (components/PageHead.tsx) */
export function CurrentPageIcon() {
  const path = usePathname();
  return <PageIcon path={path} size={22} className="picon picon--head" />;
}
