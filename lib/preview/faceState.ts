import type { FaceGroup, FaceLabel } from "./faceReview";

/** Stand einer Gesichtsgruppe, gleich für Server (Sortieren, Blättern) und Browser */
export type FaceFilter = "open" | "done" | "all";
const FLAT = 30;

type Core = Pick<FaceGroup, "id" | "status" | "player">;
export const choiceOf = (g: Core, labels: Record<string, FaceLabel>) => labels[`c${g.id}`]?.choice ?? (g.status !== "open" ? g.player : null);
export const isDone = (g: Core, labels: Record<string, FaceLabel>) => {
  const c = choiceOf(g, labels);
  return !!c && c !== "skip";
};
/** flache Fläche, wahrscheinlich kein Kopf */
export const isFlat = (g: Pick<FaceGroup, "contrast">) => g.contrast != null && g.contrast < FLAT;
