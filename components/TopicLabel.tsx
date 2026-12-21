import { Icon } from "./Icons";
import type { TopicMeta } from "@/lib/ui/topics";

/** Rubrik (lib/ui/topics.ts) überall gleich beschriftet: Icon in der Farbe der Rubrik, dann der Name */
export function TopicLabel({ t, children }: { t: TopicMeta; children?: React.ReactNode }) {
  const I = Icon[t.icon];
  return (
    <span className="topic-label">
      <span className="topic-label__icon" data-tone={t.tone} aria-hidden="true">
        <I width={13} height={13} />
      </span>
      {t.label}
      {children}
    </span>
  );
}
