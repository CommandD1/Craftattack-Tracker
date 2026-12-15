import "server-only";
import { getDb } from "../core/db";
import { loadTracker } from "../core/data";
import { processShared } from "../core/processShared";
import { pickRound } from "./draw";
import { getQuizPool, type QuizQ } from "./quiz";

/**
 * Tagesquiz: die erste Anfrage eines Tages (Berlin) zieht eine Runde aus dem Fragentopf und legt sie in quiz_daily ab.
 * Danach bekommen alle dieselben Fragen, auch nach Neustarts. Keine Frage aus den letzten 14 Tagesquiz.
 */
export type DailyQuiz = { day: string; questions: QuizQ[] };

const berlinDay = (t = Date.now()) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const M = processShared("quiz/daily", () => ({ day: "", quiz: null as DailyQuiz | null, pending: null as Promise<DailyQuiz | null> | null }));

async function load(day: string): Promise<DailyQuiz | null> {
  const db = await getDb();
  const have = await db.query<{ questions: QuizQ[] }>(`SELECT questions FROM quiz_daily WHERE day = $1::date`, [day]);
  if (have.rows[0]) return { day, questions: have.rows[0].questions };
  const { state } = await loadTracker();
  const pool = await getQuizPool(state.players);
  const recent = await db.query<{ q: string }>(
    `SELECT x->>'q' AS q FROM quiz_daily, jsonb_array_elements(questions) x WHERE day >= $1::date - 14 AND day < $1::date`,
    [day],
  );
  const used = new Set(recent.rows.map((r) => r.q));
  const fresh = pool.filter((q) => !used.has(q.q));
  const questions = pickRound(fresh.length >= 40 ? fresh : pool);
  if (questions.length < 6) return null;
  await db.query(`INSERT INTO quiz_daily (day, questions) VALUES ($1::date, $2::jsonb) ON CONFLICT (day) DO NOTHING`, [day, JSON.stringify(questions)]);
  const r = await db.query<{ questions: QuizQ[] }>(`SELECT questions FROM quiz_daily WHERE day = $1::date`, [day]);
  return r.rows[0] ? { day, questions: r.rows[0].questions } : null;
}

export async function getDailyQuiz(): Promise<DailyQuiz | null> {
  const day = berlinDay();
  if (M.day === day && M.quiz) return M.quiz;
  if (M.day !== day || !M.pending) {
    M.day = day;
    M.pending = load(day).finally(() => {
      M.pending = null;
    });
  }
  const quiz = await M.pending?.catch(() => null);
  if (quiz && M.day === day) M.quiz = quiz;
  return quiz ?? null;
}
