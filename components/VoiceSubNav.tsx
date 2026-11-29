import Link from "next/link";

/** Umschalter zwischen Voicechat-Übersicht und -Zeitstrahl (im Seitenkopf beider Seiten) */
export function VoiceSubNav({ current }: { current: "uebersicht" | "zeitstrahl" }) {
  return (
    <nav className="vsub" aria-label="Voicechat-Ansicht">
      <Link href="/voicechat" aria-current={current === "uebersicht" ? "page" : undefined}>
        Übersicht
      </Link>
      <Link href="/voicechat/zeitstrahl" aria-current={current === "zeitstrahl" ? "page" : undefined}>
        Zeitstrahl
      </Link>
    </nav>
  );
}
