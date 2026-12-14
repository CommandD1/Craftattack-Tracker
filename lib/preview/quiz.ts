import "server-only";
import { getDb } from "../core/db";
import { createSwrCache } from "../core/swrCache";
import type { BoardKey, PlayerState } from "../core/types";
import { ADV_BY_ID } from "../players/advancements";
import { getAdvancementOverview } from "../players/playerAdvancements";
import { CAUSES, getDeaths } from "../stats/deaths";
import { boardValue, num } from "../ui/format";
import { loadVoicePairs } from "../voice/voiceSummary";
import { getWorldTravel } from "../world/worldTravel";
import { getYoutubePage } from "../youtube/youtubePage";

/**
 * Quiz (Vorschau /vorschau/<key>/quiz): Fragen aus möglichst vielen Daten der Seite. Jede Frage hat vier (oder zwei)
 * Antworten, die richtige steht vorn (die Seite mischt), dazu der echte Wert jeder Antwort für die Auflösung.
 * Schwierigkeit 1–3: aus dem Abstand zwischen richtiger und nächstbester Antwort, sonst fest je Fragenart.
 * Nur öffentliche Daten: Karte nur verzögert (getWorldTravel), kein Zuschauerchat, keine Fans.
 */

export type QuizCat = "server" | "tode" | "twitch" | "youtube" | "voice" | "welt" | "fortschritte";

export interface QuizOpt {
  label: string;
  /** Spieler-ID, wenn die Antwort ein Spieler ist (Kopf) */
  id?: string;
  uuid?: string;
  /** Echter Wert für die Auflösung */
  value?: string;
}

export interface QuizQ {
  /** Fragenart (damit eine Runde abwechslungsreich ist) */
  kind: string;
  cat: QuizCat;
  level: 1 | 2 | 3;
  q: string;
  /** Spieler, um den es geht (Kopf neben der Frage) */
  about?: { id: string; uuid?: string; name: string };
  /** Kopf-Rätsel: großer Kopf ohne Namen, Antworten ohne Köpfe */
  face?: { id: string; uuid?: string };
  /** Richtige Antwort = opts[0] */
  opts: QuizOpt[];
  /** Wo man mehr sieht */
  more?: string;
}

const swr = createSwrCache({ maxEntries: 1 });

const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
const sample = <T,>(a: T[], n: number) => shuffle(a).slice(0, n);
/** Schwierigkeit aus Verhältnis richtige / nächstbeste */
/** Stunden lesbar, unter einer Stunde in Minuten */
const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${num(Math.round(h))} h`);
const levelOf = (best: number, next: number): 1 | 2 | 3 => (next <= 0 || best / next >= 1.6 ? 1 : best / next >= 1.15 ? 2 : 3);

const BOARD: [BoardKey, string][] = [
  ["playtimeSeconds", "die meiste Spielzeit"],
  ["diamonds", "die meisten Diamanten abgebaut"],
  ["deaths", "die meisten Tode"],
  ["blocksBroken", "die meisten Blöcke abgebaut"],
  ["mobsKilled", "die meisten Mobs getötet"],
  ["distance", "die weiteste Strecke zurückgelegt"],
  ["damageDealt", "den meisten Schaden verteilt"],
  ["totemsUsed", "die meisten Totems benutzt"],
  ["foodEaten", "am meisten gegessen"],
];
const BOARD_SHORT: Record<BoardKey, string> = {
  playtimeSeconds: "Spielzeit",
  diamonds: "Diamanten",
  deaths: "Tode",
  blocksBroken: "abgebaute Blöcke",
  mobsKilled: "getötete Mobs",
  distance: "Strecke",
  damageDealt: "Schaden",
  totemsUsed: "Totems",
  foodEaten: "Gegessenes",
};
/** Weitere Statistiken aus /api/player (detail.stats) */
const EXTRA: [string, string, string][] = [
  ["jumps", "ist am häufigsten gesprungen", "Sprünge"],
  ["blocksPlaced", "hat die meisten Blöcke gesetzt", "Blöcke gesetzt"],
  ["chestsOpened", "hat die meisten Kisten geöffnet", "Kisten"],
  ["itemsCrafted", "hat am meisten hergestellt", "hergestellt"],
  ["animalsBred", "hat die meisten Tiere gezüchtet", "Tiere"],
  ["tradedWithVillagers", "hat am meisten mit Dorfbewohnern gehandelt", "Handel"],
  ["bellsRung", "hat am häufigsten Glocken geläutet", "Glocken"],
  ["fishCaught", "hat die meisten Fische gefangen", "Fische"],
  ["itemsEnchanted", "hat am meisten verzaubert", "Verzauberungen"],
  ["raidsWon", "hat die meisten Überfälle abgewehrt", "Überfälle"],
];

async function build(players: Record<string, PlayerState>): Promise<QuizQ[]> {
  const out: QuizQ[] = [];
  const all = Object.values(players);
  const P = (id: string) => players[id];
  const who = (id: string, value?: string): QuizOpt => ({ label: P(id)?.name ?? id, id, uuid: P(id)?.uuid, value });
  const about = (id: string) => ({ id, uuid: P(id)?.uuid, name: P(id)?.name ?? id });
  const known = all.filter((p) => (p.stats.playtimeSeconds ?? 0) > 20 * 3600);

  /** „Wer hat am meisten …?“ aus einer Rangliste [id, Wert] */
  const topQ = (kind: string, cat: QuizCat, q: string, rows: [string, number][], fmt: (v: number) => string, more?: string, fixed?: 1 | 2 | 3) => {
    const r = rows.filter(([id, v]) => P(id) && v > 0).sort((a, b) => b[1] - a[1]);
    if (r.length < 4) return;
    const others = sample(r.slice(1, 8), 3);
    out.push({ kind, cat, level: fixed ?? levelOf(r[0][1], r[1][1]), q, opts: [r[0], ...others].map(([id, v]) => who(id, fmt(v))), more });
  };

  // ---------- Server: Ranglisten, Duelle, Summen
  for (const [k, text] of BOARD)
    topQ(`board-${k}`, "server", `Wer hat ${text}?`, all.map((p) => [p.id, p.stats[k] ?? 0]), (v) => boardValue(k, v), `/bestenlisten`);
  for (const [k, text, unit] of EXTRA)
    topQ(`extra-${k}`, "server", `Wer ${text}?`, all.map((p) => [p.id, Number(p.detail?.stats?.[k] ?? 0)]), (v) => `${num(v)} ${unit}`);
  for (let i = 0; i < 12; i++) {
    const [k] = BOARD[Math.floor(Math.random() * BOARD.length)];
    const [a, b] = sample(known, 2);
    const va = a.stats[k] ?? 0, vb = b.stats[k] ?? 0;
    if (!va || !vb || va === vb) continue;
    const [w, l] = va > vb ? [a, b] : [b, a];
    const lv = levelOf(Math.max(va, vb), Math.min(va, vb));
    out.push({ kind: `duell-${k}`, cat: "server", level: lv === 1 ? 1 : 2, q: `Wer hat mehr ${BOARD_SHORT[k]}?`, opts: [who(w.id, boardValue(k, w.stats[k]!)), who(l.id, boardValue(k, l.stats[k]!))] });
  }
  const sum = (k: BoardKey) => all.reduce((s, p) => s + (p.stats[k] ?? 0), 0);
  const guessNum = (kind: string, cat: QuizCat, q: string, v: number, fmt: (v: number) => string, level: 1 | 2 | 3 = 2) => {
    const f = shuffle([0.4, 0.6, 1.6, 2.5]).slice(0, 3);
    const round = (x: number) => {
      const m = Math.pow(10, Math.max(0, Math.floor(Math.log10(x)) - 1));
      return Math.round(x / m) * m;
    };
    out.push({ kind, cat, level, q, opts: [{ label: fmt(round(v)) }, ...f.map((x) => ({ label: fmt(round(v * x)) }))] });
  };
  guessNum("summe-zeit", "server", "Wie viele Stunden haben alle zusammen gespielt?", sum("playtimeSeconds") / 3600, (v) => `${num(v)} h`);
  guessNum("summe-dia", "server", "Wie viele Diamanten haben alle zusammen abgebaut?", sum("diamonds"), num);
  guessNum("summe-tode", "tode", "Wie oft sind alle zusammen gestorben?", sum("deaths"), num);
  guessNum("summe-bloecke", "server", "Wie viele Blöcke haben alle zusammen abgebaut?", sum("blocksBroken"), num, 3);
  topQ("afk", "server", "Wer stand am längsten AFK herum?", all.map((p) => [p.id, p.afkSeconds ?? 0]), (v) => `${num(Math.round(v / 3600))} h`, undefined);
  topQ("amstueck", "server", "Wer hat am längsten am Stück gespielt?", all.map((p) => [p.id, p.longestSession ?? 0]), (v) => `${num(Math.round(v / 3600))} h`);

  // Lieblingsblock und -monster einzelner Spieler
  const TOPS: [string, string][] = [
    ["blocksBroken", "Welchen Block hat {n} am meisten abgebaut?"],
    ["mobsKilled", "Welches Monster hat {n} am häufigsten getötet?"],
    ["blocksPlaced", "Welchen Block hat {n} am meisten gesetzt?"],
  ];
  for (const [k, q] of TOPS) {
    const names = new Set<string>();
    for (const p of all) for (const t of p.detail?.tops?.[k]?.slice(0, 3) ?? []) names.add(t.name);
    for (const p of sample(known.filter((x) => (x.detail?.tops?.[k]?.length ?? 0) >= 2), 4)) {
      const tops = p.detail!.tops[k];
      const own = new Set(tops.slice(0, 4).map((t) => t.name));
      const wrong = sample([...names].filter((n) => !own.has(n)), 3);
      if (wrong.length < 3) continue;
      out.push({ kind: `top-${k}`, cat: "server", level: 3, q: q.replace("{n}", p.name), about: about(p.id), opts: [{ label: tops[0].name, value: `${num(tops[0].count)}×` }, ...wrong.map((label) => ({ label }))] });
    }
  }

  // Kopf-Rätsel
  for (const p of sample(known.filter((x) => x.uuid), 6)) {
    const wrong = sample(known.filter((x) => x.id !== p.id), 3);
    out.push({ kind: "kopf", cat: "server", level: 1, q: "Wessen Kopf ist das?", face: { id: p.id, uuid: p.uuid }, opts: [p, ...wrong].map((x) => ({ label: x.name })) });
  }

  // ---------- Tode
  const deaths = await getDeaths().catch(() => []);
  if (deaths.length) {
    const byKiller = new Map<string, number>();
    const byMob = new Map<string, number>();
    const byCause = new Map<string, number>();
    const byDay = new Map<string, number>();
    const perPlayer = new Map<string, Map<string, number>>();
    for (const d of deaths) {
      if (d.killer && d.cause === "pvp") byKiller.set(d.killer, (byKiller.get(d.killer) ?? 0) + 1);
      if (d.mob && d.cause === "mob") byMob.set(d.mob, (byMob.get(d.mob) ?? 0) + 1);
      if (d.cause && d.cause !== "other") {
        byCause.set(d.cause, (byCause.get(d.cause) ?? 0) + d.n);
        const m = perPlayer.get(d.player) ?? perPlayer.set(d.player, new Map()).get(d.player)!;
        m.set(d.cause, (m.get(d.cause) ?? 0) + 1);
      }
      const day = new Date(d.at).toLocaleDateString("de-DE", { day: "numeric", month: "long", timeZone: "Europe/Berlin" });
      byDay.set(day, (byDay.get(day) ?? 0) + d.n);
    }
    topQ("pvp", "tode", "Wer hat die meisten anderen Spieler getötet?", [...byKiller], (v) => `${num(v)} Kills`, "/tode");
    const label = (c: string) => CAUSES.find((x) => x.key === c)?.label ?? c;
    const things = (kind: string, q: string, m: Map<string, number>, fmt: (k: string) => string, fixed?: 1 | 2 | 3) => {
      const r = [...m].sort((a, b) => b[1] - a[1]);
      if (r.length < 4) return;
      out.push({ kind, cat: "tode", level: fixed ?? levelOf(r[0][1], r[1][1]), q, opts: [r[0], ...sample(r.slice(1, 8), 3)].map(([k, v]) => ({ label: fmt(k), value: `${num(v)}×` })), more: "/tode" });
    };
    things("mob", "Welches Monster hat die meisten Spieler getötet?", byMob, (k) => k);
    things("ursache", "Woran sterben die meisten?", byCause, label);
    things("todestag", "An welchem Tag starben die meisten?", byDay, (k) => k, 3);
    for (const [pid, m] of sample([...perPlayer].filter(([id, m]) => P(id) && [...m.values()].reduce((s, x) => s + x, 0) >= 6), 4)) {
      const r = [...m].sort((a, b) => b[1] - a[1]);
      if (r.length < 2 || r[0][1] === r[1][1]) continue;
      const wrong = sample(CAUSES.map((x) => x.key as string).filter((c) => c !== r[0][0] && c !== "other"), 3);
      out.push({ kind: "ursache-spieler", cat: "tode", level: 2, q: `Woran ist ${P(pid)!.name} am häufigsten gestorben?`, about: about(pid), opts: [{ label: label(r[0][0]), value: `${num(r[0][1])}×` }, ...wrong.map((c) => ({ label: label(c), value: m.get(c) ? `${num(m.get(c)!)}×` : "0×" }))], more: `/tode?spieler=${pid}` });
    }
  }

  // ---------- Fortschritte: wer war zuerst?
  const adv = await getAdvancementOverview(players).catch(() => null);
  if (adv) {
    const cands = Object.entries(adv.advs).filter(([id, a]) => a.first.length >= 3 && a.got >= 4 && ADV_BY_ID.get(id)?.parent);
    for (const [id, a] of sample(cands, 8)) {
      const firsts = a.first.map((f) => f.player).filter((p) => P(p));
      const rest = sample(known.map((p) => p.id).filter((p) => !firsts.includes(p)), 3 - Math.min(2, firsts.length - 1));
      const opts = [...firsts.slice(0, 3), ...rest].slice(0, 4);
      if (opts.length < 4) continue;
      const when = (pid: string) => {
        const f = a.first.find((x) => x.player === pid);
        return f ? new Date(f.at).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) : undefined;
      };
      out.push({ kind: "adv-erster", cat: "fortschritte", level: 3, q: `Wer hat „${ADV_BY_ID.get(id)!.title}“ als Erster geschafft?`, opts: opts.map((p) => who(p, when(p))), more: "/fortschritte" });
    }
    topQ("adv-meiste", "fortschritte", "Wer hat die meisten Fortschritte?", adv.players.map((r) => [r.id, r.got]), (v) => `${num(v)}`, "/fortschritte");
    const rare = Object.entries(adv.advs).filter(([, a]) => a.got >= 1).sort((a, b) => a[1].got - b[1].got);
    if (rare.length > 10) {
      const common = sample(rare.slice(-30), 3);
      out.push({ kind: "adv-selten", cat: "fortschritte", level: 2, q: "Welchen Fortschritt haben die wenigsten?", opts: [rare[0], ...common].map(([id, a]) => ({ label: ADV_BY_ID.get(id)!.title, value: `${num(a.got)} Spieler` })), more: "/fortschritte" });
    }
  }

  // ---------- Twitch
  topQ("follower", "twitch", "Wer hat die meisten Twitch-Follower?", all.map((p) => [p.id, p.followers ?? 0]), num, "/twitch");
  topQ("peak", "twitch", "Wer hatte die meisten Zuschauer gleichzeitig auf CraftAttack?", all.map((p) => [p.id, p.peakViewersOnServer ?? 0]), (v) => `${num(v)} Zuschauer`, "/twitch");
  topQ("streamzeit", "twitch", "Wer hat am längsten CraftAttack gestreamt?", all.map((p) => [p.id, p.streamOnServerSeconds ?? 0]), (v) => `${num(Math.round(v / 3600))} h`, "/twitch");
  const db = await getDb();
  const [clips, raids] = await Promise.all([
    db.query<{ player: string; n: number }>(`SELECT player, count(*)::int AS n FROM twitch_clips WHERE on_server GROUP BY player`).catch(() => ({ rows: [] })),
    db.query<{ player: string; target: string; n: number }>(
      `SELECT player, meta->>'raidTargetPlayerId' AS target, count(*)::int AS n FROM events WHERE type = 'raid' AND player IS NOT NULL AND meta->>'raidTargetPlayerId' IS NOT NULL GROUP BY 1, 2`,
    ).catch(() => ({ rows: [] })),
  ]);
  topQ("clips", "twitch", "Von wessen Streams gibt es die meisten CraftAttack-Clips?", clips.rows.map((r) => [r.player, r.n]), (v) => `${num(v)} Clips`, "/twitch/clips");
  const sent = new Map<string, number>();
  const recv = new Map<string, number>();
  const pairs = new Map<string, [string, number][]>();
  for (const r of raids.rows) {
    sent.set(r.player, (sent.get(r.player) ?? 0) + r.n);
    recv.set(r.target, (recv.get(r.target) ?? 0) + r.n);
    (pairs.get(r.player) ?? pairs.set(r.player, []).get(r.player)!).push([r.target, r.n]);
  }
  topQ("raids-gesendet", "twitch", "Wer hat am häufigsten andere geraidet?", [...sent], (v) => `${num(v)} Raids`, "/raids");
  topQ("raids-bekommen", "twitch", "Wer wurde am häufigsten geraidet?", [...recv], (v) => `${num(v)} Raids`, "/raids");
  for (const [pid, list] of sample([...pairs].filter(([id, l]) => P(id) && l.length >= 3), 4)) {
    const r = list.filter(([t]) => P(t)).sort((a, b) => b[1] - a[1]);
    if (r.length < 2 || r[0][1] === r[1][1]) continue;
    const pool = r.slice(1).map(([t]) => t);
    const wrong = [...pool, ...sample(known.map((x) => x.id), 6)].filter((t, i, a) => t !== pid && t !== r[0][0] && a.indexOf(t) === i).slice(0, 3);
    const n = new Map(r);
    out.push({ kind: "raid-ziel", cat: "twitch", level: 2, q: `Wen hat ${P(pid)!.name} am häufigsten geraidet?`, about: about(pid), opts: [r[0][0], ...wrong].map((t) => who(t, `${num(n.get(t) ?? 0)}×`)), more: `/raids` });
  }

  // ---------- YouTube
  const yt = await getYoutubePage().catch(() => null);
  if (yt) {
    const views = new Map<string, number>();
    const uploads = new Map<string, number>();
    for (const v of yt.videos) {
      views.set(v.player, (views.get(v.player) ?? 0) + Number(v.views));
      uploads.set(v.player, (uploads.get(v.player) ?? 0) + 1);
    }
    topQ("yt-views", "youtube", "Wessen CraftAttack-Videos wurden am häufigsten angesehen?", [...views], (v) => `${num(v)} Aufrufe`, "/youtube");
    topQ("yt-uploads", "youtube", "Wer hat die meisten CraftAttack-Videos hochgeladen?", [...uploads], (v) => `${num(v)} Videos`, "/youtube/videos");
    topQ("yt-abos", "youtube", "Wer hat die meisten YouTube-Abonnenten?", yt.channels.map((c) => [c.player, c.subs ?? 0] as [string, number]).filter(([, v]) => v > 0).reduce<[string, number][]>((acc, [p, v]) => {
      const i = acc.findIndex(([x]) => x === p);
      if (i < 0) acc.push([p, v]);
      else acc[i][1] = Math.max(acc[i][1], v);
      return acc;
    }, []), num, "/youtube");
    const best = [...yt.videos].sort((a, b) => Number(b.views) - Number(a.views));
    if (best.length > 4) {
      const top = best[0];
      const wrong = sample([...new Set(best.slice(1, 30).map((v) => v.player))].filter((p) => p !== top.player && P(p)), 3);
      if (wrong.length === 3) out.push({ kind: "yt-top", cat: "youtube", level: 2, q: "Von wem ist das meistgesehene CraftAttack-Video?", opts: [who(top.player, `${num(Number(top.views))} Aufrufe`), ...wrong.map((p) => who(p))], more: "/youtube/videos" });
    }
  }

  // ---------- Voicechat
  const vp = await loadVoicePairs().catch(() => null);
  if (vp) {
    const per = new Map<string, [string, number][]>();
    const total = new Map<string, number>();
    for (const [a, b, s] of vp.pairs) {
      for (const [x, y] of [[a, b], [b, a]] as const) {
        (per.get(x) ?? per.set(x, []).get(x)!).push([y, s]);
        total.set(x, (total.get(x) ?? 0) + s);
      }
    }
    topQ("voice-meiste", "voice", "Wer war am längsten mit anderen im Voicechat?", [...total], (v) => `${num(Math.round(v / 3600))} h`, "/voicechat");
    for (const [pid, list] of sample([...per].filter(([id, l]) => P(id) && l.length >= 4), 5)) {
      const r = list.filter(([t]) => P(t)).sort((a, b) => b[1] - a[1]);
      if (r.length < 4) continue;
      const opts = [r[0], ...sample(r.slice(1, 10), 3)];
      out.push({ kind: "voice-partner", cat: "voice", level: levelOf(r[0][1], r[1][1]), q: `Mit wem war ${P(pid)!.name} am längsten im Voicechat?`, about: about(pid), opts: opts.map(([t, s]) => who(t, hrs(s / 3600))), more: `/voicechat` });
    }
  }

  // ---------- Welt (nur verzögerte Punkte)
  const wt = await getWorldTravel().catch(() => null);
  if (wt) {
    const ps = wt.players.filter((p) => P(p.id) && p.hours >= 5);
    const share = (p: (typeof ps)[number], i: number) => p.dims[i] / Math.max(1, p.dims[0] + p.dims[1] + p.dims[2]);
    topQ("nether", "welt", "Wer war (anteilig) am meisten im Nether?", ps.map((p) => [p.id, share(p, 1)]), (v) => `${Math.round(v * 100)} %`, "/unterwegs");
    topQ("end", "welt", "Wer war (anteilig) am meisten im End?", ps.map((p) => [p.id, share(p, 2)]), (v) => `${Math.round(v * 100)} %`, "/unterwegs");
    topQ("tief", "welt", "Wer war (anteilig) am meisten unter Höhe 0?", ps.map((p) => [p.id, p.heights[0] / Math.max(1, p.heights.reduce((s, x) => s + x, 0))]), (v) => `${Math.round(v * 100)} %`, "/unterwegs");
    topQ("km", "welt", "Wer ist laut Karte am weitesten gereist?", ps.map((p) => [p.id, p.blocks[0] + p.blocks[1] + p.blocks[2]]), (v) => `${num(Math.round(v / 1000))} km`, "/unterwegs");
    const meets = new Map<string, [string, number][]>();
    for (const m of wt.meets)
      for (const [x, y] of [[m.a, m.b], [m.b, m.a]] as const) (meets.get(x) ?? meets.set(x, []).get(x)!).push([y, m.hours]);
    for (const [pid, list] of sample([...meets].filter(([id, l]) => P(id) && l.length >= 4), 4)) {
      const r = list.filter(([t]) => P(t)).sort((a, b) => b[1] - a[1]);
      if (r.length < 4) continue;
      out.push({ kind: "treffen", cat: "welt", level: levelOf(r[0][1], r[1][1]), q: `Wen hat ${P(pid)!.name} in der Welt am häufigsten getroffen?`, about: about(pid), opts: [r[0], ...sample(r.slice(1, 10), 3)].map(([t, h]) => who(t, hrs(h))), more: `/unterwegs?spieler=${pid}` });
    }
    if (wt.meets.length > 4) {
      const m = [...wt.meets].sort((a, b) => b.hours - a.hours);
      const pair = (x: (typeof m)[number]) => `${P(x.a)?.name ?? x.a} & ${P(x.b)?.name ?? x.b}`;
      out.push({ kind: "paar", cat: "welt", level: levelOf(m[0].hours, m[1].hours), q: "Welche zwei waren in der Welt am meisten zusammen unterwegs?", opts: [m[0], ...sample(m.slice(1, 12), 3)].map((x) => ({ label: pair(x), value: hrs(x.hours) })), more: "/unterwegs" });
    }
  }

  return out;
}

/** Fragenpool, alle 30 Minuten neu gemischt */
export function getQuizPool(players: Record<string, PlayerState>): Promise<QuizQ[]> {
  return swr("pool", 30 * 60_000, () => build(players));
}
