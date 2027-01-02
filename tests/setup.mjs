// Lässt `node --test` die TypeScript-Dateien direkt laden: „@/“ zeigt auf den Projektordner, Endungen dürfen fehlen,
// „server-only“ ist leer. Typen entfernt Node selbst (geprüft werden sie von tsc).
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url);
const isFile = (p) => existsSync(p) && statSync(p).isFile();

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    const base = spec.startsWith("@/") ? new URL(spec.slice(2), ROOT) : /^\.\.?\//.test(spec) && ctx.parentURL?.startsWith("file:") ? new URL(spec, ctx.parentURL) : null;
    if (base && !base.pathname.includes("/node_modules/")) {
      const p = fileURLToPath(base);
      const hit = [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`].find(isFile);
      if (hit) return next(pathToFileURL(hit).href, ctx);
    }
    return next(spec, ctx);
  },
});
