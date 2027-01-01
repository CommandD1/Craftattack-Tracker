"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { LinkPending } from "@/components/LinkPending";
import { PageIcon } from "@/components/PageIcon";

/**
 * „Mehr“ in der Reiterleiste. Die Leiste scrollt auf dem Handy seitlich und ist maskiert; ein Menü darin wurde
 * abgeschnitten. Deshalb hängt das Menü am Body: am Handy als Blatt von unten mit gesperrter Seite dahinter,
 * am Desktop unter dem Knopf (schließt beim Scrollen).
 */
export function MoreMenu({ items }: { items: { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const sheet = typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    const root = document.documentElement;
    const prev = root.style.overflow;
    if (sheet) root.style.overflow = "hidden";
    else window.addEventListener("scroll", close, { passive: true });
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("scroll", close);
      root.style.overflow = prev;
    };
  }, [open, sheet]);

  const toggle = () => {
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.min(r.left, innerWidth - 200), top: r.bottom + 4 });
    setOpen((o) => !o);
  };

  return (
    <>
      <button ref={btn} type="button" className="more-btn" aria-expanded={open} aria-haspopup="menu" onClick={toggle}>
        Mehr
      </button>
      {open &&
        createPortal(
          <div className="more-layer" data-sheet={sheet || undefined} onClick={() => setOpen(false)}>
            <div className="more-pop" role="menu" style={sheet || !pos ? undefined : { left: pos.left, top: pos.top }} onClick={(e) => e.stopPropagation()}>
              {sheet && (
                <div className="more-pop__head">
                  <b>Mehr</b>
                  <button type="button" onClick={() => setOpen(false)} aria-label="Schließen">
                    <X size={20} aria-hidden />
                  </button>
                </div>
              )}
              <ul>
                {items.map((t) => (
                  <li key={t.href}>
                    <Link href={t.href} role="menuitem" onClick={() => setOpen(false)}>
                      <PageIcon href={t.href.split("?")[0]} size={16} />
                      <LinkPending>{t.label}</LinkPending>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
