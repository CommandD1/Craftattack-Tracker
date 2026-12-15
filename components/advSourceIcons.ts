import { GitBranch, HelpCircle, MessageSquare, Rss, Trophy, type LucideIcon } from "lucide-react";
import type { AdvSource } from "@/lib/players/advancements";

/** Symbol je Quelle eines Fortschritts (Baum-Tooltip, Legende, Seite eines Fortschritts) */
export const SOURCE_ICON: Record<AdvSource, LucideIcon> = { feed: Rss, event: Trophy, chat: MessageSquare, implied: GitBranch, guess: HelpCircle };
