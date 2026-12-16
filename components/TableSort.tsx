"use client";

import { useEffect } from "react";

/**
 * Jede Tabelle sortierbar: Spaltenkopf anklicken sortiert (Zahlen erst absteigend, Text erst A–Z), nochmal anklicken
 * dreht um, ein drittes Mal stellt die ursprüngliche Reihenfolge wieder her. Ein Skript für die ganze Website statt
 * Umbau jeder Tabelle; sortiert wird im Browser, nichts wird gespeichert.
 *
 * Ausgenommen: Tabellen mit `data-nosort`, mehr als einer Kopfzeile, mehreren `<tbody>` oder zusammengefassten
 * Zeilen (rowspan); Spalten mit leerem Kopf oder Link/Knopf im Kopf. Eigener Sortierwert je Zelle: `data-sort`.
 * Ändert React später die Zeilen (Aktualisierung), wird die gewählte Sortierung erneut angewandt.
 */

const UNITS: Record<string, number> = { t: 86400, tag: 86400, tage: 86400, d: 86400, std: 3600, h: 3600, min: 60, s: 1, sek: 1, km: 1000, mio: 1e6, "mio.": 1e6, tsd: 1e3, "tsd.": 1e3, mrd: 1e9 };
const NUM = /[+\-−]?\d{1,3}(?:\.\d{3})+(?:,\d+)?|[+\-−]?\d+(?:,\d+)?/;
const EMPTY = /^[–—\-?·]*$/;

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mär: 3, mrz: 3, apr: 4, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, nov: 11, dez: 12 };

/** Text einer Zelle; leer = null */
function cellText(cell: HTMLTableCellElement | undefined): string | null {
  if (!cell) return null;
  const own = cell.dataset.sort;
  if (own !== undefined) return own;
  const text = (cell.textContent ?? "").replace(/\s+/g, " ").trim();
  return EMPTY.test(text) ? null : text;
}

/** Sortierwert einer Zelle: Zahl (auch Dauer „1 T 3 Std“, Datum „Sa., 24.10.“ / „31. Okt., 22:55“, Uhrzeit), sonst Text, leer = null */
function cellValue(cell: HTMLTableCellElement | undefined): number | string | null {
  const raw = cellText(cell);
  if (raw === null) return null;
  if (cell?.dataset.sort !== undefined) return raw !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : raw;
  // „≈ 8:59 h“, „~ 3 Mio.“: Schätzzeichen zählt nicht
  const text = raw.replace(/^(?:≈|~|ca\.)\s*/, "");
  // Datum mit Monatsnamen: „31. Okt.“, „31. Okt. 2026, 22:55“
  const named = /^(?:\D{0,5}\s)?(\d{1,2})\.\s*([A-Za-zä]{3})[a-zä]*\.?(?:\s*(\d{4}))?(?:,?\s*(\d{1,2}):(\d{2}))?/.exec(text);
  if (named && MONTHS[named[2].toLowerCase()]) {
    const [, d, mon, y, hh, mm] = named;
    return Number(y ?? 2000) * 1e8 + MONTHS[mon.toLowerCase()] * 1e6 + Number(d) * 1e4 + Number(hh ?? 0) * 100 + Number(mm ?? 0);
  }
  // Datum TT.MM.(JJJJ) mit optionaler Uhrzeit
  const date = /(?:^|\s)(\d{1,2})\.(\d{1,2})\.(\d{4})?(?:,?\s*(\d{1,2}):(\d{2}))?/.exec(text);
  if (date && /^\D{0,5}\d{1,2}\.\d{1,2}\./.test(text)) {
    const [, d, m, y, hh, mm] = date;
    return Number(y ?? 2000) * 1e8 + Number(m) * 1e6 + Number(d) * 1e4 + Number(hh ?? 0) * 100 + Number(mm ?? 0);
  }
  if (/^\d{1,3}:\d{2}/.test(text)) {
    const [h, m] = text.split(":");
    return Number(h) * 60 + Number(m.slice(0, 2));
  }
  // Nur Zahlen am Anfang (höchstens kurzes Präfix wie „#“, „Platz“, „€“, „+“)
  if (!/^(?:#|€|\+|~|≈|ca\.|Platz|Rang|Nr\.)?\s*[+\-−]?\d/i.test(text)) return text;
  const parse = (s: string) => Number(s.replace(/−/g, "-").replace(/\./g, "").replace(",", "."));
  // Dauer oder Einheiten: alle Paare „Zahl Einheit“ summieren
  const pairs = [...text.matchAll(/([+\-−]?\d[\d.,]*)\s*(T|Tage?|d|Std|h|Min|s|Sek|km|Mio\.?|Tsd\.?|Mrd)(?![a-zäöü])/gi)];
  if (pairs.length && pairs[0].index! <= 7) return pairs.reduce((a, p) => a + parse(p[1]) * (UNITS[p[2].toLowerCase()] ?? 1), 0);
  const m = NUM.exec(text);
  return m ? parse(m[0]) : text;
}

type State = { col: number; dir: 1 | -1; observer: MutationObserver };
const states = new WeakMap<HTMLTableElement, State>();

function columnOf(th: HTMLTableCellElement): number {
  let i = 0;
  for (let c = th.previousElementSibling; c; c = c.previousElementSibling) i += (c as HTMLTableCellElement).colSpan || 1;
  return i;
}

function cellAt(row: HTMLTableRowElement, col: number): HTMLTableCellElement | undefined {
  let i = 0;
  for (const c of row.cells) {
    if (col < i + (c.colSpan || 1)) return col === i ? c : undefined;
    i += c.colSpan || 1;
  }
  return undefined;
}

function eligible(table: HTMLTableElement): boolean {
  if (table.hasAttribute("data-nosort") || table.tHead?.rows.length !== 1 || table.tBodies.length !== 1) return false;
  const rows = table.tBodies[0].rows;
  if (rows.length < 2) return false;
  for (const r of rows) for (const c of r.cells) if (c.rowSpan > 1) return false;
  return true;
}

function apply(table: HTMLTableElement, col: number, dir: 1 | -1 | 0) {
  const body = table.tBodies[0];
  const rows = [...body.rows];
  rows.forEach((r, i) => {
    if (r.dataset.sortOrig === undefined) r.dataset.sortOrig = String(i);
  });
  let sorted: HTMLTableRowElement[];
  if (dir === 0) sorted = rows.sort((a, b) => Number(a.dataset.sortOrig) - Number(b.dataset.sortOrig));
  else {
    const vals = rows.map((r) => ({ r, v: cellValue(cellAt(r, col)), t: cellText(cellAt(r, col)), o: Number(r.dataset.sortOrig) }));
    const nums = vals.filter((x) => typeof x.v === "number").length;
    const filled = vals.filter((x) => x.v !== null).length;
    const numeric = filled > 0 && nums / filled >= 0.6;
    const coll = new Intl.Collator("de", { sensitivity: "base", numeric: true });
    vals.sort((a, b) => {
      const an = numeric ? (typeof a.v === "number" ? a.v : null) : a.t;
      const bn = numeric ? (typeof b.v === "number" ? b.v : null) : b.t;
      // Leere Zellen immer ans Ende
      if (an === null || bn === null) return an === bn ? a.o - b.o : an === null ? 1 : -1;
      const c = typeof an === "number" ? an - (bn as number) : coll.compare(an, bn as string);
      return c === 0 ? a.o - b.o : c * dir;
    });
    sorted = vals.map((x) => x.r);
  }
  const st = states.get(table);
  st?.observer.disconnect();
  if (sorted.some((r, i) => body.rows[i] !== r)) for (const r of sorted) body.appendChild(r);
  if (st) st.observer.observe(body, { childList: true });
  for (const th of table.tHead!.rows[0].cells) th.removeAttribute("aria-sort");
  const th = [...table.tHead!.rows[0].cells].find((c) => columnOf(c) === col);
  if (th && dir !== 0) th.setAttribute("aria-sort", dir === 1 ? "ascending" : "descending");
}

/** Ein Klick: absteigend (Zahlen) bzw. A–Z (Text), dann umgekehrt, dann ursprünglich */
function onHead(th: HTMLTableCellElement) {
  const table = th.closest("table");
  if (!table || !eligible(table)) return;
  const col = columnOf(th);
  const rows = [...table.tBodies[0].rows];
  const vals = rows.map((r) => cellValue(cellAt(r, col))).filter((v) => v !== null);
  const numeric = vals.length > 0 && vals.filter((v) => typeof v === "number").length / vals.length >= 0.6;
  const first: 1 | -1 = numeric ? -1 : 1;
  const st = states.get(table);
  let dir: 1 | -1 | 0 = first;
  if (st && st.col === col) dir = st.dir === first ? (-first as 1 | -1) : 0;
  if (dir === 0) {
    st?.observer.disconnect();
    states.delete(table);
    apply(table, col, 0);
    return;
  }
  const observer =
    st?.observer ??
    new MutationObserver(() => {
      const s = states.get(table);
      // React hat Zeilen geändert: neue Zeilen bekommen ihre Position, dann wieder sortieren
      if (s && table.isConnected && eligible(table)) {
        for (const r of table.tBodies[0].rows) delete r.dataset.sortOrig;
        apply(table, s.col, s.dir);
      }
    });
  states.set(table, { col, dir, observer });
  apply(table, col, dir);
}

function headOf(target: EventTarget | null): HTMLTableCellElement | null {
  const el = target instanceof Element ? target : null;
  if (!el || el.closest("a, button, input, select, label, summary")) return null;
  const th = el.closest("thead th") as HTMLTableCellElement | null;
  if (!th || !th.closest("main") || !(th.textContent ?? "").trim()) return null;
  if (th.querySelector("a, button, input, select")) return null;
  return th;
}

/** Sortierbare Köpfe markieren (für Zeiger, Pfeil und Tastatur) */
function mark(root: ParentNode) {
  for (const table of root.querySelectorAll<HTMLTableElement>("main table:not([data-sortable])")) {
    if (!eligible(table)) continue;
    table.dataset.sortable = "";
    const rows = [...table.tBodies[0].rows];
    for (const th of table.tHead!.rows[0].cells) {
      if (!(th.textContent ?? "").trim() || th.querySelector("a, button, input, select")) continue;
      // Spalten nur mit Balken/Symbolen oder überall gleich: Sortieren ändert nichts
      const col = columnOf(th);
      if (new Set(rows.map((r) => cellText(cellAt(r, col))).filter((t) => t !== null)).size < 2) continue;
      th.dataset.sortcol = "";
      th.tabIndex = 0;
    }
  }
}

export function TableSort() {
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const th = headOf(e.target);
      if (th?.dataset.sortcol !== undefined) onHead(th);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const th = headOf(e.target);
      if (th?.dataset.sortcol === undefined) return;
      e.preventDefault();
      onHead(th);
    };
    let timer = 0;
    const scan = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => mark(document), 250);
    };
    mark(document);
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      mo.disconnect();
      clearTimeout(timer);
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return null;
}
