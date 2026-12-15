import Link from "next/link";
import { ThemeSwitch } from "@/app/components/theme-provider";
import type { ReactNode } from "react";
import { Brand, UiIcon } from "@/app/components/brand";

export function AuthShell({ children }: { children: ReactNode }) {
  return <main className="pc-auth">
    <aside className="pc-auth-aside">
      <Link href="/" className="pc-auth-brand"><Brand light/></Link>
      <div className="pc-auth-story">
        <h2>Assessment.<br/><span>With confidence.</span></h2>
        <p>A single workspace for online contests, quiz attempts and assessment results.</p>
        <div className="pc-auth-feature-list">
          <div><UiIcon name="calendar"/><span>Find and manage contests</span></div>
          <div><UiIcon name="shield"/><span>Secure quiz sessions</span></div>
          <div><UiIcon name="results"/><span>Results and performance</span></div>
        </div>
      </div>
      <footer>ProctorContest · Online assessment platform</footer>
    </aside>
    <div className="pc-auth-main"><div className="pc-auth-theme"><ThemeSwitch/></div><Link href="/" className="pc-auth-mobile-brand"><Brand/></Link><div className="pc-auth-card">{children}</div></div>
  </main>;
}
