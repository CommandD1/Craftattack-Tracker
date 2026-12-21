"use client";

import { useRouter } from "next/navigation";
import { SegCaption } from "./Seg";

/**
 * Auswahlliste, die beim Wählen zur Adresse des Eintrags springt – für lange Listen, die als Umschalter (SegLinks)
 * mehrere Zeilen füllen würden. Gewählt ist `value`; passt nichts, steht der Platzhalter da.
 */
export function LinkSelect<K extends string>({
  label,
  caption,
  items,
  value,
  placeholder = "Wählen …",
}: {
  label: string;
  caption?: string;
  /** Mit fertiger Adresse je Eintrag – Funktionen kann eine Server-Seite nicht übergeben */
  items: readonly { key: K; label: string; href: string }[];
  value: K | null;
  placeholder?: string;
}) {
  const router = useRouter();
  const on = value !== null && items.some((i) => i.key === value);
  return (
    <SegCaption caption={caption}>
      <select
        className="link-select"
        aria-label={label}
        value={on ? value : ""}
        data-on={on || undefined}
        onChange={(e) => {
          const to = items.find((i) => i.key === e.target.value)?.href;
          if (to) router.push(to, { scroll: false });
        }}
      >
        {!on && <option value="">{placeholder}</option>}
        {items.map((i) => (
          <option key={i.key} value={i.key}>
            {i.label}
          </option>
        ))}
      </select>
    </SegCaption>
  );
}
