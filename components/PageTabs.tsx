import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { HashTab } from "@/components/HashTab";

export type PageTab<K extends string> = {
  key: K;
  label: string;
  icon: LucideIcon;
  hint?: string;
  /** ids von Abschnitten in diesem Reiter: alte Links mit #id führen dann in den richtigen Reiter */
  anchors?: readonly string[];
};

/** Gewählter Reiter aus `?ansicht=`; der erste ist der Standard und steht nicht in der Adresse */
export function pageTab<K extends string>(tabs: readonly PageTab<K>[], ansicht: string | string[] | undefined): K {
  return tabs.find((t) => t.key === ansicht)?.key ?? tabs[0].key;
}

/** Adresse eines Reiters; `keep` = übrige Parameter, die beim Wechseln bleiben (leere fallen weg) */
export function tabHref<K extends string>(path: string, tabs: readonly PageTab<K>[], key: K, keep: Record<string, string | null | undefined> = {}): string {
  const q = new URLSearchParams();
  if (key !== tabs[0].key) q.set("ansicht", key);
  for (const [k, v] of Object.entries(keep)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** Reiter einer langen Seite (`?ansicht=`): Links, damit jeder Reiter teilbar ist und nur seine eigenen Daten lädt */
export function PageTabs<K extends string>({ path, tabs, value, keep }: { path: string; tabs: readonly PageTab<K>[]; value: K; keep?: Record<string, string | null | undefined> }) {
  const anchors = Object.fromEntries(tabs.filter((t) => t.key !== value).flatMap((t) => (t.anchors ?? []).map((a) => [a, tabHref(path, tabs, t.key, keep)])));
  return (
    <nav className="gb__seg page-tabs" aria-label="Ansicht">
      {tabs.map((t) => (
        <Link key={t.key} href={tabHref(path, tabs, t.key, keep)} prefetch={false} scroll={false} aria-current={value === t.key ? "page" : undefined} title={t.hint}>
          <t.icon size={15} aria-hidden /> {t.label}
        </Link>
      ))}
      {Object.keys(anchors).length > 0 && <HashTab anchors={anchors} />}
    </nav>
  );
}
