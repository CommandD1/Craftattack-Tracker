import Link from "next/link";
import { Suspense } from "react";
import { HubTabs, NavLinks } from "./NavLinks";
import { PageAge } from "./PageAge";
import { HeadSearch } from "./HeadSearch";
import { ThemeToggle } from "./ThemeToggle";
import { HeadHeight } from "./HeadHeight";

export function SiteHeader() {
  return (
    <header className="site-head" data-tone="ender">
      <HeadHeight />
      <div className="wrap site-head__in">
        <Link className="logo" href="/" aria-label="CraftAttack Tracker Startseite">
          <img className="logo__mark" src="/img/ca14-mark.webp" alt="" width={45} height={36} decoding="async" />
          <span>
            Craft<wbr />Attack
          </span>
          <span className="logo__sub">Tracker</span>
        </Link>
        <div className="head-tools">
          <HeadSearch />
          <a className="head-tools__ext" href="https://craftattack.one/stats/" target="_blank" rel="noopener" title="Offizielle Statistik auf craftattack.one">
            Original
          </a>
          <ThemeToggle />
        </div>
        <nav aria-label="Hauptnavigation">
          <Suspense fallback={<NavLinks static />}>
            <NavLinks />
          </Suspense>
        </nav>
      </div>
      <div className="subbar">
        <div className="wrap subbar__in">
          <Suspense fallback={<span />}>
            <HubTabs />
          </Suspense>
          <Suspense fallback={null}>
            <PageAge />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
