import { PageHead } from "@/components/PageHead";
import Link from "next/link";

export default function NotFound() {
  return (
    <PageHead eyebrow="404" title="Nicht gefunden">
      <p>Diese Seite gibt es nicht, oder der Spieler ist dem Tracker noch nie begegnet.</p>
      <div className="cluster" style={{ marginTop: 24 }}>
        <Link className="btn" data-tone="white" href="/">
          Zur Übersicht
        </Link>
        <Link className="btn" data-tone="ink" href="/spieler">
          Alle Spieler
        </Link>
      </div>
    </PageHead>
  );
}
