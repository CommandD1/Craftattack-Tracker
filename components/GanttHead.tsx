/** Kopfzeile der Zeitstrahlen: Uhrzeiten und Überschrift der letzten Spalte */
export function GanttHead({ hours, sum }: { hours: number[]; sum: string }) {
  return (
    <div className="gantt__row gantt__head" role="row">
      <span />
      <div className="gantt__axis num" aria-hidden="true">
        {hours.map((h) => (
          <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
            {String(h).padStart(2, "0")}
          </span>
        ))}
      </div>
      <span className="gantt__sum muted">{sum}</span>
    </div>
  );
}
