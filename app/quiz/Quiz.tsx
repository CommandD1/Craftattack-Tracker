"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import { CalendarDays, Crown, Flame, Map as MapIcon, Medal, MessageSquare, Mic, Pickaxe, Play, RotateCcw, Share2, Skull, Sparkles, Trophy, Tv, type LucideProps } from "lucide-react";
import type { QuizCat, QuizQ } from "@/lib/quiz/quiz";
import { headUrl } from "@/lib/ui/format";
import { factsOf, pickRound, ROUND, shuffle } from "@/lib/quiz/draw";

/** Quiz: 12 Fragen, leicht → schwer, gemischt über alle Bereiche. Punkte je Schwierigkeit, Tempo-Bonus, Serie. Keine Frage und kein Fakt zweimal je Sitzung (sessionStorage ac.quiz.gesehen), bis der Topf leer ist. */

const SECONDS = 20;
/** Zuordnen/Sortieren braucht länger */
const MATCH_SECONDS = 40;
const secsOf = (q: QuizQ | undefined) => (q?.pairs ? MATCH_SECONDS : SECONDS);

const CAT: Record<QuizCat, { label: string; Icon: ComponentType<LucideProps> }> = {
  server: { label: "Server", Icon: Pickaxe },
  tode: { label: "Tode", Icon: Skull },
  twitch: { label: "Twitch", Icon: Tv },
  youtube: { label: "YouTube", Icon: Play },
  voice: { label: "Voicechat", Icon: Mic },
  welt: { label: "Welt", Icon: MapIcon },
  fortschritte: { label: "Fortschritte", Icon: Trophy },
  chat: { label: "Ingame-Chat", Icon: MessageSquare },
};

/**
 * picked: null = offen, 0 = richtig, sonst falsch (-1 = Zeit um). Zuordnen: order = Reihenfolge links, rorder = rechts,
 * assign[links] = gewählter rechter Index (richtig, wenn gleich), right = Anzahl richtiger Paare
 */
type Asked = { q: QuizQ; order: number[]; rorder: number[]; assign: (number | null)[]; right: number; picked: number | null; points: number; time: number };


/** Schon gestellte Fragen dieser Sitzung, bis der Tab geschlossen wird. Schlüssel: Fragetext + Antworten (ohne Reihenfolge), kurz gehasht */
const SEEN_KEY = "ac.quiz.gesehen";
const qKey = (q: QuizQ) => {
  const s = [q.q, ...q.opts.map((o) => o.label).sort(), ...(q.pairs ?? []).map((p) => JSON.stringify(p)).sort()].join("\u0001");
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36) + s.length.toString(36);
};
const readSeen = (): Set<string> => {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
};
const writeSeen = (seen: Set<string>) => {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    /* Speicher voll oder gesperrt: dann nur innerhalb der Seite */
  }
};

/**
 * Runde aus den noch nicht gestellten Fragen ziehen, ohne schon gezeigte Fakten. Reicht das nicht mehr für eine volle
 * Runde, beginnt der Topf von vorn (alle Fragen und Fakten wieder frei).
 */
function drawFresh(pool: QuizQ[], seen: Set<string>): Asked[] {
  const facts = new Set([...seen].filter((k) => k.startsWith("f:")).map((k) => k.slice(2)));
  let picked = pickRound(pool.filter((q) => !seen.has(qKey(q))), facts);
  if (picked.length < ROUND) {
    seen.clear();
    picked = pickRound(pool);
  }
  const round = toAsked(picked);
  markSeen(seen, picked);
  return round;
}
/** Fragen und ihre Fakten als gesehen merken (Fakten mit „f:“ davor) */
function markSeen(seen: Set<string>, qs: QuizQ[]) {
  for (const q of qs) {
    seen.add(qKey(q));
    for (const f of factsOf(q)) seen.add(`f:${f}`);
  }
  writeSeen(seen);
}

/** Tagesquiz: Ergebnis von heute und Tage-Serie (localStorage ac.quiz.tag) */
const DAY_KEY = "ac.quiz.tag";
type DayResult = { day: string; v?: string; score: number; marks: string; streak: number };
const berlinDay = (t = Date.now()) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" });
const readDay = (): DayResult | null => {
  try {
    return JSON.parse(localStorage.getItem(DAY_KEY) ?? "null") as DayResult | null;
  } catch {
    return null;
  }
};
function saveDay(day: string, v: string, score: number, marks: string): DayResult {
  const prev = readDay();
  const yesterday = berlinDay(new Date(`${day}T12:00:00Z`).getTime() - 86_400_000);
  const streak = prev?.day === day ? prev.streak : prev?.day === yesterday ? prev.streak + 1 : 1;
  const res = { day, v, score, marks, streak };
  try {
    localStorage.setItem(DAY_KEY, JSON.stringify(res));
  } catch {
    /* gesperrt: dann ohne Merken */
  }
  return res;
}
const marksOf = (round: Asked[]) => round.map((a) => (a.picked === 0 ? "g" : a.right > 0 ? "y" : "r")).join("");
const emoji = (marks: string) => [...marks].map((m) => (m === "g" ? "🟩" : m === "y" ? "🟨" : "🟥")).join("");

async function share(res: DayResult) {
  const text = `CraftAttack-Tagesquiz ${dayLabel(res.day)}\n${emoji(res.marks)}\n${res.score.toLocaleString("de-DE")} Punkte${res.streak > 1 ? ` · ${res.streak} Tage in Folge` : ""}`;
  const url = `${location.origin}/quiz`;
  try {
    if (navigator.share) await navigator.share({ text, url });
    else await navigator.clipboard.writeText(`${text}\n${url}`);
    return true;
  } catch {
    return false;
  }
}

/** Fragen → Spielzustand (Antworten gemischt) */
function toAsked(qs: QuizQ[]): Asked[] {
  return qs.map((q) => {
    const n = q.pairs?.length ?? 0;
    const idx = Array.from({ length: n }, (_, i) => i);
    return {
      q,
      order: q.pairs ? shuffle(idx) : shuffle(q.opts.map((_, i) => i)),
      rorder: q.sorted ? idx : shuffle(idx),
      assign: idx.map(() => null),
      right: 0,
      picked: null,
      points: 0,
      time: 0,
    };
  });
}

const head = (id: string, uuid: string | undefined, size: number) => headUrl(uuid, size, id);

function medal(ratio: number) {
  if (ratio >= 0.9) return { name: "Diamant", cls: "is-diamant" };
  if (ratio >= 0.65) return { name: "Gold", cls: "is-gold" };
  if (ratio >= 0.4) return { name: "Eisen", cls: "is-eisen" };
  return { name: "Holz", cls: "is-holz" };
}

export function Quiz({ pool }: { pool: QuizQ[] }) {
  const [round, setRound] = useState<Asked[] | null>(null);
  const [at, setAt] = useState(0);
  const [left, setLeft] = useState(SECONDS);
  const [sel, setSel] = useState<number | null>(null);
  const started = useRef(0);
  const seen = useRef<Set<string> | null>(null);
  // Tagesquiz: daily = laufende Runde ist das Tagesquiz; today = Ergebnis von heute (falls gespielt)
  const [daily, setDaily] = useState<{ day: string; v: string } | null>(null);
  const [today, setToday] = useState<DayResult | null>(null);
  const [loadingDay, setLoadingDay] = useState(false);
  const [shared, setShared] = useState(false);
  // Ergebnis von heute nur, wenn das Tagesquiz nicht inzwischen neu gezogen wurde (gleiche Version)
  useEffect(() => {
    const d = readDay();
    if (d?.day !== berlinDay()) return;
    let off = false;
    fetch("/api/quiz/tag", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ day: string; version: string }>) : null))
      .then((q) => {
        if (!off && q && q.day === d.day && q.version === d.v) setToday(d);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);

  const cur = round?.[at];
  const done = round && at >= round.length;
  const score = round?.reduce((s, a) => s + a.points, 0) ?? 0;
  const streak = (() => {
    if (!round) return 0;
    let n = 0;
    for (let i = at - (cur?.picked === null ? 1 : 0); i >= 0; i--) {
      const a = round[i];
      if (!a || a.picked === null) break;
      if (a.picked !== 0) break;
      n++;
    }
    return n;
  })();

  // Zeit läuft, solange die Frage offen ist
  useEffect(() => {
    if (!cur || cur.picked !== null) return;
    started.current = Date.now();
    const total = secsOf(cur.q);
    const t = setInterval(() => {
      const l = Math.max(0, total - (Date.now() - started.current) / 1000);
      setLeft(l);
      if (l <= 0) {
        clearInterval(t);
        answer(-1);
      }
    }, 100);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, round === null]);

  async function startDaily() {
    setLoadingDay(true);
    try {
      const res = await fetch("/api/quiz/tag", { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as { day: string; version: string; questions: QuizQ[] };
      seen.current ??= readSeen();
      markSeen(seen.current, d.questions);
      setDaily({ day: d.day, v: d.version });
      setShared(false);
      setRound(toAsked(d.questions));
      setAt(0);
      setSel(null);
      setLeft(secsOf(d.questions[0]));
    } finally {
      setLoadingDay(false);
    }
  }

  function start() {
    seen.current ??= readSeen();
    setDaily(null);
    setRound(drawFresh(pool, seen.current));
    setAt(0);
    setSel(null);
    setLeft(SECONDS);
  }

  function answer(opt: number) {
    setRound((r) => {
      if (!r) return r;
      const a = r[at];
      if (!a || a.picked !== null) return r;
      const secs = (Date.now() - started.current) / 1000;
      const total = secsOf(a.q);
      // Zuordnen: Anteil richtiger Paare (auch bei Zeitablauf zählt, was schon zugeordnet ist)
      const n = a.q.pairs?.length ?? 0;
      const good = n ? a.assign.filter((x, i) => x === i).length : 0;
      const share = n ? good / n : opt === 0 ? 1 : 0;
      const right = n ? good === n : opt === 0;
      // Serie vor dieser Frage
      let s = 0;
      for (let i = at - 1; i >= 0 && r[i].picked === 0; i--) s++;
      const mult = s >= 4 ? 2 : s >= 2 ? 1.5 : 1;
      const pts = share > 0 ? Math.round((100 * a.q.level + Math.round((50 * Math.max(0, total - secs)) / total)) * (right ? mult : 1) * share) : 0;
      const next = [...r];
      next[at] = { ...a, picked: n ? (right ? 0 : opt === -1 ? -1 : 1) : opt, right: good, points: pts, time: secs };
      return next;
    });
  }

  function next() {
    if (daily && round && at + 1 >= round.length) setToday(saveDay(daily.day, daily.v, round.reduce((s, a) => s + a.points, 0), marksOf(round)));
    setAt((x) => x + 1);
    setSel(null);
    setLeft(secsOf(round?.[at + 1]?.q));
  }

  /** Zuordnen: rechten Wert dem gewählten linken Eintrag geben (ein Wert nur einmal) */
  function assign(ri: number, li: number | null) {
    if (li === null) return;
    setRound((r) => {
      if (!r) return r;
      const a = r[at];
      if (!a || a.picked !== null) return r;
      const as = a.assign.map((x) => (x === ri ? null : x));
      as[li] = ri;
      const next = [...r];
      next[at] = { ...a, assign: as };
      return next;
    });
    // nächster noch freier Eintrag links
    const a = round![at];
    const free = a.order.find((x) => x !== li && a.assign[x] === null);
    setSel(free ?? null);
  }


  if (!round)
    return (
      <div className="qz qz-start">
        <Sparkles size={40} aria-hidden className="qz-spark" />
        <h1>CraftAttack-Quiz</h1>
        <p className="qz-sub">
          {ROUND} Fragen · leicht bis schwer · {SECONDS} Sekunden je Frage
        </p>
        <ul className="qz-cats">
          {(Object.keys(CAT) as QuizCat[]).map((c) => {
            const { label, Icon } = CAT[c];
            const n = pool.filter((q) => q.cat === c).length;
            return n ? (
              <li key={c} data-cat={c}>
                <Icon size={22} aria-hidden /> {label}
              </li>
            ) : null;
          })}
        </ul>
        <ul className="qz-rules">
          <li>
            <Crown size={18} aria-hidden /> schwere Fragen bringen mehr
          </li>
          <li>
            <Flame size={18} aria-hidden /> Serie: ab 3 richtigen ×1,5, ab 5 ×2
          </li>
        </ul>
        <div className="qz-modes">
          {today ? (
            <div className="qz-today" title="Morgen gibt es neue Fragen">
              <CalendarDays size={20} aria-hidden /> <b>{today.score.toLocaleString("de-DE")}</b>
              <span className="qz-today__marks" aria-label={`${[...today.marks].filter((m) => m === "g").length} von ${today.marks.length} richtig`}>
                {[...today.marks].map((m, i) => (
                  <i key={i} data-m={m} />
                ))}
              </span>
              {today.streak > 1 && (
                <span title="Tage in Folge">
                  <Flame size={16} aria-hidden /> {today.streak}
                </span>
              )}
              <button type="button" className="btn qz-share" onClick={async () => setShared(await share(today))} aria-label="Ergebnis teilen">
                <Share2 size={16} aria-hidden /> {shared ? "Kopiert" : "Teilen"}
              </button>
            </div>
          ) : (
            <button type="button" className="btn qz-go" onClick={startDaily} disabled={loadingDay} title="Für alle dieselben 12 Fragen, jeden Tag neu">
              <CalendarDays size={20} aria-hidden /> Tagesquiz
            </button>
          )}
          <button type="button" className={`btn ${today ? "qz-go" : "qz-free"}`} onClick={start} title="Zufällige Fragen, so oft du willst">
            Freies Spiel
          </button>
        </div>
        <p className="qz-pool">{pool.length} Fragen im Topf, jede Runde neu gemischt</p>
      </div>
    );

  if (done) {
    const right = round.filter((a) => a.picked === 0).length;
    const m = medal(right / round.length);
    return (
      <div className="qz qz-end">
        <Medal size={56} aria-hidden className={`qz-medal ${m.cls}`} />
        <h1>{score.toLocaleString("de-DE")} Punkte</h1>
        <p className="qz-sub">
          {daily && (
            <>
              <CalendarDays size={16} aria-hidden /> Tagesquiz {dayLabel(daily.day)} ·{" "}
            </>
          )}
          {right} von {round.length} richtig · {m.name}
          {daily && today && today.streak > 1 && (
            <>
              {" "}
              · <Flame size={16} aria-hidden /> {today.streak} Tage
            </>
          )}
        </p>
        <ol className="qz-review">
          {round.map((a, i) => {
            const { Icon } = CAT[a.q.cat];
            return (
              <li key={i} className={a.picked === 0 ? "is-right" : "is-wrong"}>
                <span className="qz-review__mark">{a.picked === 0 ? "✓" : "✗"}</span>
                <Icon size={16} aria-hidden />
                <span>{a.q.q}</span>
                <b>{a.q.pairs ? `${a.right} von ${a.q.pairs.length} Paaren` : a.q.opts[0].label}</b>
                {a.points > 0 && <em>+{a.points}</em>}
              </li>
            );
          })}
        </ol>
        <div className="qz-modes">
          {daily && today && (
            <button type="button" className="btn qz-go" onClick={async () => setShared(await share(today))}>
              <Share2 size={18} aria-hidden /> {shared ? "Kopiert" : "Teilen"}
            </button>
          )}
          <button type="button" className={`btn ${daily ? "qz-free" : "qz-go"}`} onClick={start}>
            <RotateCcw size={18} aria-hidden /> {daily ? "Freies Spiel" : "Nochmal"}
          </button>
        </div>
      </div>
    );
  }

  const a = cur!;
  const q = a.q;
  const { label, Icon } = CAT[q.cat];
  const open = a.picked === null;
  // Zuordnen: gewählter Eintrag links, sonst der erste noch freie
  const cs = q.pairs && open ? (sel ?? a.order.find((li) => a.assign[li] === null) ?? null) : null;
  return (
    <div className="qz qz-play" data-cat={q.cat}>
      <div className="qz-top">
        <ol className="qz-dots" aria-label="Fortschritt">
          {round.map((r, i) => (
            <li key={i} className={r.picked === null ? (i === at ? "is-now" : "") : r.picked === 0 ? "is-right" : "is-wrong"} />
          ))}
        </ol>
        <div className="qz-score">
          {streak >= 2 && (
            <span className="qz-streak" title="Serie">
              <Flame size={18} aria-hidden /> {streak}
            </span>
          )}
          <b>{score.toLocaleString("de-DE")}</b>
        </div>
      </div>
      <div className="qz-timer" aria-hidden>
        <span style={{ width: `${open ? (left / secsOf(q)) * 100 : 0}%` }} className={left < 5 ? "is-low" : ""} />
      </div>

      <div className="qz-card">
        <div className="qz-meta">
          <span className="qz-cat">
            <Icon size={18} aria-hidden /> {label}
          </span>
          <span className="qz-level" title={`Schwierigkeit ${q.level} von 3`}>
            {"★".repeat(q.level)}
            <span>{"★".repeat(3 - q.level)}</span>
          </span>
          <span className="qz-num">
            {at + 1}/{round.length}
          </span>
        </div>
        {q.face && (
          <img className="qz-face" src={head(q.face.id, q.face.uuid, 128)} alt="Kopf" width={128} height={128} />
        )}
        <h2 className="qz-q">
          {q.about && (
            <img src={head(q.about.id, q.about.uuid, 48)} alt="" width={40} height={40} />
          )}
          {q.q}
        </h2>

        {q.pairs ? (
          <div className={`qz-match${q.sorted ? " is-sort" : ""}`}>
            <ol className="qz-match__left">
              {a.order.map((li) => {
                const p = q.pairs![li];
                const ri = a.assign[li];
                const state = open ? (cs === li ? "is-sel" : "") : ri === li ? "is-right" : "is-wrong";
                return (
                  <li key={li}>
                    <button type="button" className={`qz-mleft ${state}`} disabled={!open} onClick={() => setSel(li)} aria-pressed={cs === li}>
                      {p.left.id && (
                        <img src={head(p.left.id, p.left.uuid, q.faces ? 96 : 48)} alt={q.faces ? "Kopf" : ""} width={q.faces ? 56 : 32} height={q.faces ? 56 : 32} />
                      )}
                      {!q.faces && <span className="qz-mleft__label">{p.left.label}</span>}
                      <span className="qz-mleft__pick">
                        {ri !== null ? q.pairs![ri].right : "?"}
                      </span>
                      {!open && ri !== li && <span className="qz-mleft__fix">→ {p.right}</span>}
                      {!open && p.left.value && <span className="qz-opt__value">{p.left.value}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
            {open && (
              <div className="qz-match__right">
                {a.rorder.map((ri) => (
                  <button key={ri} type="button" className={`qz-mright${a.assign.includes(ri) ? " is-used" : ""}`} disabled={cs === null} onClick={() => assign(ri, cs)}>
                    {q.pairs![ri].right}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
        <div className={`qz-opts${q.opts.length === 2 ? " is-duel" : ""}`}>
          {a.order.map((i) => {
            const o = q.opts[i];
            const state = open ? "" : i === 0 ? "is-right" : i === a.picked ? "is-wrong" : "is-dim";
            return (
              <button key={i} type="button" className={`qz-opt ${state}`} disabled={!open} onClick={() => answer(i)}>
                {o.id && !q.face && (
                  <img src={head(o.id, o.uuid, 64)} alt="" width={40} height={40} />
                )}
                <span className="qz-opt__label">{o.label}</span>
                {!open && o.value && <span className="qz-opt__value">{o.value}</span>}
              </button>
            );
          })}
        </div>
        )}

        <div className="qz-foot">
          {open && q.pairs ? (
            <button type="button" className="btn qz-next" disabled={a.assign.includes(null)} onClick={() => answer(1)}>
              Prüfen
            </button>
          ) : open ? null : (
            <span className={`qz-result ${a.picked === 0 ? "is-right" : "is-wrong"}`}>
              {a.picked === 0
                ? `Richtig! +${a.points}`
                : q.pairs && a.right > 0
                  ? `${a.right} von ${q.pairs.length} richtig · +${a.points}`
                  : a.picked === -1
                    ? "Zeit um!"
                    : "Leider falsch"}
            </span>
          )}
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
            <button type="button" className="btn qz-next" onClick={next} autoFocus>
              {at + 1 < round.length ? "Weiter" : "Ergebnis"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
