import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Explain } from "@/components/Explain";
import { Head } from "@/components/Head";
import { PageHead } from "@/components/PageHead";
import { PrefixTag } from "@/components/PrefixTag";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { TeamBoard } from "@/components/team/TeamBoard";
import { getTeamBoard } from "@/lib/community/teamBoard";
import { loadTracker } from "@/lib/core/data";
import { dayDm, getPrefixHistory, isClan, prefixGroups } from "@/lib/players/prefixHistory";
import { playerHref } from "@/lib/ui/playerHref";
import "../praefixe.css";

type Props = PageProps<"/praefixe/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const [{ id }, h] = await Promise.all([params, getPrefixHistory()]);
  const style = h?.styles[id];
  if (!style) return { title: "Präfixe", robots: { index: false } };
  return { title: `[${style.text}]`, description: `Der Clan [${style.text}] auf Craft Attack 14: Mitglieder, Werte im Vergleich mit den anderen Clans und Verlauf.` };
}

/** Ein Clan: wer ihn trägt und die Werte seiner Mitglieder zusammen, verglichen mit den anderen Clans */
async function Inner({ params }: Pick<Props, "params">) {
  await connection();
  const [{ id }, { state }, h] = await Promise.all([params, loadTracker(), getPrefixHistory()]);
  const style = h?.styles[id];
  if (!h || !style) notFound();

  const groups = prefixGroups(h);
  const nowOf = (key: string) => [...new Set((groups.get(key) ?? []).filter((m) => m.now && state.players[m.player]).map((m) => m.player))];
  const mine = (groups.get(id) ?? []).filter((m) => state.players[m.player]);
  const now = mine.filter((m) => m.now).sort((a, b) => b.seen - a.seen);
  const before = mine.filter((m) => !m.now && !now.some((x) => x.player === m.player));
  const clans = [...groups.keys()]
    .filter((key) => h.styles[key] && isClan(h.styles[key].text))
    .map((key) => ({ key, label: h.styles[key].text, href: `/praefixe/${key}`, members: nowOf(key), style: h.styles[key] }))
    // Einer allein ist kein Clan
    .filter((c) => c.members.length > 1)
    .sort((a, b) => b.members.length - a.members.length);
  const board = clans.some((c) => c.key === id) ? await getTeamBoard(clans, id) : null;

  return (
    <>
      <PageHead
        eyebrow={<Link href="/praefixe">Präfixe</Link>}
        title={<PrefixTag p={style} />}
      >
        <p className="lead">
          {now.length === 1 ? "Ein Mitglied" : `${now.length} Mitglieder`}
          {before.length > 0 && `, ${before.length} früher`}{" "}
          <Explain>
            Mitglied ist, wer das Präfix zuletzt im Ingame-Chat trug, soweit in einem Stream zu lesen. Alle Werte gelten für die heutigen Mitglieder über die ganze Staffel, auch für die Zeit, bevor sie dazukamen. <b>Je Kopf</b> ist der Durchschnitt, <b>je Spielstunde</b>
            teilt alles durch die gemeinsame Spielzeit. Im Vergleich stehen Clans mit mindestens zwei Mitgliedern.
          </Explain>
        </p>
      </PageHead>
      <Section tone="paper">
        <ul className="pf-now">
          {[...now, ...before].map((m) => (
            <li key={`${m.player}-${m.from}`} data-old={!m.now || undefined}>
              <Link href={playerHref(m.player)} prefetch={false} title={m.now ? `seit ${dayDm(m.from)}` : `${dayDm(m.from)}–${dayDm(m.to)}`}>
                <Head id={m.player} uuid={state.players[m.player].uuid} name={state.players[m.player].name} size={26} src={52} decorative /> {state.players[m.player].name}
              </Link>
              {!m.now && <small> bis {dayDm(m.to)}</small>}
            </li>
          ))}
        </ul>
        {board && (
          <>
            <h2 className="t-2 pf-eval">Auswertung</h2>
            <TeamBoard key={id} d={board} others="Clans" />
          </>
        )}
      </Section>
    </>
  );
}

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Präfixe" title="Clan" />}>
      <Inner params={params} />
    </Suspense>
  );
}
