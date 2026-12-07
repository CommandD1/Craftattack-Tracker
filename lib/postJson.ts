/** JSON an eine eigene Route schicken; Fehler der Route (`{ error }`) werden zur Ausnahme */
export async function postJson<T = unknown>(endpoint: string, body: unknown): Promise<T> {
  const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.error ?? `Fehler ${r.status}`);
  return j;
}

export const notSaved = (e: unknown) => `Nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`;
