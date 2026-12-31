import { PageSkeleton } from "@/components/Skeletons";

/** Sofortiger Platzhalter bei jedem Seitenwechsel, bis die Seite ihren eigenen (mit Überschrift) streamt */
export default function Loading() {
  return <PageSkeleton />;
}
