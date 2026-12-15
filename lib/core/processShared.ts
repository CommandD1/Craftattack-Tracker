/**
 * Ein Wert je Prozess statt je Modul-Kopie. Next.js bündelt lib/ für Routen (app/api, /moment, Vorwärmen) und für
 * Seiten (Chunks unter server/chunks/ssr) getrennt; jede Kopie hatte ihre eigenen Zwischenspeicher. Das Vorwärmen
 * (/api/warm) füllte so Speicher, den keine Seite las, und der erste Seitenaufruf lud alles noch einmal (gemessen
 * 15.12.2026: +172 MB Heap-Spitze auf /, Abos und Ereignisse doppelt). `key` muss im ganzen Projekt eindeutig sein.
 */
type Shared = typeof globalThis & { __acShared?: Map<string, unknown> };

export function processShared<T>(key: string, init: () => T): T {
  const gl = globalThis as Shared;
  const all = (gl.__acShared ??= new Map());
  if (!all.has(key)) all.set(key, init());
  return all.get(key) as T;
}
