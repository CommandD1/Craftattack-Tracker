"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import { Crown, Flame, Map as MapIcon, Medal, MessageSquare, Mic, Pickaxe, Play, RotateCcw, Skull, Sparkles, Trophy, Tv, type LucideProps } from "lucide-react";
import type { QuizCat, QuizQ } from "@/lib/quiz/quiz";
import { headUrl } from "@/lib/ui/format";

/** Quiz: 12 Fragen, leicht → schwer, gemischt über alle Bereiche. Punkte je Schwierigkeit, Tempo-Bonus, Serie. Keine Frage zweimal je Sitzung (sessionStorage ac.quiz.gesehen). */

const ROUND = 12;
const PER_LEVEL: Record<1 | 2 | 3, number> = { 1: 4, 2: 4, 3: 4 };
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

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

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
 * Runde aus den noch nicht gestellten Fragen ziehen. Reichen sie nicht mehr für eine volle Runde, beginnt der Topf von
 * vorn (alle Fragen wieder frei).
 */
function drawFresh(pool: QuizQ[], seen: Set<string>): Asked[] {
  let fresh = pool.filter((q) => !seen.has(qKey(q)));
  if (fresh.length < ROUND * 2) {
    seen.clear();
    fresh = pool;
  }
  const round = draw(fresh);
  for (const a of round) seen.add(qKey(a.q));
  writeSeen(seen);
  return round;
}

/** Runde ziehen: je Stufe einige Fragen, keine Fragenart doppelt, Bereiche möglichst verschieden */
function draw(pool: QuizQ[]): Asked[] {
  const kinds = new Set<string>();
  const cats = new Map<QuizCat, number>();
  const kindBase = (k: string) => k.replace(/-.*$/, "");
  // Familien, von denen eine Runde möglichst nur eine Frage hat (Duell, Wert auswählen, Zuordnen, Sortieren, Wer nicht)
  const FAMILY = new Set(["duell", "match", "sort", "nicht"]);
  // Zahl-Fragen: mehrere je Runde, aber nicht zu viele
  const ZAHL_MAX = 4;
  const zahl = () => picked.filter((x) => kindBase(x.kind) === "zahl").length;
  const picked: QuizQ[] = [];
  const take = (q: QuizQ) => {
    picked.push(q);
    kinds.add(q.kind);
    kinds.add(FAMILY.has(kindBase(q.kind)) ? kindBase(q.kind) : q.kind);
    cats.set(q.cat, (cats.get(q.cat) ?? 0) + 1);
  };
  // jede Runde: eine Zuordnen-/Sortier-Frage, zwei Zahl-Fragen, eine „Wer nicht“-Frage
  const count = new Map<number, number>();
  for (const fam of [["match", "sort"], ["zahl"], ["zahl"], ["nicht"]]) {
    const [q] = shuffle(pool.filter((x) => fam.includes(kindBase(x.kind)) && !picked.includes(x) && !kinds.has(x.kind)));
    if (q) {
      take(q);
      count.set(q.level, (count.get(q.level) ?? 0) + 1);
    }
  }
  for (const lv of [1, 2, 3] as const) {
    const cand = shuffle(pool.filter((q) => q.level === lv));
    let n = count.get(lv) ?? 0;
    // erst neue Bereiche, dann den Rest
    for (const pass of [0, 1, 2])
      for (const q of cand) {
        if (n >= PER_LEVEL[lv]) break;
        if (picked.includes(q) || kinds.has(q.kind) || (FAMILY.has(kindBase(q.kind)) && kinds.has(kindBase(q.kind)) && pass < 2)) continue;
        if (kindBase(q.kind) === "zahl" && zahl() >= ZAHL_MAX) continue;
        if (pass === 0 && (cats.get(q.cat) ?? 0) > 0) continue;
        if (pass === 1 && (cats.get(q.cat) ?? 0) > 2) continue;
        take(q);
        n++;
      }
  }
  // zu wenig Fragen einer Stufe: auffüllen
  for (const q of shuffle(pool)) {
    if (picked.length >= ROUND) break;
    if (!picked.includes(q) && !kinds.has(q.kind)) take(q);
  }
  picked.sort((a, b) => a.level - b.level);
  return picked.slice(0, ROUND).map((q) => {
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

  function start() {
    seen.current ??= readSeen();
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
        <button type="button" className="btn qz-go" onClick={start}>
          Los geht&apos;s
        </button>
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
          {right} von {round.length} richtig · {m.name}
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
        <button type="button" className="btn qz-go" onClick={start}>
          <RotateCcw size={18} aria-hidden /> Nochmal
        </button>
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
