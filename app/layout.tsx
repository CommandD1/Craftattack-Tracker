import { Suspense } from "react";
import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { AutoRefresh } from "@/components/layout/AutoRefresh";
import { ToTop } from "@/components/layout/ToTop";
import { ScrollKeeper } from "@/components/layout/ScrollKeeper";
import { HeadTip } from "@/components/layout/HeadTip";
import { ThemeScript } from "@/components/layout/ThemeToggle";
import { FoldScript } from "@/components/Fold";
import { NavProgress } from "@/components/layout/NavProgress";
import { InstantTips } from "@/components/layout/InstantTips";
import { TableSort } from "@/components/TableSort";
import { EstimateBanner, EstimateProvider } from "@/components/Estimates";
import { ESTIMATE } from "@/lib/core/estimateMode";
import { SITE_URL } from "@/lib/ui/site";

const monocraft = localFont({
  src: "../public/fonts/monocraft-bold.woff2",
  variable: "--font-monocraft",
  weight: "400 700",
  display: "swap",
  declarations: [{ prop: "size-adjust", value: "80%" }],
});

const bricolage = localFont({
  src: "../public/fonts/bricolage-grotesque.woff2",
  variable: "--font-bricolage",
  weight: "200 800",
  display: "swap",
});

export const metadata: Metadata = {
  title: ESTIMATE
    ? { default: "CraftAttack 14 Tracker (Schätzung)", template: "%s · CraftAttack 14 Tracker (Schätzung)" }
    : {
        default: "Craft Attack 14 Tracker: Statistiken, Tode und wer online ist",
        template: "%s · CraftAttack 14 Tracker",
      },
  // Geschätzte Zahlen sollen nicht als echte in Suchmaschinen landen
  ...(ESTIMATE ? { robots: { index: false, follow: false } } : {}),
  description:
    "Inoffizieller Tracker für Craft Attack 14: wer gerade online ist und streamt, alle Tode, Spielzeiten, Fortschritte und Bestenlisten der Minecraft-Staffel.",
  metadataBase: new URL(SITE_URL),
  // Google Search Console; muss stehen bleiben, sonst verfällt die Bestätigung
  verification: { google: "WxWnbS_aSbEAdcpf9GoynnTO8m7v3gK9_HDR8tLXyXI" },
  // „./“ = Adresse der jeweiligen Seite ohne Filter (?…)
  alternates: { canonical: "./" },
  openGraph: { siteName: "CraftAttack 14 Tracker", locale: "de_DE", type: "website" },
  icons: { icon: "/img/favicon.png", apple: "/img/favicon.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // suppressHydrationWarning: Browser-Erweiterungen (z. B. Night Eye) hängen Attribute ans <html>
  return (
    <html
      lang="de"
      data-scroll-behavior="smooth"
      className={`${monocraft.variable} ${bricolage.variable}`}
      suppressHydrationWarning
    >
      <body>
        <ThemeScript />
        <FoldScript />
        <TableSort />
        <a className="skip" href="#inhalt">
          Zum Inhalt
        </a>
        {ESTIMATE ? (
          <EstimateProvider>
            <SiteHeader />
            <EstimateBanner />
            <main id="inhalt">{children}</main>
            <SiteFooter />
          </EstimateProvider>
        ) : (
          <>
            <SiteHeader />
            <main id="inhalt">{children}</main>
            <SiteFooter />
          </>
        )}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <AutoRefresh intervalMs={60_000} />
        <ToTop />
        <InstantTips />
        <ScrollKeeper />
        <HeadTip />
      </body>
    </html>
  );
}
