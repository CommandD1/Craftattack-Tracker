import "server-only";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { previewParamOk } from "./previewKey";

/** Schlüssel aus der Adresse prüfen (zusätzlich zu proxy.ts); falsch → 404. Liefert den Basis-Pfad /vorschau/<key>. */
export async function previewGate(params: Promise<{ key: string }>): Promise<string> {
  await connection();
  const { key } = await params;
  if (!previewParamOk(key)) notFound();
  return `/vorschau/${encodeURIComponent(key)}`;
}
