"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const ACTION = "a, button, input, select, textarea, label, summary, canvas, video, [role=button], [role=slider]";
/** So lange drücken (ms), so lange bleibt der Text danach stehen, so weit darf der Finger rutschen (px) */
const PRESS_MS = 450, SHOW_MS = 4000, SLOP = 10;

type Press = { x: number; y: number; el: Element; held: boolean };

/** Der Text aus `title` bleibt für Hilfsmittel erhalten: als Name, wenn es sonst keinen gibt, sonst als Beschreibung */
function describe(el: Element, text: string) {
  const own = el.getAttribute("data-tip-aria");
  const attr = own ?? (el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby") || el.textContent?.trim() || el.querySelector("[aria-label], img[alt]:not([alt=''])") ? "aria-description" : "aria-label");
  if (!own && (el.hasAttribute(attr) || el.getAttribute("aria-label") === text || el.textContent?.trim() === text)) return;
  el.setAttribute("data-tip-aria", attr);
  el.setAttribute(attr, text);
}

/**
 * Tooltips ohne Wartezeit: Der Browser zeigt `title` erst nach rund einer Sekunde. Hier erscheint der Text sofort
 * (Maus oder Tastaturfokus) als eigenes Kästchen. Das `title` wird dafür beim ersten Überfahren nach `data-title`
 * verschoben, damit nicht zusätzlich der Browser-Tooltip kommt; für Screenreader bleibt es als Name oder Beschreibung
 * stehen. Gilt auf der ganzen Seite, auch für Spielerköpfe (`data-name`, siehe `Head`): Ihr Name geht vor dem `title`
 * eines Elements darum herum; bei Tastaturfokus auf einem Link ohne `title` zählt der Kopf darin.
 *
 * Am Handy: Antippen zeigt den Text bei Elementen ohne eigene Aktion (Kennzahlen, Icons), langes Drücken bei Knöpfen.
 * Links behalten beim langen Drücken das Menü des Browsers.
 */
export function InstantTips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const cur = useRef<Element | null>(null);
  useEffect(() => {
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest("[data-name], [title], [data-title]") : null);
    const show = (el: Element) => {
      const t = el.getAttribute("title");
      if (t) {
        el.setAttribute("data-title", t);
        el.removeAttribute("title");
        describe(el, t);
      }
      const text = el.getAttribute("data-name") ?? el.getAttribute("data-title");
      if (!text) return;
      cur.current = el;
      const r = el.getBoundingClientRect();
      const below = r.top < 60;
      setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + 8 : r.top - 8, below });
    };
    let press: ReturnType<typeof setTimeout> | undefined, away: ReturnType<typeof setTimeout> | undefined;
    let from: Press | null = null;
    const hide = () => {
      clearTimeout(press);
      clearTimeout(away);
      cur.current = null;
      setTip(null);
    };
    const showTouch = (el: Element) => {
      show(el);
      away = setTimeout(hide, SHOW_MS);
    };
    const down = (e: PointerEvent) => {
      hide();
      from = null;
      const t = e.target;
      if (e.pointerType !== "touch" || !(t instanceof Element)) return;
      const el = find(t);
      if (!el || t.closest("a")) return;
      const f: Press = { x: e.clientX, y: e.clientY, el, held: false };
      from = f;
      press = setTimeout(() => {
        f.held = true;
        showTouch(el);
      }, PRESS_MS);
    };
    const move = (e: PointerEvent) => {
      if (from && !from.held && Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLOP) {
        clearTimeout(press);
        from = null;
      }
    };
    const up = () => {
      clearTimeout(press);
      if (from && !from.held && !from.el.closest(ACTION)) showTouch(from.el);
      if (!from?.held) from = null;
    };
    const cancel = () => {
      clearTimeout(press);
      from = null;
    };
    // Nach langem Drücken löst der Knopf nicht noch aus
    const click = (e: MouseEvent) => {
      if (from?.held && e.target instanceof Element && from.el.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
      from = null;
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = find(e.target);
      if (el === cur.current) return;
      if (el) show(el);
      else hide();
    };
    const focus = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || !t.matches(":focus-visible")) return;
      const el = t.matches("a:not([title], [data-title]), button:not([title], [data-title])") ? (t.querySelector("[data-name]") ?? find(t)) : find(t);
      if (el) show(el);
    };
    window.addEventListener("pointerover", over, { passive: true });
    window.addEventListener("focusin", focus);
    window.addEventListener("focusout", hide);
    window.addEventListener("scroll", hide, { passive: true, capture: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("click", click, { capture: true });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerover", over);
      window.removeEventListener("focusin", focus);
      window.removeEventListener("focusout", hide);
      window.removeEventListener("scroll", hide, { capture: true });
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("click", click, { capture: true });
      window.removeEventListener("keydown", key);
      hide();
    };
  }, []);
  // Mittig über dem Element, aber immer ganz im Bild: Die Breite steht erst nach dem Zeichnen fest
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const b = box.current;
    if (!b || !tip) return;
    const half = b.offsetWidth / 2 + 8, w = document.documentElement.clientWidth;
    b.style.left = `${Math.max(half, Math.min(tip.x, w - half))}px`;
  }, [tip]);
  if (!tip) return null;
  return (
    <div ref={box} className="itip" data-below={tip.below || undefined} style={{ left: tip.x, top: tip.y }} role="tooltip">
      {tip.text}
    </div>
  );
}
