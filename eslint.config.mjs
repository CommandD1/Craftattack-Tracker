import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const OWN_DATE_FORMAT = {
  selector: "NewExpression[callee.object.name='Intl'][callee.property.name='DateTimeFormat']",
  message: "Datumsformate stehen in lib/ui/dateFormats.ts; Tag, Stunde und Wochentag in Berlin rechnet lib/core/berlin.ts.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Minecraft-Köpfe sind winzige Pixelgrafiken von mc-heads.net; next/image würde sie weichzeichnen.
      "@next/next/no-img-element": "off",
    },
  },
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.ts"],
    ignores: ["lib/ui/dateFormats.ts"],
    rules: { "no-restricted-syntax": ["error", OWN_DATE_FORMAT] },
  },
  {
    // lib/ landet in zwei Bundles (Seiten und Routen/Hintergrund): Ein einfacher Modul-Cache liegt dann doppelt im
    // Speicher. Ausgenommen ist, was nur im Tracker läuft; WeakMaps hängen am Objekt und sind erlaubt.
    files: ["lib/**/*.ts"],
    ignores: ["lib/tracker/**", "lib/guests/**", "lib/ui/dateFormats.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        OWN_DATE_FORMAT,
        {
          selector: ":matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator > NewExpression[callee.name=/^(Map|Set)$/][arguments.length=0]",
          message: "Modul-Cache in lib/: createSwrCache oder processShared() (lib/core) benutzen und die Größe begrenzen. Ist der Inhalt klein und fest, hier mit Begründung abschalten.",
        },
      ],
    },
  },
  {
    // Reiner Hintergrund-Code (Tracker, Snapshots, instrumentation) läuft ohne Anfrage: dort scheitert connection().
    files: ["lib/tracker/**/*.ts", "lib/guests/**/*.ts", "lib/core/snapshotJobs.ts", "instrumentation*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "next/server", importNames: ["connection"], message: "Nur bei Anfragen; Hintergrund-Code liest mit getState()." }],
          patterns: [{ regex: "(^|/)(core/)?data$", importNames: ["loadTracker"], message: "loadTracker() braucht eine Anfrage; hier getState() benutzen." }],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Build-Ordner der Live-Kopie (Versionswechsel ohne Ausfall, scripts/deploy.sh) und lokale Hilfsdateien
    ".next-*/**",
    ".next.tmp/**",
    "scripts/.tmp/**",
    ".claude/**",
  ]),
]);

export default eslintConfig;
