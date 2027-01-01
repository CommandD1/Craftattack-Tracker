import { copyFile, readFile, rename, writeFile } from "node:fs/promises";
import { processShared } from "./processShared";

/** Speichern abgelehnt; der Text ist für die Seite gedacht (previewPost() reicht ihn weiter) */
export class StoreError extends Error {}

/**
 * Handarbeit der Prüfseiten in einer JSON-Datei (FACE_REVIEW_DIR). Nur eine fehlende Datei gilt als leer. Ist sie da,
 * aber unlesbar, zeigen Seiten den leeren Stand, gespeichert wird aber nichts: Sonst ersetzte der nächste Klick alle
 * Entscheidungen durch diese eine. Vor jedem Ersetzen bleibt der vorige Stand als `<datei>.bak` liegen.
 *
 * `parse` prüft und ergänzt den gelesenen Inhalt und wirft, wenn er nicht passt.
 */
export function jsonStore<T>(file: string, parse: (raw: unknown) => T, empty: () => T, indent = 1) {
  // Eine Schlange je Datei und Prozess (lib/ ist für Routen und Seiten doppelt gebündelt)
  const queue = processShared(`jsonStore:${file}`, () => ({ tail: Promise.resolve() as Promise<unknown> }));
  const name = file.split("/").pop();

  async function readStrict(): Promise<{ data: T; exists: boolean }> {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { data: empty(), exists: false };
      throw e;
    }
    return { data: parse(JSON.parse(text)), exists: true };
  }

  return {
    /** Zum Anzeigen: bei Lesefehlern der leere Stand und eine Meldung im Protokoll */
    async read(): Promise<T> {
      try {
        return (await readStrict()).data;
      } catch (e) {
        console.warn(`[dateien] ${name} unlesbar:`, e instanceof Error ? e.message : e);
        return empty();
      }
    },
    /** Lesen, ändern, atomar ersetzen; nacheinander. `change` gibt den neuen Stand zurück und darf StoreError werfen */
    update(change: (current: T) => T): Promise<T> {
      const run = queue.tail.then(async () => {
        const { data, exists } = await readStrict().catch((e: unknown) => {
          console.error(`[dateien] ${name} unlesbar, nichts gespeichert:`, e instanceof Error ? e.message : e);
          throw new StoreError(`${name} ist beschädigt oder nicht lesbar, es wurde nichts überschrieben`);
        });
        const next = change(data);
        const tmp = `${file}.${process.pid}.tmp`;
        await writeFile(tmp, JSON.stringify(next, null, indent));
        if (exists) await copyFile(file, `${file}.bak`);
        await rename(tmp, file);
        return next;
      });
      queue.tail = run.catch(() => {});
      return run;
    },
  };
}

/** `parse` für Dateien der Form { schlüssel: eintrag } */
export function asRecord<V>(raw: unknown): Record<string, V> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("kein JSON-Objekt");
  return raw as Record<string, V>;
}
