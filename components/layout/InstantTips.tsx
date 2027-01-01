"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tooltips ohne Wartezeit: Der Browser zeigt `title` erst nach rund einer Sekunde. Hier erscheint der Text sofort
 * (Maus oder Tastaturfokus) als eigenes Kästchen. Das `title` wird dafür beim ersten Überfahren nach `data-title`
 * verschoben, damit nicht zusätzlich der Browser-Tooltip kommt. Gilt auf der ganzen Seite.
 */
export function InstantTips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const cur = useRef<Element | null>(null);
  useEffect(() => {
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest("[title], [data-title]") : null);
    const show = (el: Element) => {
      const t = el.getAttribute("title");
      if (t) {
        el.setAttribute("data-title", t);
        el.removeAttribute("title");
      }
      const text = el.getAttribute("data-title");
      if (!text) return;
      cur.current = el;
      const r = el.getBoundingClientRect();
      const below = r.top < 60;
      setTip({ text, x: Math.min(Math.max(r.left + r.width / 2, 12), innerWidth - 12), y: below ? r.bottom + 8 : r.top - 8, below });
    };
    const hide = () => {
      cur.current = null;
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      // Spielerköpfe haben ihren eigenen Tooltip (HeadTip)
      if (e.target instanceof Element && e.target.closest("[data-name]")) return hide();
      const el = find(e.target);
      if (el === cur.current) return;
      if (el) show(el);
      else hide();
    };
    const focus = (e: FocusEvent) => {
      const el = find(e.target);
      if (el && (e.target as Element).matches(":focus-visible")) show(el);
    };
    window.addEventListener("pointerover", over, { passive: true });
    window.addEventListener("focusin", focus);
    window.addEventListener("focusout", hide);
    window.addEventListener("scroll", hide, { passive: true, capture: true });
    window.addEventListener("pointerdown", hide, { passive: true });
    return () => {
      window.removeEventListener("pointerover", over);
      window.removeEventListener("focusin", focus);
      window.removeEventListener("focusout", hide);
      window.removeEventListener("scroll", hide, { capture: true });
      window.removeEventListener("pointerdown", hide);
    };
  }, []);
  if (!tip) return null;
  return (
    <div className="itip" data-below={tip.below || undefined} style={{ left: tip.x, top: tip.y }} role="tooltip">
      {tip.text}
    </div>
  );
}
