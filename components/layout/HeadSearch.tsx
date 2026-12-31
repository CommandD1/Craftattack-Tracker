"use client";

import { LoadBar } from "@/components/LoadBar";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fuzzyFilter } from "@/lib/ui/fuzzy";
import { playerHref } from "@/lib/ui/playerHref";
import { headUrl } from "@/lib/ui/format";

type P = { id: string; name: string; uuid: string | null; alias: string | null; online: boolean };

let list: Promise<P[]> | null = null;
const load = () =>
  (list ??= fetch("/api/spielerliste")
    .then((r) => (r.ok ? (r.json() as Promise<P[]>) : []))
    .catch(() => {
      list = null;
      return [];
    }));

/**
 * Spielersuche im Seitenkopf: Lupe öffnet ein Feld, Tippen zeigt passende Spieler, Enter öffnet das Profil.
 * Taste „/“ öffnet sie von überall (außer beim Tippen in einem Feld). Die Liste kommt erst beim ersten Öffnen.
 */
export function HeadSearch() {
  const [open, setOpen] = useState(false);
  const [players, setPlayers] = useState<P[]>([]);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const listId = useId();

  const show = () => {
    setOpen(true);
    void load().then(setPlayers);
  };
  const close = () => {
    setOpen(false);
    setQ("");
    setSel(0);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      show();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close();
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const hits = useMemo(
    () => (q.trim() ? fuzzyFilter(players, q, (p) => [p.name, p.id, p.alias], (a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, "de")).slice(0, 8) : []),
    [players, q],
  );
  const go = (p: P | undefined) => {
    if (!p) return;
    close();
    router.push(playerHref(p.id));
  };

  return (
    <div className="hsearch" ref={box}>
      <button type="button" className="hsearch__btn" aria-label="Spieler suchen (Taste /)" title="Spieler suchen (Taste /)" aria-expanded={open} onClick={() => (open ? close() : show())}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5 21 21" />
        </svg>
      </button>
      {open && (
        <div className="hsearch__panel">
          <input
            ref={input}
            className="hsearch__input"
            type="search"
            placeholder="Spieler suchen …"
            aria-label="Spieler suchen"
            role="combobox"
            aria-expanded={hits.length > 0}
            aria-controls={listId}
            aria-activedescendant={hits[sel] ? `${listId}-${sel}` : undefined}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") return close();
              const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
              if (step) {
                e.preventDefault();
                setSel((s) => Math.max(0, Math.min(hits.length - 1, s + step)));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(hits[sel]);
              }
            }}
          />
          {q.trim() !== "" && (
            <ul className="hsearch__list" id={listId} role="listbox" aria-label="Treffer">
              {hits.length === 0 && <li className="hsearch__none">{players.length ? "Kein Spieler gefunden" : <LoadBar label="Spieler" />}</li>}
              {hits.map((p, i) => (
                <li key={p.id} id={`${listId}-${i}`} role="option" aria-selected={i === sel}>
                  <a
                    href={playerHref(p.id)}
                    onClick={(e) => {
                      e.preventDefault();
                      go(p);
                    }}
                    onPointerEnter={() => setSel(i)}
                  >
                    <img src={headUrl(p.uuid ?? undefined, 32, p.id)} alt="" width={24} height={24} loading="lazy" />
                    <span>{p.name}</span>
                    {p.online && <span className="hsearch__on">online</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
