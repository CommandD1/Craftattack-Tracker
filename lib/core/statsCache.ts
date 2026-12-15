import "server-only";
import { connection } from "next/server";
import { createSwrCache } from "./swrCache";

/* ---------- Statistik-Seite: alle Daten, gebündelt ---------- */

const statsSwr = createSwrCache("core/statsCache");
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  await connection(); // dynamisch: Date.now() ist hier sonst beim Prerendern verboten
  return statsSwr(key, ttlMs, load);
}
