import { NextResponse, connection } from "next/server";
import { getDailyQuiz } from "@/lib/quiz/daily";

/** Tagesquiz von heute (Berlin): { day: "JJJJ-MM-TT", questions } – für alle gleich */
export async function GET() {
  await connection();
  const quiz = await getDailyQuiz();
  if (!quiz) return NextResponse.json({ error: "kein Tagesquiz" }, { status: 503 });
  return NextResponse.json(quiz, { headers: { "Cache-Control": "no-store" } });
}
