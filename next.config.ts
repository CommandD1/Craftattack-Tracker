import type { NextConfig } from "next";

/** Schätzungs-Ausgabe (siehe lib/core/estimateMode.ts): gleiche App unter /schaetzung, eigenes Build-Verzeichnis */
const estimate = process.env.CA_ESTIMATE === "1";

const nextConfig: NextConfig = {
  cacheComponents: true,
  cacheMaxMemorySize: 16 * 1024 * 1024,
  serverExternalPackages: ["pg"],
  partialPrefetching: true,
  experimental: {
    cpus: 1,
  },
  // Frühere interne Seiten und die alte Netz-Adresse leben jetzt unter „Community“
  async redirects() {
    return [
      { source: "/intern/netz", destination: "/verbindungen?ansicht=distanz", permanent: false },
      { source: "/intern/gruppen", destination: "/gruppen", permanent: false },
      // Nähe ist eine Ansicht auf /verbindungen (?spieler= wird mitgenommen)
      { source: "/naehe", destination: "/verbindungen?ansicht=distanz", permanent: false },
      // Gruppen sind seit 28.12. eine Seite; eine einzelne steht über eines ihrer Mitglieder in der Adresse
      { source: "/verbindungen/aktivitaet", destination: "/gruppen", permanent: false },
      { source: "/verbindungen/entwicklung", destination: "/gruppen", permanent: false },
      { source: "/gruppen/:id", destination: "/gruppen?gruppe=:id", permanent: false },
      { source: "/intern/gruppen/:id", destination: "/gruppen?gruppe=:id", permanent: false },
      { source: "/intern/zuschauerwanderung", destination: "/zuschauer", permanent: false },
      { source: "/netz", destination: "/verbindungen", permanent: false },
      // Live ist seit 30.11. Teil der Twitch-Seite (Abschnitt „Gerade live“)
      { source: "/live", destination: "/twitch", permanent: false },
      // Voicechat-Zeitstrahl ist seit 29.11. eine Ansicht des Zeitstrahls (tag/spieler werden mitgegeben)
      { source: "/voicechat/zeitstrahl", destination: "/zeitstrahl?ansicht=voicechat", permanent: false },
      { source: "/vorschau/:key/youtube", destination: "/youtube", permanent: false },
      { source: "/vorschau/:key/quiz", destination: "/quiz", permanent: false },
    ];
  },
  // Abwechselnd .next-a / .next-b (scripts/deploy.sh): die neue Version baut, während die alte weiterläuft
  ...(process.env.NEXT_DIST_DIR && !estimate ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  ...(estimate ? { basePath: "/schaetzung", distDir: ".next-schaetzung" } : {}),
  env: {
    NEXT_PUBLIC_CA_ESTIMATE: estimate ? "1" : "",
    NEXT_PUBLIC_BASE_PATH: estimate ? "/schaetzung" : "",
    // Kennung dieser Version (scripts/deploy.sh), damit offene Seiten eine neue Version erkennen
    NEXT_PUBLIC_DEPLOY_ID: process.env.DEPLOY_ID ?? "",
  },
};

export default nextConfig;
