import { handleCronPoll } from "@/lib/tracker/cronPoll";

export async function GET(request: Request) {
  return handleCronPoll(request);
}
