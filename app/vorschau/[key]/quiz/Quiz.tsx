"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import { Crown, Flame, Map as MapIcon, Medal, MessageSquare, Mic, Pickaxe, Play, RotateCcw, Skull, Sparkles, Trophy, Tv, type LucideProps } from "lucide-react";
import type { QuizCat, QuizQ } from "@/lib/preview/quiz";
import { headUrl } from "@/lib/ui/format";

/** Quiz: 12 Fragen, leicht → schwer, gemischt über alle Bereiche. Punkte je Schwierigkeit, Tempo-Bonus, Serie, ein 50:50-Joker. */

const ROUND = 12;
const PER_LEVEL: Record<1 | 2 | 3, number> = { 1: 4, 2: 4, 3: 4 };
const SECONDS = 20;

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

type Asked = { q: QuizQ; order: number[]; picked: number | null; points: number; time: number };

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** Runde ziehen: je Stufe einige Fragen, keine Fragenart doppelt, Bereiche möglichst verschieden */
function draw(pool: QuizQ[]): Asked[] {
  const kinds = new Set<string>();
  const cats = new Map<QuizCat, number>();
  const kindBase = (k: string) => k.replace(/-.*$/, "");
  const picked: QuizQ[] = [];
  const take = (q: QuizQ) => {
    picked.push(q);
    kinds.add(q.kind);
    kinds.add(kindBase(q.kind) === "duell" ? "duell" : q.kind);
    cats.set(q.cat, (cats.get(q.cat) ?? 0) + 1);
  };
  for (const lv of [1, 2, 3] as const) {
    const cand = shuffle(pool.filter((q) => q.level === lv));
    let n = 0;
    // erst neue Bereiche, dann den Rest
    for (const pass of [0, 1, 2])
      for (const q of cand) {
        if (n >= PER_LEVEL[lv]) break;
        if (picked.includes(q) || kinds.has(q.kind) || (kindBase(q.kind) === "duell" && kinds.has("duell") && pass < 2)) continue;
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
  return picked.slice(0, ROUND).map((q) => ({ q, order: shuffle(q.opts.map((_, i) => i)), picked: null, points: 0, time: 0 }));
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
  const [joker, setJoker] = useState(true);
  const [hidden, setHidden] = useState<number[]>([]);
  const started = useRef(0);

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
    const t = setInterval(() => {
      const l = Math.max(0, SECONDS - (Date.now() - started.current) / 1000);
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
    setRound(draw(pool));
    setAt(0);
    setJoker(true);
    setHidden([]);
    setLeft(SECONDS);
  }

  function answer(opt: number) {
    setRound((r) => {
      if (!r) return r;
      const a = r[at];
      if (!a || a.picked !== null) return r;
      const secs = (Date.now() - started.current) / 1000;
      const right = opt === 0;
      // Serie vor dieser Frage
      let s = 0;
      for (let i = at - 1; i >= 0 && r[i].picked === 0; i--) s++;
      const mult = s >= 4 ? 2 : s >= 2 ? 1.5 : 1;
      const pts = right ? Math.round((100 * a.q.level + Math.round(50 * Math.max(0, SECONDS - secs) / SECONDS)) * mult) : 0;
      const next = [...r];
      next[at] = { ...a, picked: opt, points: pts, time: secs };
      return next;
    });
  }

  function next() {
    setAt((x) => x + 1);
    setHidden([]);
    setLeft(SECONDS);
  }

  function fifty() {
    if (!cur || !joker || cur.picked !== null || cur.q.opts.length < 4) return;
    setJoker(false);
    setHidden(shuffle([1, 2, 3]).slice(0, 2));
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
          <li>
            <b>50:50</b> einmal pro Runde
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
                <b>{a.q.opts[0].label}</b>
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
        <span style={{ width: `${open ? (left / SECONDS) * 100 : 0}%` }} className={left < 5 ? "is-low" : ""} />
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

        <div className={`qz-opts${q.opts.length === 2 ? " is-duel" : ""}`}>
          {a.order.map((i) => {
            const o = q.opts[i];
            const state = open ? "" : i === 0 ? "is-right" : i === a.picked ? "is-wrong" : "is-dim";
            const gone = open && hidden.includes(i);
            return (
              <button key={i} type="button" className={`qz-opt ${state}${gone ? " is-gone" : ""}`} disabled={!open || gone} onClick={() => answer(i)}>
                {o.id && !q.face && (
                  <img src={head(o.id, o.uuid, 64)} alt="" width={40} height={40} />
                )}
                <span className="qz-opt__label">{o.label}</span>
                {!open && o.value && <span className="qz-opt__value">{o.value}</span>}
              </button>
            );
          })}
        </div>

        <div className="qz-foot">
          {open ? (
            <button type="button" className="btn qz-joker" disabled={!joker || q.opts.length < 4} onClick={fifty}>
              50:50
            </button>
          ) : (
            <span className={`qz-result ${a.picked === 0 ? "is-right" : "is-wrong"}`}>
              {a.picked === 0 ? `Richtig! +${a.points}` : a.picked === -1 ? "Zeit um!" : "Leider falsch"}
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
