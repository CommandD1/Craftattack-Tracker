import { PageHead } from "@/components/PageHead";
import { Section } from "@/components/Section";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Impressum", robots: { index: false } };

/** Anbieterkennzeichnung nach § 5 DDG. */
export default function Impressum() {
  return (
    <>
      <PageHead eyebrow="Rechtliches" title="Impressum" />

      <Section tone="paper" tight>
        <div className="how">
          <section className="box how__section" data-tone="white" aria-labelledby="anbieter-h">
            <h2 className="t-3" id="anbieter-h">
              Angaben gemäß § 5 DDG
            </h2>
            <address style={{ fontStyle: "normal" }}>
              HiorCraft — Liam Fanenbruck
              <br />
              c/o Online-Impressum 12139
              <br />
              Europaring 90
              <br />
              53757 Sankt Augustin
            </address>
          </section>

          <section className="box how__section" data-tone="white" aria-labelledby="kontakt-h">
            <h2 className="t-3" id="kontakt-h">
              Kontakt
            </h2>
            <p>
              E-Mail: <a href="mailto:contact@hiorcraft.dev">contact@hiorcraft.dev</a>
            </p>
          </section>

          <p>
            Wie wir mit deinen Daten umgehen, steht in der <Link href="/datenschutz">Datenschutzerklärung</Link>.
          </p>
        </div>
      </Section>
    </>
  );
}
