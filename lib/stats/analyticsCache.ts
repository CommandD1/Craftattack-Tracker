import "server-only";
import { connection } from "next/server";
import { createSwrCache } from "../core/swrCache";

/* ============================================================ Cache */

const swr = createSwrCache("stats/analyticsCache");
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  await connection();
  return swr(key, ttlMs, load);
}
