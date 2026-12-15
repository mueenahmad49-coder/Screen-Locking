"use client";

import Link from "next/link";
import { ThemeSwitch } from "@/app/components/theme-provider";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/app/hooks/use-auth";

import { Brand, UiIcon, type Glyph } from "@/app/components/brand";

type NavItem = { href: string; label: string; icon: Glyph };
const adminNav: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: "home" },
  { href: "/admin/contests", label: "Contests", icon: "calendar" },
  { href: "/admin/quizzes", label: "Quiz questions", icon: "questions" },
  { href: "/admin/monitoring", label: "Monitoring", icon: "monitor" },
  { href: "/admin/submissions", label: "Grading & results", icon: "results" },
  { href: "/admin/reattempts", label: "Reattempts", icon: "history" },
  { href: "/admin/appeals", label: "Review appeals", icon: "review" },
];
const participantNav: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: "home" },
  { href: "/contests", label: "Available contests", icon: "calendar" },
  { href: "/my-contests", label: "My registrations", icon: "check" },
  { href: "/submissions", label: "My results", icon: "results" },
  { href: "/security-history", label: "Security history", icon: "shield" },
  { href: "/reattempts", label: "Reattempts", icon: "history" },
  { href: "/appeals", label: "Review appeals", icon: "review" },
  { href: "/profile", label: "My profile", icon: "person" },
];

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const isAdmin = user?.role === "ADMIN";
  const nav = isAdmin ? adminNav : participantNav;
  const current = nav.find(item => item.href === path || (item.href !== "/dashboard" && path?.startsWith(item.href + "/")));
  const name = user ? [user.first_name, user.last_name].filter(Boolean).join(" ") : "";
  const initials = user ? (user.first_name.slice(0,1) + user.last_name.slice(0,1)).toUpperCase() : "";
  async function handleLogout() {
    setSigningOut(true);
    setLogoutError("");
    try {
      await logout();
      router.replace("/login");
    } catch (err) {
      setLogoutError(err instanceof Error ? err.message : "Unable to sign out.");
    } finally {
      setSigningOut(false);
    }
  }
  // This shell is only used by static workspace pages, never by the exam popup.
  return <div className={`pc-workspace ${user ? "" : "pc-workspace-anonymous"}`}>
    {user && <aside className={`pc-sidebar ${menuOpen ? "pc-sidebar-open" : ""}`}>
      <div className="pc-sidebar-brand"><Link href="/dashboard" onClick={() => setMenuOpen(false)}><Brand light/></Link><button type="button" className="pc-mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close navigation">×</button></div>
      <div className="pc-sidebar-role"><span className="pc-role-dot"/>{isAdmin ? "Administrator workspace" : "Participant workspace"}</div>
      <nav aria-label="Workspace navigation" className="pc-nav">
        {nav.map(item => <Link href={item.href} key={item.href} aria-current={current?.href === item.href ? "page" : undefined} className={`pc-nav-item ${current?.href === item.href ? "pc-nav-active" : ""}`} onClick={() => setMenuOpen(false)}><UiIcon name={item.icon}/><span>{item.label}</span></Link>)}
      </nav>
      <div className="pc-sidebar-footer"><div className="pc-sidebar-account"><span className="pc-avatar">{initials || "PC"}</span><div><strong>{name || user.email}</strong><small>{isAdmin ? "Administrator" : "Participant"}</small></div></div><button className="pc-signout" type="button" onClick={() => void handleLogout()} disabled={signingOut}><UiIcon name="logout" size={19}/>{signingOut ? "Signing out…" : "Sign out"}</button>{logoutError && <p role="alert" className="pc-logout-error">{logoutError}</p>}</div>
    </aside>}
    {user && menuOpen && <button type="button" className="pc-mobile-scrim" onClick={() => setMenuOpen(false)} aria-label="Close navigation"/>}
    <div className="pc-workspace-body">
      {user && <header className="pc-topbar"><div className="pc-topbar-title"><button className="pc-menu-button" aria-label="Open navigation" aria-expanded={menuOpen} type="button" onClick={() => setMenuOpen(v => !v)}><UiIcon name="menu"/></button><span className="pc-breadcrumb">{isAdmin ? "Administration" : "Participant portal"} <span>/</span> <strong>{current?.label ?? "Workspace"}</strong></span></div><div className="pc-topbar-user"><ThemeSwitch/><span className="pc-avatar pc-avatar-small">{initials || "PC"}</span><span className="pc-topbar-name">{user.first_name || user.email}</span><span className="pc-account-label">{isAdmin ? "Admin" : "Participant"}</span></div></header>}
      <div className="pc-workspace-content">{children}</div>
    </div>
  </div>;
}
