import { DataTable } from "@/components/DataTable";
import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import { dmTimeFmt } from "@/lib/ui/dateFormats";
import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/Skeletons";
import { Pager, pageOf, ViewLinks, withQuery } from "../../Pager";
import { previewGate } from "@/lib/preview/preview";
import { loadChatNames, type ReadName } from "@/lib/preview/chatNames";
import { loadTracker } from "@/lib/core/data";
import { num } from "@/lib/ui/format";
import { NameList, type NameRow } from "./NameList";
import "../../../../youtube/youtube.css";

export const metadata: Metadata = { title: "Ingame-Namen" };

const KIND: Record<string, string> = { chat: "Nachricht", advancement: "Erfolg", join: "Beitritt", leave: "Abgang", death: "Tod", waypoint: "Wegpunkt" };

const VIEWS = { auffaellig: "Auffällig", alle: "Alle Spieler" };
const SUSPICIOUS = 0.6;
const SIZE = 100;

/** Für den Browser nur, was die Liste zeigt: 3 Schreibweisen, 3 „auch bei“, ohne Ereignisarten */
const slim = (owner: string, n: ReadName): NameRow => ({ owner, n: { ...n, raws: n.raws.slice(0, 3), also: n.also.slice(0, 3), kinds: {} } });

async function Inner(props: PageProps<"/vorschau/[key]/chat/namen">) {
  const root = await previewGate(props.params);
  const [data, { state }] = await Promise.all([loadChatNames(), loadTracker()]);
  const players = Object.values(state.players)
    .map((p) => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";
  const chosen = data?.players.find((p) => p.id === sp.spieler) ?? null;
  const view: keyof typeof VIEWS = chosen || sp.ansicht === "alle" ? "alle" : "auffaellig";
  const owners = (data?.players ?? []).filter((p) => !q || `${p.id} ${p.name} ${p.mc ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  // von Hand bestätigt (Regel zeigt auf denselben Spieler) = nicht auffällig
  const odd = (owner: string, n: ReadName) => n.sim < SUSPICIOUS && n.rule !== owner;
  const found = chosen
    ? chosen.names.map((n) => ({ owner: chosen.id, n }))
    : view === "alle"
      ? []
      : owners.flatMap((p) => p.names.filter((n) => odd(p.id, n)).map((n) => ({ owner: p.id, n }))).sort((a, b) => b.n.n - a.n.n);
  const at = pageOf(sp.seite, found.length, SIZE);
  const rows = found.slice(at.from, at.to).map((r) => slim(r.owner, r.n));
  const base = `${root}/chat/namen`;
  const name = (id: string) => state.players[id]?.name ?? id;
  return (
    <div className="cq">
      <PageHead eyebrow={<>Vorschau · <Link href={`${root}/chat`}>Ingame-Chat</Link> · <Link href={`${root}/chat/qualitaet`}>Qualität</Link></>} title="Ingame-Namen">
        <p className="lead">
          Welche gelesenen Namen welchem Spieler zugeordnet sind. Die Texterkennung verwechselt ähnliche Zeichen (m/n, l/i, 0/O …); diese Varianten sind
          zusammengelegt. Eine Regel gilt für alle Lesungen dieses Namens, auch künftige, und wirkt nach der nächsten Chat-Auswertung.
          {data ? ` Stand ${dmTimeFmt.format(new Date(data.made))} Uhr.` : ""}
        </p>
      </PageHead>
      <Section>
        {!data ? (
          <p>Noch keine Daten (scripts/chat/export-chat-names.mjs).</p>
        ) : (
          <div className="cn">
            <div className="cr__bar">
              <ViewLinks views={VIEWS} view={view} href={(v) => withQuery(base, { ansicht: v === "alle" ? v : null, q })} />
              <form className="cr__pick" action={base}>
                {view === "alle" && <input type="hidden" name="ansicht" value="alle" />}
                <label>
                  Spieler <input type="search" name="q" defaultValue={q} placeholder="Name …" />
                </label>
              </form>
            </div>
            {view === "alle" && !chosen ? (
              <ul className="cn-players">
                {owners.map((p) => {
                  const n = p.names.filter((x) => x.sim < SUSPICIOUS).length;
                  return (
                    <li key={p.id}>
                      <Link href={withQuery(base, { spieler: p.id })} prefetch={false}>
                        <b>{p.name}</b>
                      </Link>{" "}
                      <span className="muted">Minecraft: {p.mc ?? "?"}</span> · {num(p.total)} Lesungen, {num(p.names.length)} Schreibweisen
                      {n > 0 && `, ${num(n)} auffällig`}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <>
                <NameList key={`${chosen?.id ?? ""}-${q}-${at.page}`} rows={rows} withOwner={!chosen} players={players} endpoint={`${base}/daten`}>
                  <p className="muted">
                    {chosen ? (
                      <>
                        <b>{chosen.name}</b>, Minecraft: {chosen.mc ?? "?"} · {num(chosen.total)} Lesungen, {num(chosen.names.length)} Schreibweisen
                      </>
                    ) : (
                      <>{num(found.length)} gelesene Namen, die dem zugeordneten Spieler wenig ähneln (unter {Math.round(SUSPICIOUS * 100)} %) und nicht schon per Regel bestätigt sind, häufigste zuerst.</>
                    )}
                  </p>
                </NameList>
                <Pager label="Namen" page={at.page} pages={at.pages} href={(p) => withQuery(base, { spieler: chosen?.id, q: chosen ? null : q, seite: p > 1 ? p : null })} />
              </>
            )}
          </div>
        )}
      </Section>
      {data?.mixed && data.mixedStats && (
        <Section title="Zusammengelegte Ereignisse verschiedener Spieler" tone="paper">
          <p className="yt-lead">
            Schreiben viele gleichzeitig dasselbe („liege wie“, „vote …“), legt die Auswertung die Lesungen zu einem Ereignis zusammen, obwohl sie von verschiedenen
            Spielern stammen. Betroffen: {num(data.mixedStats.mixed)} von {num(data.mixedStats.events)} mehrfach gelesenen Ereignissen, darin etwa{" "}
            {num(data.mixedStats.lost)} Nachrichten anderer Spieler. Das ist ein Fehler der Zusammenfassung, keine Namensfrage – eine Regel hilft hier nicht.
          </p>
          <DataTable
            head={[
              "Zeit",
              "Art",
              "Text",
              "gezählt für",
              "gelesene Spieler (Lesungen)",
            ]}
          >
            {data.mixed.slice(0, 40).map((m) => (
              <tr key={m.id}>
                <td>{dmTimeFmt.format(new Date(m.at))}</td>
                <td>{KIND[m.kind] ?? m.kind}</td>
                <td>{m.text}</td>
                <td>
                  <b>{name(m.player)}</b>
                </td>
                <td>
                  <small>{m.who.map(([p, c]) => `${name(p)} ${c}`).join(", ")}</small>
                </td>
              </tr>
            ))}
          </DataTable>
        </Section>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/vorschau/[key]/chat/namen">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="Vorschau" title="Ingame-Namen" figs={0} />}>
      <Inner {...props} />
    </Suspense>
  );
}
