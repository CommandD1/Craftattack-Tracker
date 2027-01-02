"use client";

import { LoadBar } from "@/components/LoadBar";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Head } from "@/components/Head";
import { PrefixTag, type PrefixLook } from "@/components/PrefixTag";
import { Icon } from "@/components/Icons";
import { PlayerMulti } from "@/components/PlayerSearch";
import { Seg } from "@/components/Seg";
import type { ChatEntry } from "@/lib/chat/ingameChat";
import { hourFmt, timeFmt } from "@/lib/ui/dateFormats";
import { num } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";
import { postJson } from "@/lib/ui/postJson";

type People = Record<string, { name: string; uuid: string | null }>;
type Adv = Record<string, { title: string; desc: string; frame: "task" | "goal" | "challenge" }>;
type Show = "all" | "c" | "x";

const SHOW = [
  { key: "all", label: "Alles" },
  { key: "c", label: "Nur Nachrichten" },
  { key: "x", label: "Nur Tode und Fortschritte" },
] as const;
const FRAME = { task: "hat den Fortschritt", goal: "hat das Ziel", challenge: "hat die Herausforderung" };
const hourOf = (t: number) => Number.parseInt(hourFmt.format(new Date(t)), 10);

/** Der Chat eines Tages im Aussehen des Minecraft-Chats */
/** So viele Nachrichten je Portion: ein ganzer Tag wären über tausend Zeilen auf einmal */
const CHUNK = 150;

export function ChatDay({ day, endpoint, hours, people, adv, initialWho = [], prefixes = {} }: { day: string; endpoint: string; hours: number[]; people: People; adv: Adv; initialWho?: string[]; prefixes?: Record<string, PrefixLook> }) {
  const [entries, setEntries] = useState<ChatEntry[] | null>(null);
  const [error, setError] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [who, setWhoState] = useState<string[]>(initialWho);
  // Ausschnitt: ab der gewählten Stunde, unten und oben auf Klick mehr
  const [from, setFrom] = useState(0);
  const [count, setCount] = useState(CHUNK);
  const restart = () => {
    setFrom(0);
    setCount(CHUNK);
  };
  // Auswahl auch in der Adresse (teilen, neu laden), ohne die Seite neu zu laden
  const setWho = (ids: string[]) => {
    setWhoState(ids);
    restart();
    const u = new URL(window.location.href);
    if (ids.length) u.searchParams.set("spieler", ids.join(","));
    else u.searchParams.delete("spieler");
    u.searchParams.set("tag", day);
    window.history.replaceState(window.history.state, "", u);
  };
  const [reported, setReported] = useState<ReadonlySet<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const name = (id: string) => people[id]?.name ?? id;

  useEffect(() => {
    let on = true;
    postJson<{ entries: ChatEntry[] }>(endpoint, { tag: day })
      .then((r) => on && setEntries(r.entries))
      .catch(() => on && setError("Der Chat konnte nicht geladen werden. Lade die Seite neu."));
    return () => {
      on = false;
    };
  }, [endpoint, day]);

  const writers = useMemo(() => {
    const n = new Map<string, number>();
    for (const e of entries ?? []) n.set(e.p, (n.get(e.p) ?? 0) + 1);
    return [...n.keys()].sort((a, b) => (people[a]?.name ?? a).localeCompare(people[b]?.name ?? b, "de"));
  }, [entries, people]);

  const list = useMemo(() => (entries ?? []).filter((e) => (!who.length || who.includes(e.p)) && (show === "all" || (e.k === "c") === (show === "c"))), [entries, who, show]);
  const start = Math.min(from, Math.max(0, list.length - 1));
  const groups = useMemo(() => {
    const out: { hour: number; key: number; items: ChatEntry[] }[] = [];
    for (const e of list.slice(start, start + count)) {
      const hour = hourOf(e.t);
      if (out.at(-1)?.hour !== hour) out.push({ hour, key: e.t, items: [] });
      out.at(-1)!.items.push(e);
    }
    return out;
  }, [list, start, count]);
  const rest = list.length - start - count;

  const jump = (hour: number) => {
    const i = list.findIndex((e) => hourOf(e.t) >= hour);
    if (i < 0) return;
    setFrom(i);
    setCount(CHUNK);
    if (box.current) box.current.scrollTop = 0;
  };
  const earlier = () => {
    const step = Math.min(CHUNK, start);
    setFrom(start - step);
    setCount(count + step);
  };
  const report = (id: string) => {
    setReported((s) => new Set(s).add(id));
    postJson(endpoint, { melden: id }).catch(() =>
      setReported((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      }),
    );
  };

  const max = Math.max(1, ...hours);
  return (
    <div className="ic-day">
      <div className="ic-tools">
        <Seg
          label="Anzeigen"
          caption="Anzeigen"
          items={SHOW}
          value={show}
          onPick={(k) => {
            setShow(k);
            restart();
          }}
        />
        <div className="ic-who">
          <PlayerMulti
            players={writers.map((id) => ({ id, name: name(id), uuid: people[id]?.uuid ?? undefined }))}
            selected={who}
            onAdd={(id) => setWho([...who, id])}
            onRemove={(id) => setWho(who.filter((x) => x !== id))}
            onClear={() => setWho([])}
            allLabel="Alle Spieler"
          />
        </div>
      </div>
      <div className="ic-hours" role="group" aria-label="Zur Uhrzeit springen">
        {hours.map((n, h) => (
          <button key={h} type="button" onClick={() => jump(h)} title={`${h} Uhr: ${num(n)} Nachrichten`} aria-label={`${h} Uhr, ${n} Nachrichten`}>
            <i style={{ height: `${(100 * n) / max}%` }} />
            <small>{h}</small>
          </button>
        ))}
      </div>
      <div className="ic-mc ic-mc--day" ref={box} tabIndex={0} role="region" aria-label="Chatverlauf">
        {error ? (
          <p className="ic-mc__cap">{error}</p>
        ) : !entries ? (
          <LoadBar label="Chat" />
        ) : groups.length === 0 ? (
          <p className="ic-mc__cap">Nichts gefunden.</p>
        ) : (
          <>
            {start > 0 && (
              <button type="button" className="ic-more" onClick={earlier}>
                {num(start)} frühere
              </button>
            )}
            {groups.map((g) => (
            <section key={g.key} data-hour={g.hour}>
              <h3>{g.hour} Uhr</h3>
              <ol>
                {g.items.map((e) => (
                  <li key={e.i} data-k={e.k} data-off={reported.has(e.i) || undefined}>
                    <time dateTime={new Date(e.t).toISOString()}>{timeFmt.format(new Date(e.t))}</time>
                    <Head id={e.p} uuid={people[e.p]?.uuid} name={name(e.p)} size={18} src={32} decorative />
                    <span className="ic-msg">
                      <Msg e={e} name={name(e.p)} known={!!people[e.p]} adv={adv} prefix={prefixes[e.p]} />
                    </span>
                    <span className="ic-act">
                      {e.k === "c" &&
                        (reported.has(e.i) ? (
                          <small>gemeldet</small>
                        ) : (
                          <button type="button" className="ic-report" onClick={() => report(e.i)} title="Falsch gelesen? Fehler melden" aria-label={`Fehler melden: Nachricht von ${name(e.p)}`}>
                            <Icon.flag aria-hidden="true" />
                          </button>
                        ))}
                      {e.href && (
                        <a href={e.href} target="_blank" rel="noopener" title={`Im VOD von ${name(e.by ?? e.p)} ansehen`} aria-label={`Im VOD von ${name(e.by ?? e.p)} ansehen`}>
                          <Icon.twitch aria-hidden="true" />
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
            ))}
            {rest > 0 && (
              <button type="button" className="ic-more" onClick={() => setCount(count + CHUNK)}>
                {num(rest)} weitere
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Msg({ e, name, known, adv, prefix }: { e: ChatEntry; name: string; known: boolean; adv: Adv; prefix?: PrefixLook }) {
  const who = known ? (
    <Link href={playerHref(e.p)} prefetch={false}>
      {name}
    </Link>
  ) : (
    name
  );
  if (e.k === "c")
    return (
      <>
        {prefix && (
          <>
            <PrefixTag p={prefix} bare title="Präfix an diesem Tag (aus den Streams gelesen)" />{" "}
          </>
        )}
        &lt;{who}&gt; <span data-liege={e.l}>{e.x}</span>
      </>
    );
  if (e.k === "d")
    return (
      <>
        {who} ist gestorben{e.x && ` (${e.x}-mal)`}
      </>
    );
  const a = adv[e.x];
  return (
    <>
      {who} {FRAME[a?.frame ?? "task"]}{" "}
      <span className="ic-adv" data-frame={a?.frame} title={a?.desc}>
        [{a?.title ?? e.x}]
      </span>{" "}
      {a?.frame === "goal" ? "erreicht" : a?.frame === "challenge" ? "abgeschlossen" : "erzielt"}
    </>
  );
}
