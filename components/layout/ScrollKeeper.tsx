"use client";

import { useEffect } from "react";
import { smoothScroll } from "@/lib/ui/reducedMotion";

/** so lange nach einer Bedienung auf eine neue Adresse warten bzw. nachführen */
const WAIT_MS = 5000;
const FOLLOW_MS = 900;

/**
 * Hält nach einer Änderung auf derselben Seite (Filter, Spielerwahl, Auswahl in einer Liste, also nur `?…` neu) den
 * bedienten Bereich an seiner Stelle im Fenster, statt nach oben zu springen oder durch Inhalt darüber zu verrutschen.
 * Hat die neue Adresse ein `#ziel`, geht es stattdessen dorthin (für Änderungen, deren Ergebnis woanders steht).
 * Gemerkt wird das bediente Element; ist es danach weg (z. B. geschlossene Auswahlliste), sein Abschnitt.
 */
export function ScrollKeeper() {
  useEffect(() => {
    let rec: { el: Element; sec: Element | null; key: string | null; elTop: number; secTop: number; href: string; t: number } | null = null;
    let raf = 0;
    let userScroll = false;

    const headH = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--head-h")) || 0;
    const jump = (dy: number) => window.scrollTo({ top: window.scrollY + dy, behavior: "instant" });
    const keyOf = (sec: Element | null) => (sec ? sec.id || sec.querySelector("h2")?.textContent || null : null);
    const findSec = (key: string | null) => (key ? ([...document.querySelectorAll("main section")].find((s) => keyOf(s) === key) ?? null) : null);

    const follow = (r: NonNullable<typeof rec>, until: number) => {
      const step = () => {
        if (userScroll || performance.now() > until) return;
        const el = r.el.isConnected ? r.el : null;
        const sec = el ? null : r.sec?.isConnected ? r.sec : findSec(r.key);
        const target = el ?? sec;
        if (target) {
          const dy = target.getBoundingClientRect().top - (el ? r.elTop : r.secTop);
          if (Math.abs(dy) > 1) jump(dy);
        }
        raf = requestAnimationFrame(step);
      };
      step();
    };
    const toHash = (hash: string, until: number) => {
      const step = () => {
        if (userScroll || performance.now() > until) return;
        const el = document.getElementById(decodeURIComponent(hash.slice(1)));
        if (!el) {
          raf = requestAnimationFrame(step);
          return;
        }
        const top = el.getBoundingClientRect().top - headH() - 8;
        // schon gut sichtbar im oberen Teil: nicht bewegen
        if (top < 0 || top > window.innerHeight * 0.45) window.scrollTo({ top: window.scrollY + top, behavior: smoothScroll() });
      };
      step();
    };
    const watch = () => {
      cancelAnimationFrame(raf);
      const step = () => {
        const r = rec;
        if (!r || performance.now() - r.t > WAIT_MS) return;
        if (location.href === r.href) {
          raf = requestAnimationFrame(step);
          return;
        }
        rec = null;
        const was = new URL(r.href);
        if (location.pathname !== was.pathname) return;
        userScroll = false;
        if (location.hash) toHash(location.hash, performance.now() + WAIT_MS);
        else follow(r, performance.now() + FOLLOW_MS);
      };
      raf = requestAnimationFrame(step);
    };
    const record = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el || !el.closest("main")) return;
      const sec = el.closest("section");
      rec = {
        el,
        sec,
        key: keyOf(sec),
        elTop: el.getBoundingClientRect().top,
        secTop: sec?.getBoundingClientRect().top ?? 0,
        href: location.href,
        t: performance.now(),
      };
      watch();
    };
    const stop = () => {
      userScroll = true;
    };
    document.addEventListener("pointerdown", record, true);
    document.addEventListener("keydown", record, true);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", record, true);
      document.removeEventListener("keydown", record, true);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
  }, []);
  return null;
}
