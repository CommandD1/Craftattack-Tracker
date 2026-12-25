"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, ArrowRight, Medal, Play, RotateCcw, Sparkles, Target, Users } from "lucide-react";
import type { PQ } from "@/lib/quiz/playerQuiz";

/** wie MAP_VIEW in lib/quiz/playerQuiz.ts (Server-Modul, hier nicht importierbar) */
const MAP_VIEW = 256;
import { headUrl } from "@/lib/ui/format";
import { playerHref } from "@/lib/ui/playerHref";

/**
 * Spieler-Quiz: Schätzfragen (Zahl eintippen) und Auswahlfragen („mit wem …?“), ohne Zeitdruck – gedacht für den
 * Streamer, der live seine eigenen Zahlen rät. Punkte: Auswahl 100 oder 0; Schätzen 100 bei Treffer, 50 bei
 * doppelt/halb so viel, 0 ab dem Vierfachen daneben.
 */

interface Answer {
  /** Auswahl: gewählter Index in opts (0 = richtig); Schätzen: getippte Zahl */
  pick: number;
  points: number;
  /** Zuordnen: je linkem Feld der gewählte rechte Index */
  assign?: number[];
}

const FORM = {
  est: { label: "Schätzen", Icon: Target, cat: "server" },
  opts: { label: "Auswahl", Icon: Users, cat: "voice" },
  pairs: { label: "Zuordnen", Icon: ArrowLeftRight, cat: "fortschritte" },
} as const;
const formOf = (q: PQ) => FORM[q.est ? "est" : q.pairs ? "pairs" : "opts"];

/** Kartenausschnitt (MAP_VIEW Blöcke) um x/z aus den Weltkarten-Kacheln, Mitte markiert */
function MapCut({ x, z, tiles }: { x: number; z: number; tiles: string[] }) {
  const x0 = x - MAP_VIEW / 2, z0 = z - MAP_VIEW / 2;
  return (
    <span className="qz-map" aria-hidden>
      {tiles.map((t) => {
        const [tx, tz] = t.split("_").map(Number);
        return <img key={t} src={`/weltkarte/kachel/1_${t}`} alt="" style={{ left: `${((tx * 512 - x0) / MAP_VIEW) * 100}%`, top: `${((tz * 512 - z0) / MAP_VIEW) * 100}%`, width: `${(512 / MAP_VIEW) * 100}%` }} />;
      })}
      <i />
    </span>
  );
}

const head = (id: string, uuid: string | undefined, size: number) => headUrl(uuid, size, id);
const fmt = (v: number) => Math.round(v).toLocaleString("de-DE");
/** Zahl mit Einheit („2. Platz“ ohne Leerzeichen) */
const withUnit = (v: number, unit: string) => `${fmt(v)}${unit.startsWith(".") ? "" : " "}${unit}`;

/** „1.234“, „1234“, „1,5“, „12k“ → Zahl */
function parseGuess(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/\s/g, "");
  if (!t) return null;
  const m = /^([\d.,]+)(k|tsd|mio)?$/.exec(t);
  if (!m) return null;
  // Punkt als Tausender, Komma als Dezimal (deutsch); „1.5k“ geht auch
  let n = m[1];
  if (/^\d{1,3}(\.\d{3})+$/.test(n)) n = n.replace(/\./g, "");
  n = n.replace(",", ".");
  const v = Number(n) * (m[2] === "k" || m[2] === "tsd" ? 1000 : m[2] === "mio" ? 1_000_000 : 1);
  return Number.isFinite(v) && v >= 0 ? v : null;
}

/** 100 bei Treffer, je Verdopplung/Halbierung 50 weniger */
function estPoints(guess: number, value: number): number {
  if (guess <= 0) return 0;
  return Math.max(0, Math.round(100 - 50 * Math.abs(Math.log2(guess / value))));
}

function shuffled(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function PlayerQuiz({ player, questions: initial }: { player: { id: string; name: string; uuid?: string }; questions: PQ[] }) {
  // Fragen festhalten: AutoRefresh lädt die Seite jede Minute neu, und jeder Aufruf mischt eine neue Runde. Ohne das
  // wechselten mitten im Spiel die Fragen, während Antwort-Reihenfolge und Stand zur alten Runde gehörten.
  const [questions] = useState(initial);
  /** Reihenfolge der Antworten je Frage; erst beim Start gemischt (Server und Browser rendern sonst verschieden) */
  const [orders, setOrders] = useState<number[][] | null>(null);
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<(Answer | null)[]>([]);
  const [input, setInput] = useState("");
  /** Zuordnen: gewähltes linkes Feld und bisherige Zuordnung */
  const [sel, setSel] = useState<number | null>(0);
  const [assign, setAssign] = useState<(number | null)[]>([]);

  const start = () => {
    setOrders(questions.map((q) => shuffled(q.opts?.length ?? q.pairs?.length ?? 0)));
    setAssign(questions[0]?.pairs?.map(() => null) ?? []);
    setSel(0);
    setAnswers(questions.map(() => null));
    setAt(0);
    setInput("");
  };
  const set = (a: Answer) => setAnswers((l) => l.map((x, i) => (i === at ? a : x)));
  const total = answers.reduce((s, a) => s + (a?.points ?? 0), 0);
  const done = orders !== null && at >= questions.length;

  if (!orders)
    return (
      <div className="qz qz-start">
        <img className="qz-face" src={head(player.id, player.uuid, 128)} alt="" width={128} height={128} />
        <h1>Wie gut kennst du dich, {player.name}?</h1>
        <p className="qz-sub">{questions.length} Fragen über deine eigene Season · ohne Zeitdruck</p>
        <ul className="qz-rules">
          <li>
            <Target size={18} aria-hidden /> Zahlen schätzen: je näher, desto mehr Punkte
          </li>
          <li>
            <Users size={18} aria-hidden /> Mit wem am meisten?
          </li>
        </ul>
        {questions.length ? (
          <button type="button" className="btn qz-go" onClick={start}>
            <Sparkles size={20} aria-hidden /> Los
          </button>
        ) : (
          <p className="muted">Zu {player.name} gibt es noch zu wenig Daten.</p>
        )}
      </div>
    );

  if (done) {
    const max = questions.length * 100;
    const share = total / max;
    return (
      <div className="qz qz-end">
        <Medal size={56} aria-hidden className={`qz-medal ${share >= 0.8 ? "is-diamant" : share >= 0.6 ? "is-gold" : share >= 0.4 ? "is-eisen" : "is-holz"}`} />
        <h1>{fmt(total)} Punkte</h1>
        <p className="qz-sub">
          von {fmt(max)} · {player.name}
        </p>
        <ol className="qz-review">
          {questions.map((q, i) => {
            const a = answers[i]!;
            const good = a.points >= 50;
            return (
              <li key={i} className={good ? "is-right" : "is-wrong"}>
                <span className="qz-review__mark">{good ? "✓" : "✗"}</span>
                {(() => {
                  const { Icon } = formOf(q);
                  return <Icon size={16} aria-hidden />;
                })()}
                <span>{q.q}</span>
                <b>{q.est ? `${withUnit(q.est.value, q.est.unit)} (du: ${fmt(a.pick)})` : q.pairs ? `${a.points / 25} von ${q.pairs.length} richtig` : q.opts![0].label}</b>
                {a.points > 0 && <em>+{a.points}</em>}
              </li>
            );
          })}
        </ol>
        <Link className="qz-profile" href={playerHref(player.id)}>
          <img src={head(player.id, player.uuid, 96)} alt="" width={56} height={56} />
          <span>
            <b>{player.name}</b>
            <span className="muted">Alle Zahlen im Profil</span>
          </span>
          <ArrowRight size={20} aria-hidden />
        </Link>
        <div className="qz-modes">
          <button type="button" className="btn qz-go" onClick={() => window.location.reload()}>
            <RotateCcw size={18} aria-hidden /> Neue Runde
          </button>
        </div>
      </div>
    );
  }

  const q = questions[at];
  const a = answers[at];
  const open = a === null;
  const guess = parseGuess(input);
  const form = formOf(q);
  const nextQ = () => {
    setAt(at + 1);
    setInput("");
    setAssign(questions[at + 1]?.pairs?.map(() => null) ?? []);
    setSel(0);
  };
  const place = (ri: number) => {
    if (sel === null) return;
    const l = assign.map((x) => (x === ri ? null : x));
    l[sel] = ri;
    setAssign(l);
    const free = l.findIndex((x, i) => x === null && i !== sel);
    setSel(free >= 0 ? free : null);
  };
  return (
    <div className="qz qz-play" data-cat={form.cat}>
      <div className="qz-top">
        <ol className="qz-dots" aria-label="Fortschritt">
          {questions.map((_, i) => {
            const x = answers[i];
            return <li key={i} className={x === null ? (i === at ? "is-now" : "") : x.points >= 50 ? "is-right" : "is-wrong"} />;
          })}
        </ol>
        <div className="qz-score">
          <b>{fmt(total)}</b>
        </div>
      </div>

      <div className="qz-card">
        <div className="qz-meta">
          <span className="qz-cat">
            <form.Icon size={18} aria-hidden /> {form.label}
          </span>
          <span className="qz-num">
            {at + 1}/{questions.length}
          </span>
        </div>
        <h2 className="qz-q">
          <img src={head(player.id, player.uuid, 48)} alt="" width={40} height={40} />
          {q.q}
        </h2>
        {q.img && <img className="qz-qimg" src={q.img} alt="" width={480} height={270} />}

        {q.est ? (
          <form
            className="qz-est"
            onSubmit={(e) => {
              e.preventDefault();
              if (open && guess !== null) set({ pick: guess, points: estPoints(guess, q.est!.value) });
            }}
          >
            <input
              type="text"
              inputMode="decimal"
              autoFocus
              aria-label="Deine Schätzung"
              placeholder="Deine Schätzung"
              value={input}
              disabled={!open}
              onChange={(e) => setInput(e.target.value)}
            />
            <span className="qz-est__unit">{q.est.unit}</span>
            {open && (
              <button type="submit" className="btn qz-next" disabled={guess === null}>
                Auflösen
              </button>
            )}
            {!open && (
              <p className="qz-est__truth">
                Richtig: <b>{fmt(q.est.value)}</b>{q.est.unit.startsWith(".") ? "" : " "}{q.est.unit}
                {a.pick > 0 && <span className="muted"> · {a.pick >= q.est.value ? `${(a.pick / q.est.value).toLocaleString("de-DE", { maximumFractionDigits: 1 })}× zu viel` : `${(q.est.value / a.pick).toLocaleString("de-DE", { maximumFractionDigits: 1 })}× zu wenig`}</span>}
              </p>
            )}
          </form>
        ) : q.pairs ? (
          <div className="qz-match">
            <ol className="qz-match__left">
              {q.pairs.map((p, li) => {
                const got = open ? assign[li] : a.assign![li];
                const state = open ? (sel === li ? "is-sel" : "") : got === li ? "is-right" : "is-wrong";
                return (
                  <li key={li}>
                    <button type="button" className={`qz-mleft ${state}`} disabled={!open} onClick={() => setSel(li)} aria-pressed={sel === li}>
                      <span className="qz-mleft__label">{p.left}</span>
                      <span className="qz-mleft__pick">{got !== null && got !== undefined ? q.pairs![got].right : "?"}</span>
                      {!open && got !== li && <span className="qz-mleft__fix">→ {p.right}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
            {open && (
              <div className="qz-match__right">
                {orders[at].map((ri) => (
                  <button key={ri} type="button" className={`qz-mright${assign.includes(ri) ? " is-used" : ""}`} disabled={sel === null} onClick={() => place(ri)}>
                    {q.pairs![ri].right}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className={`qz-opts${q.opts!.some((o) => o.img) ? " has-img" : ""}${q.opts!.some((o) => o.map) ? " has-map" : ""}${q.opts!.length === 2 ? " is-duel" : ""}`}>
            {orders[at].map((i) => {
              const o = q.opts![i];
              const state = open ? "" : i === 0 ? "is-right" : i === a.pick ? "is-wrong" : "is-dim";
              return (
                <button key={i} type="button" className={`qz-opt ${state}`} disabled={!open} onClick={() => set({ pick: i, points: i === 0 ? 100 : 0 })}>
                  {o.id && <img src={head(o.id, o.uuid, 64)} alt="" width={40} height={40} />}
                  {o.img && <img className="qz-opt__thumb" src={o.img} alt="" width={320} height={180} loading="lazy" />}
                  {o.map && <MapCut {...o.map} />}
                  {/* Koordinaten erst nach der Antwort: sonst wäre es ein Zahlenrätsel statt der Karte */}
                  {(!o.map || !open) && <span className="qz-opt__label">{o.label}</span>}
                  {!open && o.value && <span className="qz-opt__value">{o.value}</span>}
                </button>
              );
            })}
          </div>
        )}

        <div className="qz-foot">
          {open && q.pairs && (
            <button
              type="button"
              className="btn qz-next"
              disabled={assign.includes(null)}
              onClick={() => {
                const l = assign as number[];
                set({ pick: 0, assign: l, points: 25 * l.filter((x, i) => x === i).length });
              }}
            >
              Prüfen
            </button>
          )}
          {!open && <span className={`qz-result ${a.points >= 50 ? "is-right" : "is-wrong"}`}>{a.points > 0 ? `+${a.points}` : q.est ? "Weit daneben" : "Leider falsch"}</span>}
          {!open && q.media && (
            <a href={q.media.href} target="_blank" rel="noopener noreferrer" className="btn qz-media">
              <Play size={16} aria-hidden /> {q.media.label}
            </a>
          )}
          {!open && q.more && (
            <a href={q.more} target="_blank" rel="noreferrer" className="qz-more">
              mehr dazu
            </a>
          )}
          {!open && (
            <button
              type="button"
              className="btn qz-next"
              autoFocus
              onClick={nextQ}
            >
              {at + 1 < questions.length ? "Weiter" : "Ergebnis"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
