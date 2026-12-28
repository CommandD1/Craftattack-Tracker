import { SegLinks } from "@/components/Seg";

const VIEWS = [
  { key: "aktivitaet", label: "Aktivität", hint: "Welche Gruppen gab es, und wann waren sie aktiv?" },
  { key: "entwicklung", label: "Tag für Tag", hint: "Wer wechselte, wer sprang, welche Gruppen fanden sich?" },
] as const;

/** Umschalter zwischen den beiden Gruppen-Seiten; der gewählte Spieler bleibt */
export function GroupTabs({ value, player }: { value: (typeof VIEWS)[number]["key"]; player: string | null }) {
  return <SegLinks label="Ansicht" items={VIEWS} value={value} href={(k) => `/verbindungen/${k}${player ? `?spieler=${encodeURIComponent(player)}` : ""}`} />;
}
