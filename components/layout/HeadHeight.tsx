"use client";

import { useEffect } from "react";

/**
 * Höhe des festen Seitenkopfs als CSS-Variable `--head-h`, damit Sprungziele und andere klebende Elemente darunter
 * beginnen. Die CSS-Werte je Breite (rahmen.css) gelten bis hierhin; auf dem Handy klebt der Kopf nicht (0).
 */
export function HeadHeight() {
  useEffect(() => {
    const head = document.querySelector<HTMLElement>(".site-head");
    if (!head) return;
    const set = () => {
      const sticky = getComputedStyle(head).position === "sticky";
      document.documentElement.style.setProperty("--head-h", `${sticky ? Math.round(head.getBoundingClientRect().height) : 0}px`);
    };
    const ro = new ResizeObserver(set);
    ro.observe(head);
    set();
    return () => ro.disconnect();
  }, []);
  return null;
}
