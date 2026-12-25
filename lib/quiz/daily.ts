import "server-only";
import { getDb } from "../core/db";
import { loadTracker } from "../core/data";
import { processShared } from "../core/processShared";
import { factsOf, pickRound } from "./draw";
import { getQuizPool, type QuizQ } from "./quiz";

/**
 * Tagesquiz: die erste Anfrage eines Tages (Berlin) zieht eine Runde aus dem Fragentopf und legt sie in quiz_daily ab.
 * Danach bekommen alle dieselben Fragen, auch nach Neustarts. Keine Frage und kein Fakt (lib/quiz/draw.ts factsOf) aus den letzten 14 Tagesquiz.
 */
export type DailyQuiz = { day: string; version: string; questions: QuizQ[] };

const berlinDay = (t = Date.now()) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
// Neu ziehen ohne Deploy: Zeile in quiz_daily löschen; spätestens nach CHECK_MS fragt der Server neu nach
const CHECK_MS = 60_000;
const M = processShared("quiz/daily2", () => ({ quiz: null as DailyQuiz | null, checked: 0, pending: null as Promise<DailyQuiz | null> | null }));

type Row = { questions: QuizQ[]; version: string };
const ROW = `SELECT questions, extract(epoch FROM created_at)::bigint::text AS version FROM quiz_daily WHERE day = $1::date`;

async function load(day: string): Promise<DailyQuiz | null> {
  const db = await getDb();
  const have = await db.query<Row>(ROW, [day]);
  if (have.rows[0]) return { day, ...have.rows[0] };
  const { state } = await loadTracker();
  const pool = await getQuizPool(state.players);
  const recent = await db.query<{ x: QuizQ }>(
    `SELECT x FROM quiz_daily, jsonb_array_elements(questions) x WHERE day >= $1::date - 14 AND day < $1::date`,
    [day],
  );
  const used = new Set(recent.rows.map((r) => r.x.q));
  const usedFacts = new Set(recent.rows.flatMap((r) => factsOf(r.x)));
  // kein Fakt aus den letzten 14 Tagesquiz; nur wenn das keine Runde mehr ergibt, ohne diese Sperre
  let questions = pickRound(pool.filter((q) => !used.has(q.q)), usedFacts);
  if (questions.length < 6) questions = pickRound(pool);
  if (questions.length < 6) return null;
  await db.query(`INSERT INTO quiz_daily (day, questions) VALUES ($1::date, $2::jsonb) ON CONFLICT (day) DO NOTHING`, [day, JSON.stringify(questions)]);
  const r = await db.query<Row>(ROW, [day]);
  return r.rows[0] ? { day, ...r.rows[0] } : null;
}

export async function getDailyQuiz(): Promise<DailyQuiz | null> {
  const day = berlinDay();
  if (M.quiz?.day === day && Date.now() - M.checked < CHECK_MS) return M.quiz;
  M.pending ??= load(day)
    .then((q) => {
      M.quiz = q;
      M.checked = Date.now();
      return q;
    })
    .finally(() => {
      M.pending = null;
    });
  return (await M.pending.catch(() => null)) ?? (M.quiz?.day === day ? M.quiz : null);
}
