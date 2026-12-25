import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { Section } from "@/components/Section";
import { ShowMore } from "@/components/ShowMore";
import type { ChatterOverlap } from "@/lib/preview/chatterOverlap";
import { num } from "@/lib/ui/format";

/** Verlauf je Woche auf /vorschau/<key>/chatter (Daten: `time` aus chatter-overlap.json) */

type Time = NonNullable<ChatterOverlap["time"]>;
const C_P = "rgb(140 90 255)", C_O = "#ff7a3d", C_G = "color-mix(in srgb, var(--ink) 18%, transparent)";
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "–");
const wl = (w: string) => `${Number(w.slice(8))}.${Number(w.slice(5, 7))}.`;

function Mix({ t }: { t: Time }) {
  const W = 1000, H = 280, P = 40, B = 40;
  const n = t.weeks.length;
  const bw = (W - 2 * P) / n;
  const amax = Math.max(1, ...t.totals.map((x) => x.active));
  const chans = t.weeks.map((_, i) => t.channels.filter((c) => c.chatters[i] > 0).length);
  const y = (v: number, max: number) => H - B - (v / max) * (H - B - 24);
  const line = (vals: (number | null)[], max: number) =>
    vals.map((v, i) => (v == null ? null : `${(P + i * bw + bw / 2).toFixed(1)},${y(v, max).toFixed(1)}`)).filter(Boolean).join(" ");
  const avg = t.totals.map((x) => (x.active ? x.avgCh - 1 : null));
  const multi = t.totals.map((x) => (x.active ? x.multi / x.active : null));
  return (
    <svg className="ov-scatter" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Mischung des Publikums je Woche">
      {t.weeks.map((w, i) => {
        const x = P + i * bw, part = (t.partialLast && i === n - 1) || i === 0;
        return (
          <g key={w}>
            <title>{`Woche ab ${wl(w)}: ${num(t.totals[i].active)} aktive Chatter in ${chans[i]} Kanälen · Ø ${t.totals[i].avgCh.toFixed(2)} Spieler-Chats je Chatter · ${pct(t.totals[i].multi, t.totals[i].active)} in mehreren · ${pct(t.totals[i].neu, t.totals[i].active)} neu im Archiv${part ? " · Woche unvollständig" : ""}`}</title>
            <rect x={x + 2} y={y(t.totals[i].active, amax)} width={bw - 4} height={H - B - y(t.totals[i].active, amax)} fill={C_G} opacity={part ? 0.5 : 1} />
            <text x={x + bw / 2} y={H - B + 14} textAnchor="middle">{wl(w)}</text>
            <text x={x + bw / 2} y={H - B + 28} textAnchor="middle" opacity={0.6}>{chans[i]} K.</text>
          </g>
        );
      })}
      <polyline points={line(multi, 0.5)} fill="none" stroke={C_O} strokeWidth={2.5} />
      <polyline points={line(avg, 1)} fill="none" stroke={C_P} strokeWidth={2.5} />
      <text x={P} y={14}>▮ aktive Chatter (bis {num(amax)})</text>
      <text x={W - P} y={14} textAnchor="end" fill={C_P}>Ø Spieler-Chats je Chatter (1–2)</text>
      <text x={W - P} y={28} textAnchor="end" fill={C_O}>Anteil in mehreren Chats (0–50 %)</text>
    </svg>
  );
}

function Cohorts({ t }: { t: Time }) {
  const K = Math.min(8, t.weeks.length);
  return (
    <div className="ov-cohwrap">
      <table className="ov-coh">
        <thead>
          <tr>
            <th>Zuerst gesehen</th>
            <th>Chatter</th>
            {Array.from({ length: K - 1 }, (_, k) => <th key={k}>+{k + 1} W.</th>)}
          </tr>
        </thead>
        <tbody>
          {t.cohorts.map((r, i) => (
            <tr key={t.weeks[i]}>
              <th>{wl(t.weeks[i])}{i === 0 ? "*" : ""}</th>
              <td className="ov-coh__n">{num(r[0])}</td>
              {Array.from({ length: K - 1 }, (_, k) => {
                const j = i + k + 1, v = r[k + 1] ?? 0, s = r[0] ? v / r[0] : 0;
                if (j >= t.weeks.length) return <td key={k} />;
                return (
                  <td key={k} style={{ background: `rgb(140 90 255 / ${Math.min(1, s * 1.6)})`, color: s > 0.3 ? "#fff" : undefined }} title={`${num(v)} von ${num(r[0])} schreiben in der Woche ab ${wl(t.weeks[j])} noch${t.partialLast && j === t.weeks.length - 1 ? " (Woche läuft)" : ""}`}>
                    {Math.round(s * 100)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Mini({ vals, stack, max, label, sub, weeks, fmt }: { vals?: (number | null)[]; stack?: [number, number, number][]; max: number; label: string; sub: string; weeks: string[]; fmt: (i: number) => string }) {
  const W = 220, H = 84, n = weeks.length, bw = W / n;
  const y = (v: number) => H - 4 - (v / max) * (H - 10);
  return (
    <figure className="ov-mini">
      <figcaption><b>{label}</b> <span>{sub}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {stack?.map(([a, b, c], i) => {
          const x = i * bw + 1;
          return (
            <g key={i}>
              <title>{fmt(i)}</title>
              <rect x={x} y={y(a + b + c)} width={bw - 2} height={y(a + b) - y(a + b + c)} fill={C_G} />
              <rect x={x} y={y(a + b)} width={bw - 2} height={y(a) - y(a + b)} fill={C_P} />
              <rect x={x} y={y(a)} width={bw - 2} height={H - 4 - y(a)} fill="var(--ink)" />
            </g>
          );
        })}
        {vals && (
          <>
            {vals.map((v, i) => v != null && (
              <g key={i}>
                <title>{fmt(i)}</title>
                <circle cx={i * bw + bw / 2} cy={y(v)} r={3} fill={C_P} />
              </g>
            ))}
            <polyline points={vals.map((v, i) => (v == null ? null : `${(i * bw + bw / 2).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(" ")} fill="none" stroke={C_P} strokeWidth={1.5} />
          </>
        )}
        <line x1={0} x2={W} y1={H - 4} y2={H - 4} stroke="currentColor" strokeOpacity={0.3} />
      </svg>
    </figure>
  );
}

/** Netto-Wege als Sankey: links „zuerst hier“, rechts „später auch hier“ (nur der Überschuss gegen die Gegenrichtung) */
function Sankey({ net, name }: { net: { a: string; b: string; net: number; n: number; back: number }[]; name: (id: string) => string }) {
  const W = 860, H = 520, NW = 10, GAP = 8, LX = 150, RX = W - 150 - NW;
  const sum = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  const L = new Map<string, number>(), R = new Map<string, number>();
  for (const f of net) { sum(L, f.a, f.net); sum(R, f.b, f.net); }
  const lo = [...L].sort((x, y) => y[1] - x[1]).map(([k]) => k), ro = [...R].sort((x, y) => y[1] - x[1]).map(([k]) => k);
  const tot = net.reduce((s, f) => s + f.net, 0) || 1;
  const k = (H - GAP * (Math.max(lo.length, ro.length) - 1)) / tot;
  const place = (order: string[], m: Map<string, number>) => {
    const pos = new Map<string, number>();
    let y = (H - (tot * k + GAP * (order.length - 1))) / 2;
    for (const id of order) { pos.set(id, y); y += (m.get(id) ?? 0) * k + GAP; }
    return pos;
  };
  const ly = place(lo, L), ry = place(ro, R);
  const lOff = new Map(ly), rOff = new Map(ry);
  const links = [...net]
    .sort((x, y) => lo.indexOf(x.a) - lo.indexOf(y.a) || ro.indexOf(x.b) - ro.indexOf(y.b))
    .map((f) => { const y0 = lOff.get(f.a)!; lOff.set(f.a, y0 + f.net * k); return { f, y0 }; })
    .sort((x, y) => ro.indexOf(x.f.b) - ro.indexOf(y.f.b) || lo.indexOf(x.f.a) - lo.indexOf(y.f.a))
    .map(({ f, y0 }) => { const y1 = rOff.get(f.b)!; rOff.set(f.b, y1 + f.net * k); return { f, y0, y1, h: f.net * k }; });
  const x0 = LX + NW, x1 = RX, mx = (x0 + x1) / 2;
  return (
    <svg className="ov-sankey" viewBox={`0 -24 ${W} ${H + 32}`} role="img" aria-label="Netto-Wege des Publikums zwischen Kanälen">
      {links.map(({ f, y0, y1, h }) => (
        <path key={`${f.a}|${f.b}`}
          d={`M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}L${x1},${y1 + h}C${mx},${y1 + h} ${mx},${y0 + h} ${x0},${y0 + h}Z`}>
          <title>{`${name(f.a)} → ${name(f.b)}: netto ${num(f.net)} (${num(f.n)} hin, ${num(f.back)} zurück)`}</title>
        </path>
      ))}
      {lo.map((id) => { const h = (L.get(id) ?? 0) * k, y = ly.get(id)!; return (
        <g key={`l${id}`}><rect x={LX} y={y} width={NW} height={Math.max(1, h)} rx={2}><title>{`${name(id)}: ${num(L.get(id) ?? 0)} netto abgegeben`}</title></rect>
          <text x={LX - 6} y={y + h / 2} dy="0.35em" textAnchor="end">{name(id)}</text></g>); })}
      {ro.map((id) => { const h = (R.get(id) ?? 0) * k, y = ry.get(id)!; return (
        <g key={`r${id}`}><rect x={RX} y={y} width={NW} height={Math.max(1, h)} rx={2}><title>{`${name(id)}: ${num(R.get(id) ?? 0)} netto dazubekommen`}</title></rect>
          <text x={RX + NW + 6} y={y + h / 2} dy="0.35em">{name(id)}</text></g>); })}
      <text className="ov-sankey-h" x={LX + NW} y={-8} textAnchor="end">zuerst hier</text>
      <text className="ov-sankey-h" x={RX} y={-8}>später auch hier</text>
    </svg>
  );
}

export function Zeit({ t, names }: { t: Time; names: Record<string, string> }) {
  const name = (id: string) => names[id] ?? id;
  const last = t.weeks.length - 1;
  const top = [...t.channels].sort((a, b) => b.chatters.reduce((s, v) => s + v, 0) - a.chatters.reduce((s, v) => s + v, 0)).slice(0, 16);
  const full = t.weeks.map((_, i) => !(t.partialLast && i === last) && i !== 0);
  const first = t.totals.findIndex((_, i) => full[i]);
  const lastFull = t.totals.length - 1 - [...full].reverse().findIndex(Boolean);
  const F = new Map(t.flows.map((f) => [`${f.a}|${f.b}`, f.n]));
  const net = t.flows
    .map((f) => ({ ...f, back: F.get(`${f.b}|${f.a}`) ?? 0 }))
    .filter((f) => f.n > f.back)
    .map((f) => ({ ...f, net: f.n - f.back }))
    .sort((a, b) => b.net - a.net);
  const top25 = net.slice(0, 25);
  const nmax = Math.max(1, ...top25.map((f) => f.n));
  const out = new Map<string, number>(), inn = new Map<string, number>();
  for (const f of t.flows) {
    out.set(f.a, (out.get(f.a) ?? 0) + f.n);
    inn.set(f.b, (inn.get(f.b) ?? 0) + f.n);
  }
  const ret = t.retention.filter((r) => r.cohort[0] >= 1000).sort((a, b) => b.back[0] / b.cohort[0] - a.back[0] / a.cohort[0]);
  return (
    <>
      <Section title="Mischt sich das Publikum?" tight>
        <p className="ov-key">
          {first >= 0 && lastFull > first && (
            <span>
              Ø Spieler-Chats je Chatter: {t.totals[2]?.avgCh.toFixed(2) ?? "–"} (Woche ab {wl(t.weeks[Math.min(2, last)])}) → {t.totals[lastFull].avgCh.toFixed(2)} (ab {wl(t.weeks[lastFull])})
            </span>
          )}
          <Explain label="Was das zeigt">
            Je Woche: wie viele verschiedene Leute in den Spieler-Chats schreiben (Balken), in wie vielen Spieler-Chats ein Chatter im Schnitt schreibt
            und wie viele in mehr als einem. Grundlage sind nur VODs mit Craft-Attack-Zeit – in Wochen mit wenigen Craft-Attack-Streams (Zahl der Kanäle
            unter den Balken) gibt es auch weniger Gelegenheit, mehrere Chats zu besuchen. Erste und letzte Woche sind unvollständig.
          </Explain>
        </p>
        <Mix t={t} />
      </Section>

      <Section title="Paare über die Zeit" tight>
        <p className="ov-key"><span>Anteil gemeinsamer Chatter je Woche (vom kleineren Kanal), nur Wochen mit je mindestens 200 Chattern</span></p>
        <div className="ov-minis">
          {t.pairs.slice(0, 12).map((p) => {
            const vals = p.shared.map((s, i) => (p.minc[i] >= 200 ? s / p.minc[i] : null));
            const vs = vals.filter((v): v is number => v != null);
            return (
              <Mini key={`${p.a}|${p.b}`} label={`${name(p.a)} ↔ ${name(p.b)}`} sub={vs.length ? `${Math.round(vs[0] * 100)} → ${Math.round(vs[vs.length - 1] * 100)} %` : ""} vals={vals} max={0.5} weeks={t.weeks}
                fmt={(i) => `Woche ab ${wl(t.weeks[i])}: ${num(p.shared[i])} gemeinsame von ${num(p.minc[i])} (${pct(p.shared[i], p.minc[i])})`} />
            );
          })}
        </div>
      </Section>

      <Section title="Neue und treue Chatter je Kanal" tight>
        <p className="ov-key">
          <span><i style={{ background: "var(--ink)" }} />schon in der Vorwoche hier</span>
          <span><i style={{ background: C_P }} />zum ersten Mal hier</span>
          <span><i style={{ background: C_G }} />zurück nach Pause</span>
        </p>
        <div className="ov-minis">
          {top.map((c) => {
            const max = Math.max(1, ...c.chatters);
            const tot = c.chatters.reduce((s, v) => s + v, 0);
            return (
              <Mini key={c.id} label={name(c.id)} sub={num(tot)} max={max} weeks={t.weeks}
                stack={c.chatters.map((n, i) => [c.ret[i], Math.max(0, c.neu[i]), Math.max(0, n - c.ret[i] - c.neu[i])])}
                fmt={(i) => `Woche ab ${wl(t.weeks[i])}: ${num(c.chatters[i])} Chatter · ${num(c.ret[i])} schon in der Vorwoche · ${num(c.neu[i])} zum ersten Mal hier (${num(c.neuGlobal[i])} ganz neu im Archiv)`} />
            );
          })}
        </div>
      </Section>

      <Section title="Bleiben neue Chatter?" tight>
        <p className="ov-key">
          <span>Anteil, der k Wochen nach der ersten Nachricht noch irgendwo in einem Spieler-Chat schreibt</span>
          <Explain label="Lesart">
            Zeile = Woche der ersten Nachricht im Archiv. * Die erste Woche enthält alle, die schon vorher Zuschauer waren, deshalb bleibt sie höher.
          </Explain>
        </p>
        <Cohorts t={t} />
        <ShowMore label="Kanäle" height={360}>
          <DataTable head={["Kanal", { label: "Neue", num: true, hint: "zum ersten Mal in diesem Kanal (ohne erste Woche)" }, { label: "+1 W.", num: true, hint: "schreiben eine Woche später wieder hier" }, { label: "+2 W.", num: true }, { label: "+3 W.", num: true }, { label: "+4 W.", num: true }]}>
            {ret.map((r) => (
              <tr key={r.id}>
                <td>{name(r.id)}</td>
                <td className="yt-num">{num(r.cohort[0])}</td>
                {r.back.map((b, k) => <td key={k} className="yt-num">{pct(b, r.cohort[k])}</td>)}
              </tr>
            ))}
          </DataTable>
        </ShowMore>
      </Section>

      <Section title="Wer bringt wem Chatter?" tight>
        <p className="ov-key">
          <span>Chatter, die zuerst in Kanal A schrieben und später (ab einem Tag danach) auch in B – gegen die Gegenrichtung</span>
          <Explain label="Vorsicht">
            „Zuerst“ heißt: erste Nachricht im Archiv (ab 9.10., nur VODs mit Craft-Attack-Zeit). Große Kanäle, die zu Staffelbeginn viel streamten, sind
            öfter „zuerst“. Deshalb zählt vor allem der Unterschied zur Gegenrichtung. Es zeigt Wege des Publikums, nicht wer wen geschickt hat.
          </Explain>
        </p>
        <Sankey net={net.slice(0, 30)} name={name} />
        <ShowMore label="Wege" height={560}>
          <DataTable head={["Weg", { label: "A → B", num: true }, { label: "B → A", num: true }, { label: "Netto", num: true }, ""]}>
            {top25.map((f) => (
              <tr key={`${f.a}|${f.b}`}>
                <td>{name(f.a)} → {name(f.b)}</td>
                <td className="yt-num">{num(f.n)}</td>
                <td className="yt-num">{num(f.back)}</td>
                <td className="yt-num">{num(f.net)}</td>
                <td><span className="ov-bar" title={`${num(f.n)} hin, ${num(f.back)} zurück`}><i style={{ width: `${(f.back / nmax) * 100}%` }} /><b style={{ width: `${(f.net / nmax) * 100}%` }} /></span></td>
              </tr>
            ))}
          </DataTable>
        </ShowMore>
        <ShowMore label="Kanäle" height={360}>
          <DataTable head={["Kanal", { label: "Zuerst hier", num: true, hint: "Chatter, deren erste Nachricht im Archiv in diesem Kanal war" }, { label: "Später woanders", num: true, hint: "Summe der späteren Kanäle dieser Chatter (je Chatter mehrere möglich), ab 30 je Weg" }, { label: "Kamen von woanders", num: true, hint: "Chatter, die zuerst woanders schrieben und später hier" }, { label: "Bilanz", num: true, hint: "Kamen von woanders − später woanders" }]}>
            {Object.entries(t.flowBase)
              .filter(([, n]) => n >= 2000)
              .map(([id, n]) => ({ id, n, o: out.get(id) ?? 0, i: inn.get(id) ?? 0 }))
              .sort((a, b) => b.i - b.o - (a.i - a.o))
              .map((r) => (
                <tr key={r.id}>
                  <td>{name(r.id)}</td>
                  <td className="yt-num">{num(r.n)}</td>
                  <td className="yt-num">{num(r.o)}</td>
                  <td className="yt-num">{num(r.i)}</td>
                  <td className="yt-num">{r.i - r.o > 0 ? "+" : ""}{num(r.i - r.o)}</td>
                </tr>
              ))}
          </DataTable>
        </ShowMore>
      </Section>
    </>
  );
}
