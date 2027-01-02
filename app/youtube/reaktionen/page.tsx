import { Clock, MessageSquare, ThumbsUp, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DataTable } from "@/components/DataTable";
import { Explain } from "@/components/Explain";
import { Fig } from "@/components/Fig";
import { pageTab, PageTabs, tabHref } from "@/components/PageTabs";
import { Bar } from "@/components/HubCharts";
import { Section } from "@/components/Section";
import { PageSkeleton } from "@/components/Skeletons";
import { bigParts, dec, num } from "@/lib/ui/format";
import { videoHref } from "@/lib/youtube/youtubeFormat";
import type { YtVideo } from "@/lib/youtube/youtubePage";
import { CURVE_DAYS, MIN_UPLOADS_CREATOR, MIN_VIEWS_RATE, getReactionDb, rates, reactionsOf, type ReactionCurve } from "@/lib/youtube/youtubeReactions";
import { Interaktion } from "../auswertungen";
import { Kopf, loadYoutube, type YoutubeView } from "../teile";

export const metadata: Metadata = {
  title: "YouTube: Likes und Kommentare",
  description: "Wie die Zuschauer auf die CraftAttack-14-Uploads reagieren: Likes und Kommentare je Creator, nach Größe, im Verlauf nach dem Upload und im Vergleich zu Fan-Uploads.",
};

const TABS = [
  { key: "ueberblick", label: "Überblick", icon: ThumbsUp, hint: "Nach Art und Größe der Uploads", anchors: ["yt-interaktion", "yt-re-groesse"] },
  { key: "creator", label: "Creator", icon: Users, hint: "Je Creator und im Vergleich zu Fan-Uploads", anchors: ["yt-re-creator", "yt-re-fans"] },
  { key: "spitzen", label: "Spitzen", icon: Clock, hint: "Spitzenreiter und wann nach dem Upload reagiert wird", anchors: ["yt-re-verlauf", "yt-re-spitzen"] },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const pm = (x: number | null) => (x === null ? "–" : dec(x));

async function Reaktionen({ searchParams }: PageProps<"/youtube/reaktionen">) {
  const v = await loadYoutube(searchParams, "/youtube/reaktionen");
  const dbx = await getReactionDb();
  // Mit gewähltem Creator gibt es keinen Vergleich aller
  const tabs = v.player ? TABS.filter((t) => t.key !== "creator") : TABS;
  const tab = pageTab<TabKey>(tabs, v.sp.ansicht);
  const x = reactionsOf(v.mine);
  return (
    <>
      <Kopf
        v={v}
        title="Reaktionen"
        lead="Wie die Zuschauer auf die Uploads reagieren."
        pickBase={tabHref("/youtube/reaktionen", TABS, tab === "creator" ? "ueberblick" : tab)}
      />
      <Section tone="ink" tight>
        <dl className="grid st-figs">
          <Fig href={v.player ? "#yt-re-spitzen" : "#yt-re-creator"} tone="youtube" label="Likes" unit={bigParts(x.all.likes)[1]}>{bigParts(x.all.likes)[0]}</Fig>
          <Fig href={v.player ? "#yt-re-spitzen" : "#yt-re-creator"} tone="white" label="Kommentare" unit={bigParts(x.all.comments)[1]}>{bigParts(x.all.comments)[0]}</Fig>
          <Fig href="#yt-interaktion" tone="white" label="Likes je 1.000 Aufrufe" hint="Nur Uploads, die Likes und Kommentare zeigen">{pm(x.all.likesPm)}</Fig>
          <Fig href={v.player ? "#yt-interaktion" : "#yt-re-creator"} tone="white" label="Kommentare je 100 Likes" hint="Wie viele, die reagieren, auch schreiben">{x.all.commentsPerLike === null ? "–" : dec(x.all.commentsPerLike)}</Fig>
        </dl>
        <div style={{ marginTop: 20 }}>
          <PageTabs path="/youtube/reaktionen" tabs={tabs} value={tab} keep={{ spieler: v.player }} />
        </div>
      </Section>
      {tab === "ueberblick" && (
        <>
          <Interaktion v={v} />
          <Groesse sizes={x.sizes} />
        </>
      )}
      {tab === "creator" && (
        <>
          <JeCreator v={v} rows={x.creators} />
          <FansVergleich own={x.all} fans={dbx.fans} />
        </>
      )}
      {tab === "spitzen" && (
        <>
          <Spitzen v={v} liked={x.liked} mostLikes={x.mostLikes} mostComments={x.mostComments} />
          <Verlauf curve={dbx.curve} />
        </>
      )}
    </>
  );
}

/** Raten je Creator */
function JeCreator({ v, rows }: { v: YoutubeView; rows: ReturnType<typeof reactionsOf>["creators"] }) {
  if (rows.length < 2) return null;
  const maxL = Math.max(1, ...rows.map((r) => r.likesPm ?? 0));
  const maxC = Math.max(1, ...rows.map((r) => r.commentsPm ?? 0));
  return (
    <Section id="yt-re-creator" title="Je Creator" tone="white">
      <p className="yt-lead">
        Wessen Publikum am meisten reagiert{" "}
        <Explain label="Was gezählt wird">
          Likes und Kommentare je 1.000 Aufrufe über alle CraftAttack-Uploads eines Creators (ab {MIN_UPLOADS_CREATOR} Uploads). „Kommentare je 100 Likes“ zeigt, ob
          eher geschrieben oder nur geliked wird.
        </Explain>
      </p>
      <DataTable first={15} label="Creator" head={["Creator", { label: "Uploads", num: true }, { label: "Likes ‰", num: true }, "", { label: "Kommentare ‰", num: true }, "", { label: "Komm. je 100 Likes", num: true }]}>
        {rows.map((r) => (
          <tr key={r.player}>
            <td>{v.who(r.player, 20)}</td>
            <td className="yt-num">{num(r.n)}</td>
            <td className="yt-num">{pm(r.likesPm)}</td>
            <td className="yt-barcell">
              <Bar v={r.likesPm ?? 0} max={maxL} cls="yt-bar--video" />
            </td>
            <td className="yt-num">{pm(r.commentsPm)}</td>
            <td className="yt-barcell">
              <Bar v={r.commentsPm ?? 0} max={maxC} cls="yt-bar--short" />
            </td>
            <td className="yt-num">{r.commentsPerLike === null ? "–" : dec(r.commentsPerLike)}</td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

/** Raten nach Größe des Uploads */
function Groesse({ sizes }: { sizes: ReturnType<typeof reactionsOf>["sizes"] }) {
  if (sizes.length < 2) return null;
  const maxL = Math.max(1, ...sizes.map((s) => s.likesPm ?? 0));
  const maxC = Math.max(1, ...sizes.map((s) => s.commentsPm ?? 0));
  return (
    <Section id="yt-re-groesse" title="Kleine und große Uploads" tone="paper">
      <p className="yt-lead">Reagieren die Zuschauer bei großen Uploads anders? Je 1.000 Aufrufe, nach Aufrufen des Uploads.</p>
      <DataTable head={["Aufrufe", { label: "Uploads", num: true }, { label: "Likes ‰", num: true }, "", { label: "Kommentare ‰", num: true }, ""]}>
        {sizes.map((s) => (
          <tr key={s.label}>
            <td>{s.label}</td>
            <td className="yt-num">{num(s.n)}</td>
            <td className="yt-num">{pm(s.likesPm)}</td>
            <td className="yt-barcell">
              <Bar v={s.likesPm ?? 0} max={maxL} cls="yt-bar--video" />
            </td>
            <td className="yt-num">{pm(s.commentsPm)}</td>
            <td className="yt-barcell">
              <Bar v={s.commentsPm ?? 0} max={maxC} cls="yt-bar--short" />
            </td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

const CURVE = [
  { key: "views", label: "Aufrufe", color: "var(--muted, #8a8a8a)" },
  { key: "likes", label: "Likes", color: "var(--youtube, #e62117)" },
  { key: "comments", label: "Kommentare", color: "var(--diamond, #4fc3d9)" },
] as const;

/** Anteil am Stand nach CURVE_DAYS Tagen, je Tag nach dem Upload */
function Verlauf({ curve }: { curve: ReactionCurve }) {
  if (curve.n < 5) return null;
  const W = 640, H = 220, L = 40, R = 12, T = 12, B = 28;
  const x = (d: number) => L + (d / (CURVE_DAYS - 1)) * (W - L - R);
  const y = (s: number) => T + (1 - s) * (H - T - B);
  const day0 = (k: (typeof CURVE)[number]["key"]) => Math.round(curve[k][0] * 100);
  return (
    <Section id="yt-re-verlauf" title="Wann reagiert wird" tone="white">
      <p className="yt-lead">
        Am Upload-Tag: <strong>{day0("views")} %</strong> der Aufrufe, <strong>{day0("likes")} %</strong> der Likes und <strong>{day0("comments")} %</strong> der
        Kommentare der ersten {CURVE_DAYS} Tage{" "}
        <Explain label="Woher das kommt">
          Aus den täglichen Ständen seit 6. Dezember: {num(curve.n)} Uploads, die seitdem erschienen sind und von denen jeder Tag bis {CURVE_DAYS} Tage nach dem Upload
          bekannt ist. 100 % = Stand nach {CURVE_DAYS} Tagen (Upload-Tag mitgezählt).
        </Explain>
      </p>
      <ul className="lead-kinds chart-key" aria-label="Legende">
        {CURVE.map((c) => (
          <li key={c.key}>
            <i style={{ display: "inline-block", width: 14, height: 3, background: c.color }} aria-hidden /> {c.label}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }} role="img" aria-label="Anteil an Aufrufen, Likes und Kommentaren der ersten Woche je Tag nach dem Upload">
        {[0, 0.5, 1].map((s) => (
          <g key={s}>
            <line x1={L} x2={W - R} y1={y(s)} y2={y(s)} stroke="currentColor" strokeOpacity={0.12} />
            <text x={L - 6} y={y(s) + 4} textAnchor="end" fontSize={11} fill="currentColor" opacity={0.6}>
              {s * 100} %
            </text>
          </g>
        ))}
        {Array.from({ length: CURVE_DAYS }, (_, d) => (
          <text key={d} x={x(d)} y={H - 8} textAnchor="middle" fontSize={11} fill="currentColor" opacity={0.6}>
            {d === 0 ? "Upload-Tag" : `Tag ${d + 1}`}
          </text>
        ))}
        {CURVE.map((c) => (
          <polyline key={c.key} points={curve[c.key].map((s, d) => `${x(d).toFixed(1)},${y(s).toFixed(1)}`).join(" ")} fill="none" stroke={c.color} strokeWidth={2.5} strokeLinejoin="round">
            <title>{`${c.label}: ${curve[c.key].map((s, d) => `${d === 0 ? "Upload-Tag" : `Tag ${d + 1}`} ${Math.round(s * 100)} %`).join(", ")}`}</title>
          </polyline>
        ))}
      </svg>
    </Section>
  );
}

/** Ranglisten einzelner Uploads */
function Spitzen({ v, liked, mostLikes, mostComments }: { v: YoutubeView; liked: { v: YtVideo; rate: number }[]; mostLikes: YtVideo[]; mostComments: YtVideo[] }) {
  const item = (u: YtVideo, value: string) => (
    <li key={u.id}>
      <Link href={videoHref(u.id)} prefetch={false}>
        {u.title}
      </Link>
      <span className="muted">
        {!v.player && <>{v.who(u.player, 16)} · </>}
        <strong>{value}</strong>
      </span>
    </li>
  );
  return (
    <Section id="yt-re-spitzen" title="Spitzenreiter" tone="paper">
      <div className="yt-three">
        <div>
          <h3 className="t-3">
            <ThumbsUp size={16} aria-hidden /> Meiste Likes
          </h3>
          <ol className="yt-talk">{mostLikes.map((u) => item(u, num(u.likes ?? 0)))}</ol>
        </div>
        <div>
          <h3 className="t-3">
            <MessageSquare size={16} aria-hidden /> Meiste Kommentare
          </h3>
          <ol className="yt-talk">{mostComments.map((u) => item(u, num(u.comments ?? 0)))}</ol>
        </div>
        <div>
          <h3 className="t-3">
            <ThumbsUp size={16} aria-hidden /> Beliebteste{" "}
            <Explain label="Was zählt">Likes je 1.000 Aufrufe, Uploads ab {num(MIN_VIEWS_RATE)} Aufrufen.</Explain>
          </h3>
          <ol className="yt-talk">{liked.map(({ v: u, rate }) => item(u, `${dec(rate)} ‰`))}</ol>
        </div>
      </div>
    </Section>
  );
}

/** Eigene Uploads und Fan-Uploads, nur als Summen */
function FansVergleich({ own, fans }: { own: ReturnType<typeof rates>; fans: { uploads: number; views: number; likes: number; comments: number } }) {
  if (!fans.views) return null;
  const rows = [
    { label: "Teilnehmer", n: own.n, likes: own.likesPm, comments: own.commentsPm },
    { label: "Fan-Uploads", n: fans.uploads, likes: (fans.likes / fans.views) * 1000, comments: (fans.comments / fans.views) * 1000 },
  ];
  const maxL = Math.max(1, ...rows.map((r) => r.likes ?? 0));
  const maxC = Math.max(1, ...rows.map((r) => r.comments ?? 0));
  return (
    <Section id="yt-re-fans" title="Teilnehmer und Fans" tone="white">
      <p className="yt-lead">
        Reagieren die Zuschauer bei Fan-Uploads anders? <Link href="/youtube/fans">Mehr zu den Fans</Link>
      </p>
      <DataTable head={["", { label: "Uploads", num: true }, { label: "Likes ‰", num: true }, "", { label: "Kommentare ‰", num: true }, ""]}>
        {rows.map((r) => (
          <tr key={r.label}>
            <td>{r.label}</td>
            <td className="yt-num">{num(r.n)}</td>
            <td className="yt-num">{pm(r.likes)}</td>
            <td className="yt-barcell">
              <Bar v={r.likes ?? 0} max={maxL} cls="yt-bar--video" />
            </td>
            <td className="yt-num">{pm(r.comments)}</td>
            <td className="yt-barcell">
              <Bar v={r.comments ?? 0} max={maxC} cls="yt-bar--short" />
            </td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

export default function Page(props: PageProps<"/youtube/reaktionen">) {
  return (
    <Suspense fallback={<PageSkeleton eyebrow="YouTube" title="Reaktionen" />}>
      <Reaktionen {...props} />
    </Suspense>
  );
}
