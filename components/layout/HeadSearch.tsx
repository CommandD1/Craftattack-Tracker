"use client";

import { LoadBar } from "@/components/LoadBar";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fuzzyFilter } from "@/lib/ui/fuzzy";
import { playerHref } from "@/lib/ui/playerHref";
import { headUrl } from "@/lib/ui/format";
import { HUBS } from "@/lib/ui/hubs";
import { HUB_ICONS } from "@/components/layout/HubMenu";

type P = { id: string; name: string; uuid: string | null; alias: string | null; online: boolean };
type Pre = { id: string; text: string; color: string; now: number };
/** Ein Treffer: Spieler, Seite, Präfix oder Tag */
type Hit = { key: string; href: string; label: string; sub?: string; img?: string; online?: boolean; color?: string; icon?: string };

const PAGES = HUBS.flatMap((h) => h.tabs.map((t) => ({ href: t.href, label: t.label, hint: t.hint ?? "", hub: h.label, icon: t.icon })));
/** Seiten und Präfixe nur bei Wortteil-Treffern (unscharfe Suche bringt dort zu viel Rauschen) */
const has = (q: string, ...xs: string[]) => xs.some((x) => x.toLowerCase().includes(q.trim().toLowerCase()));

let pre: Promise<Pre[]> | null = null;
const loadPre = () =>
  (pre ??= fetch("/api/praefixliste")
    .then((r) => (r.ok ? (r.json() as Promise<Pre[]>) : []))
    .catch(() => {
      pre = null;
      return [];
    }));

/** „31.10.“ / „31.10“ / „31.10.2026“ → Tag der Staffel (Oktober–Dezember 2026, Januar ff. 2027) */
function dayOf(q: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/.exec(q.trim());
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]);
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  const y = m[3] ? Number(m[3]) : mo >= 9 ? 2026 : 2027;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

let list: Promise<P[]> | null = null;
const load = () =>
  (list ??= fetch("/api/spielerliste")
    .then((r) => (r.ok ? (r.json() as Promise<P[]>) : []))
    .catch(() => {
      list = null;
      return [];
    }));

/**
 * Suche im Seitenkopf: Lupe öffnet ein Feld, Tippen zeigt passende Spieler, Seiten, Präfixe und Tage (z. B. „31.10.“),
 * Enter öffnet den markierten Treffer.
 * Taste „/“ öffnet sie von überall (außer beim Tippen in einem Feld). Die Liste kommt erst beim ersten Öffnen.
 */
export function HeadSearch() {
  const [open, setOpen] = useState(false);
  const [players, setPlayers] = useState<P[]>([]);
  const [prefixes, setPrefixes] = useState<Pre[]>([]);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const listId = useId();

  const show = () => {
    setOpen(true);
    void load().then(setPlayers);
    void loadPre().then(setPrefixes);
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

  const hits = useMemo((): Hit[] => {
    if (!q.trim()) return [];
    const out: Hit[] = [];
    const day = dayOf(q);
    if (day) {
      const dm = `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.`;
      out.push({ key: `e${day}`, href: `/ereignisse?tag=${day}`, label: `Ereignisse am ${dm}`, sub: "Tag" });
      out.push({ key: `t${day}`, href: `/treffpunkt?tag=${day}`, label: `Treffpunkt am ${dm}`, sub: "Tag" });
    }
    const ps = fuzzyFilter(players, q, (p) => [p.name, p.id, p.alias], (a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, "de")).slice(0, 6);
    for (const p of ps) out.push({ key: `p${p.id}`, href: playerHref(p.id), label: p.name, img: headUrl(p.uuid ?? undefined, 32, p.id), online: p.online });
    for (const x of prefixes.filter((x) => has(q, x.text)).slice(0, 3)) out.push({ key: `c${x.id}`, href: `/praefixe/${x.id}`, label: `[${x.text}]`, sub: `${x.now} Spieler`, color: x.color });
    for (const pg of PAGES.filter((pg) => has(q, pg.label, pg.hint)).slice(0, 4)) out.push({ key: `s${pg.href}`, href: pg.href, label: pg.label, sub: pg.hub, icon: pg.icon });
    return out;
  }, [players, prefixes, q]);
  const go = (h: Hit | undefined) => {
    if (!h) return;
    close();
    router.push(h.href);
  };

  return (
    <div className="hsearch" ref={box}>
      <button type="button" className="hsearch__btn" aria-label="Suchen (Taste /)" title="Suchen (Taste /)" aria-expanded={open} onClick={() => (open ? close() : show())}>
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
            placeholder="Spieler, Seite, Clan, Datum …"
            aria-label="Suchen"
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
              {hits.length === 0 && <li className="hsearch__none">{players.length ? "Nichts gefunden" : <LoadBar label="Suche" />}</li>}
              {hits.map((h, i) => (
                <li key={h.key} id={`${listId}-${i}`} role="option" aria-selected={i === sel}>
                  <a
                    href={h.href}
                    onClick={(e) => {
                      e.preventDefault();
                      go(h);
                    }}
                    onPointerEnter={() => setSel(i)}
                  >
                    {h.img ? (
                      <img src={h.img} alt="" width={24} height={24} loading="lazy" />
                    ) : (
                      <SearchIcon hit={h} />
                    )}
                    <span>{h.label}</span>
                    {h.online && <span className="hsearch__on">online</span>}
                    {h.sub && <span className="hsearch__sub">{h.sub}</span>}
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

/** Symbol für Treffer ohne Kopf: Seiten-Symbol, Präfix-Farbe oder Kalender (Tag) */
function SearchIcon({ hit }: { hit: Hit }) {
  const I = hit.icon ? HUB_ICONS[hit.icon] : hit.sub === "Tag" ? HUB_ICONS.History : undefined;
  if (I) return <I className="hsearch__ic" width={18} height={18} aria-hidden="true" />;
  return <span className="hsearch__dot" style={hit.color ? { background: hit.color } : undefined} aria-hidden="true" />;
}
