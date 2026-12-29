import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { PlayerPickNav } from "@/components/PlayerPickNav";
import { Explain } from "@/components/Explain";
import { loadTracker } from "@/lib/core/data";
import { previewGate } from "@/lib/preview/preview";
import { ATTR_MODES, getAttraction, lift, sure, type AttrMode } from "@/lib/preview/attraction";
import { playerHref } from "@/lib/ui/playerHref";
import { AttrMatrix } from "./AttrMatrix";
import { encodeCell, type AttrPair } from "./cellCode";
import "./anziehung.css";

export const metadata: Metadata = { title: "Anziehung" };

/** Ab dieser Deutlichkeit zählt ein Paar in den Listen */
const SURE = 2.5;

const MODE_INFO: Record<AttrMode, { label: string; head: string; hint: string }> = {
  mit: { label: "Mitziehen", head: "Kommt danach", hint: "Zeile kommt online → Spalte kommt binnen 30 Min. nach" },
  kommen: { label: "Gemeinsam kommen", head: "Kommen gemeinsam", hint: "Beide kommen binnen 10 Min. online" },
  zusammen: { label: "Zusammen online", head: "Zusammen online", hint: "Gleichzeitig auf dem Server" },
  weg: { label: "Abstoßen", head: "Geht danach", hint: "Zeile kommt online → Spalte (war da) geht binnen 30 Min." },
};

/** Reihenfolge nach Ähnlichkeit (Mittelwert-Verknüpfung), damit Gruppen als Blöcke erscheinen */
function seriate(idx: number[], sim: (a: number, b: number) => number): number[] {
  let groups = idx.map((i) => [i]);
  while (groups.length > 1) {
    let best = -Infinity, bi = 0, bj = 1;
    for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        let s = 0;
        for (const a of groups[i]) for (const b of groups[j]) s += sim(a, b);
        s /= groups[i].length * groups[j].length;
        if (s > best) [best, bi, bj] = [s, i, j];
      }
    const [g1, g2] = [groups[bi], groups[bj]];
    // Enden so legen, dass die ähnlichsten Spieler aneinanderstoßen
    const opts = [[...g1, ...g2], [...g1, ...[...g2].reverse()], [...[...g1].reverse(), ...g2], [...g2, ...g1]];
    const joined = opts.reduce((x, y) => (sim(y[g1.length - 1], y[g1.length]) > sim(x[g1.length - 1], x[g1.length]) ? y : x));
    groups = groups.filter((_, k) => k !== bi && k !== bj);
    groups.push(joined);
  }
  return groups[0];
}

async function Inner(props: PageProps<"/vorschau/[key]/anziehung">) {
  const root = await previewGate(props.params);
  const [sp, { state }, att] = await Promise.all([props.searchParams, loadTracker(), getAttraction()]);
  const base = `${root}/anziehung`;
  const name = (p: string) => state.players[p]?.name ?? p;
  if (!att) return <p>Keine Sitzungen.</p>;
  const P = att.players.length;
  const top = att.players.map((_, i) => i);
  // Zellen in Stunden-Reihenfolge, je Zelle ein Zeichen (Stärke-Stufe und Deutlichkeit); Sortierungen je Art als Umordnung
  const cells = Object.fromEntries(ATTR_MODES.map((m) => [m, top.map((a) => top.map((b) => (a === b ? " " : encodeCell(att.o[m][a * P + b], att.e[m][a * P + b]))).join("")).join("")])) as Record<
    AttrMode,
    string
  >;
  // deutlichste Paare je Art mit genauen Zahlen
  const pairs = Object.fromEntries(
    ATTR_MODES.map((m) => {
      const out: AttrPair[] = [];
      for (const a of top)
        for (const b of top) {
          if (a === b || (!(m === "mit" || m === "weg") && a > b)) continue;
          const o = att.o[m][a * P + b], e = att.e[m][a * P + b], l = lift(o, e), su = sure(o, e);
          if (su >= SURE && l > 1.5) out.push({ a, b, l: Math.round(l * 10) / 10, o, e: Math.round(e * 10) / 10, s: su });
        }
      return [m, out.sort((x, y) => y.l * Math.min(1, y.s / 4) - x.l * Math.min(1, x.s / 4)).slice(0, 15)];
    }),
  ) as Record<AttrMode, AttrPair[]>;
  /** Stärke mit Deutlichkeit gewichtet (unsichere Paare zählen wenig), in beide Richtungen gemittelt; Abstoßen umgekehrt */
  const w = (m: AttrMode, a: number, b: number) => {
    const o = att.o[m][a * P + b], e = att.e[m][a * P + b];
    return Math.log(lift(o, e)) * Math.min(1, sure(o, e) / 3) * (m === "weg" ? -1 : 1);
  };
  const orders = Object.fromEntries(
    ATTR_MODES.map((m) => {
      const sim = (a: number, b: number) => (w(m, a, b) + w(m, b, a)) / 2;
      const strength = top.map((a) => top.reduce((s, b) => (a === b ? s : s + Math.max(0, w(m, a, b)) + Math.max(0, w(m, b, a))), 0));
      return [m, { naehe: seriate(top, sim), staerke: top.map((_, i) => i).sort((x, y) => strength[y] - strength[x]) }];
    }),
  ) as Record<AttrMode, Record<"naehe" | "staerke", number[]>>;
  const order = top;
  const ids = order.map((i) => att.players[i]);

  const pick = att.players.map((id) => ({ id, name: name(id), uuid: state.players[id]?.uuid ?? undefined, alias: state.players[id]?.twitchLogin ?? null })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const me = typeof sp.spieler === "string" ? att.players.indexOf(sp.spieler) : -1;

  /** Deutlichste Partner eines Spielers: aus seiner Sicht (Zeile) oder der der anderen (Spalte) */
  const partners = (m: AttrMode, asRow: boolean, up: boolean) => {
    const out: { id: string; o: number; e: number; l: number }[] = [];
    for (let b = 0; b < P; b++) {
      if (b === me) continue;
      const i = asRow ? me * P + b : b * P + me;
      const o = att.o[m][i], e = att.e[m][i], l = lift(o, e);
      if (sure(o, e) >= SURE && (up ? l > 1.5 : l < 0.6)) out.push({ id: att.players[b], o, e, l });
    }
    return out.sort((x, y) => (up ? y.l - x.l : x.l - y.l)).slice(0, 6);
  };
  const lists: { title: string; m: AttrMode; asRow: boolean; up: boolean }[] =
    me < 0
      ? []
      : [
          { title: `Kommen nach ${name(att.players[me])}`, m: "mit", asRow: true, up: true },
          { title: `${name(att.players[me])} kommt nach`, m: "mit", asRow: false, up: true },
          { title: "Kommen gemeinsam", m: "kommen", asRow: true, up: true },
          { title: "Öfter zusammen online", m: "zusammen", asRow: true, up: true },
          { title: "Seltener zusammen online", m: "zusammen", asRow: true, up: false },
          { title: `Gehen, wenn ${name(att.players[me])} kommt`, m: "weg", asRow: true, up: true },
          { title: `${name(att.players[me])} geht, wenn sie kommen`, m: "weg", asRow: false, up: true },
        ];
  const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });

  return (
    <>
      <PageHead eyebrow="Vorschau" title="Anziehung" tone="grass">
        <p className="lead">Wer zieht wen auf den Server, wer kommt gemeinsam, wer geht – gemessen an den normalen Spielzeiten.</p>
      </PageHead>
      <Section tone="paper">
        <Explain>
          Vergleich: dieselben Spieler an denselben Wochentagen und Uhrzeiten eine bis drei Wochen früher oder später. Wer
          ohnehin jeden Abend um 20 Uhr kommt, zieht deshalb niemanden „mit“, nur weil andere auch um 20 Uhr kommen. ×2 heißt
          doppelt so oft wie erwartet. Blasse Felder: zu wenige Fälle. Alle {P} Spieler mit mindestens 20 Stunden. „Gruppen“ sortiert ähnliche Spieler nebeneinander, „Stärke“ die mit den deutlichsten Bindungen nach oben.
        </Explain>
        <AttrMatrix ids={ids} names={ids.map(name)} cells={cells} pairs={pairs} orders={orders} info={MODE_INFO} />
      </Section>
      <Section tone="paper" title="Ein Spieler">
        <div className="az-bar">
          <PlayerPickNav players={pick} value={me >= 0 ? att.players[me] : null} base={base} />
        </div>
        {me >= 0 && (
          <div className="az-lists">
            {lists.map((l) => {
              const rows = partners(l.m, l.asRow, l.up);
              return (
                <div key={l.title} className="box az-list" data-tone={l.m === "weg" || !l.up ? "redstone" : "diamond"}>
                  <h3 className="t-3">{l.title}</h3>
                  {rows.length ? (
                    <ol>
                      {rows.map((r) => (
                        <li key={r.id}>
                          <Link href={playerHref(r.id)}>{name(r.id)}</Link>
                          <span title={`${fmt(r.o)} mal, erwartet ${fmt(r.e)}`}>×{r.l < 1 ? r.l.toLocaleString("de-DE", { maximumSignificantDigits: 1 }) : fmt(r.l)}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="az-none">–</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>
    </>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/anziehung">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Inner {...props} />
    </Suspense>
  );
}
