import type { CSSProperties } from "react";

/** Minecraft-Präfix wie im Ingame-Chat: [TEXT] mit Klammer- und Textfarbe und dem Schatten des Spiels */
export interface PrefixLook {
  text: string;
  color: string;
  bracket: string;
  bold?: boolean;
}

/** Schatten wie im Spiel: ein Viertel der Helligkeit */
const shadow = (hex: string) => {
  const q = (i: number) => Math.floor(parseInt(hex.slice(i, i + 2), 16) / 4).toString(16).padStart(2, "0");
  return `#${q(1)}${q(3)}${q(5)}`;
};

/** `bare`: ohne dunklen Hintergrund (für Flächen, die schon wie der Spielchat aussehen) */
export function PrefixTag({ p, bare, title }: { p: PrefixLook; bare?: boolean; title?: string }) {
  const style = { "--pf-c": p.color, "--pf-s": shadow(p.color), "--pf-b": p.bracket, "--pf-bs": shadow(p.bracket) } as CSSProperties;
  return (
    <span className={`mc-prefix${bare ? " is-bare" : ""}`} style={style} title={title}>
      <span className="mc-prefix__br">[</span>
      <span className="mc-prefix__t" data-bold={p.bold || undefined}>
        {p.text}
      </span>
      <span className="mc-prefix__br">]</span>
    </span>
  );
}
