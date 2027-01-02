"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Link auf einen Abschnitt in einem anderen Reiter, von außen oder auf der Seite selbst: dorthin wechseln (siehe PageTabs) */
export function HashTab({ anchors }: { anchors: Record<string, string> }) {
  const router = useRouter();
  useEffect(() => {
    const go = () => {
      const id = window.location.hash.slice(1);
      if (id && Object.hasOwn(anchors, id)) router.replace(`${anchors[id]}#${id}`);
    };
    go();
    // Next wechselt #Anker ohne hashchange, deshalb zusätzlich der Klick
    const click = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      const id = a.hash.slice(1);
      if (a.getAttribute("href")!.startsWith("#") && Object.hasOwn(anchors, id)) {
        e.preventDefault();
        router.push(`${anchors[id]}#${id}`);
      }
    };
    window.addEventListener("hashchange", go);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("hashchange", go);
      document.removeEventListener("click", click, true);
    };
  }, [anchors, router]);
  return null;
}
