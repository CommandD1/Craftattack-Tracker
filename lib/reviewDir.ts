import "server-only";
import { homedir } from "node:os";
import { join } from "node:path";

/** Ordner, über den Scan-Projekt (~/craftattack-stats) und Website Daten austauschen */
export const REVIEW_DIR = process.env.FACE_REVIEW_DIR ?? join(homedir(), "craftattack-stats", "review");
