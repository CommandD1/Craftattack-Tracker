"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { LinkPending } from "@/components/LinkPending";
import { PageIcon } from "@/components/PageIcon";

/**
 * „Mehr“ in der Reiterleiste: am Handy ein Blatt von unten mit gesperrter Seite dahinter, am Desktop unter dem Knopf
 * (schließt beim Scrollen). Ein <dialog> mit showModal(): liegt über allem (die Leiste scrollt seitlich und ist
 * maskiert, ein Menü darin wurde abgeschnitten), hält den Fokus, schließt mit Esc und gibt ihn an den Knopf zurück.
 */
export function MoreMenu({ items }: { items: { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDialogElement>(null);
  const sheet = pos === null;

  useEffect(() => {
    const d = box.current;
    if (!open || !d) return;
    d.showModal();
    d.querySelector<HTMLAnchorElement>("li a")?.focus({ preventScroll: true });
    const close = () => setOpen(false);
    const root = document.documentElement;
    const prev = root.style.overflow;
    if (sheet) root.style.overflow = "hidden";
    else window.addEventListener("scroll", close, { passive: true });
    return () => {
      window.removeEventListener("scroll", close);
      root.style.overflow = prev;
      d.close();
    };
  }, [open, sheet]);

  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    setPos(r && !window.matchMedia("(max-width: 760px)").matches ? { left: Math.min(r.left, innerWidth - 200), top: r.bottom + 4 } : null);
    setOpen(true);
  };

  return (
    <>
      <button ref={btn} type="button" className="more-btn" aria-expanded={open} onClick={show}>
        Mehr
      </button>
      <dialog ref={box} className="more-layer" data-sheet={sheet || undefined} aria-label="Mehr" onClose={() => setOpen(false)} onClick={() => setOpen(false)}>
        {open && (
          <div className="more-pop" style={pos ?? undefined} onClick={(e) => e.stopPropagation()}>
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
                  <Link href={t.href} onClick={() => setOpen(false)}>
                    <PageIcon href={t.href.split("?")[0]} size={16} />
                    <LinkPending>{t.label}</LinkPending>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </dialog>
    </>
  );
}
