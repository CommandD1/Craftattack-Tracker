/**
 * Ladebalken statt „lädt …“: ein schmaler Balken, durch den ein goldener Streifen läuft (wie oben bei jedem Seitenwechsel).
 * `label` nur für Screenreader. `small`: kurz und in der Zeile (neben Schaltern), sonst volle Breite als eigener Block.
 */
export function LoadBar({ label = "Lädt", small = false, className }: { label?: string; small?: boolean; className?: string }) {
  return (
    <span className={`loadbar${small ? " loadbar--small" : ""}${className ? ` ${className}` : ""}`} role="status">
      <span className="sr-only">{label} …</span>
    </span>
  );
}
