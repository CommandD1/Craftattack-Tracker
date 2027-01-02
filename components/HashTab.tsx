"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Link auf einen Abschnitt, der inzwischen in einem anderen Reiter steht: dorthin wechseln (siehe PageTabs) */
export function HashTab({ anchors }: { anchors: Record<string, string> }) {
  const router = useRouter();
  useEffect(() => {
    const go = () => {
      const id = window.location.hash.slice(1);
      if (id && Object.hasOwn(anchors, id)) router.replace(`${anchors[id]}#${id}`);
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, [anchors, router]);
  return null;
}
