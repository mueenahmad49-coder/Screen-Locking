"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/app/hooks/use-auth";
import { UiIcon, type Glyph } from "@/app/components/brand";

type Action = { href: string; title: string; description: string; icon: Glyph; accent?: string };
const adminActions: Action[] = [
  { href: "/admin/contests", title: "Contest Management", description: "Create, update, publish and manage contests.", icon: "calendar" },
  { href: "/admin/quizzes", title: "Quiz Management", description: "Build question papers, import questions and manage options.", icon: "questions", accent: "violet" },
  { href: "/admin/monitoring?view=registrations", title: "Registrations", description: "View participants registered for each contest.", icon: "person", accent: "teal" },
  { href: "/admin/monitoring?view=submissions", title: "Quiz Submissions", description: "Review submitted quiz records and scores.", icon: "check", accent: "teal" },
  { href: "/admin/monitoring", title: "Security Logs", description: "Monitor active sessions and recorded violations.", icon: "shield", accent: "amber" },
  { href: "/admin/submissions", title: "Teacher Grading & Results", description: "Evaluate written answers and publish results.", icon: "results", accent: "violet" },
  { href: "/admin/reattempts", title: "Reattempt Requests", description: "Review requests for a new quiz attempt.", icon: "history" },
  { href: "/admin/appeals", title: "Review Appeals", description: "Handle review requests and marks history.", icon: "review", accent: "amber" },
];
const participantActions: Action[] = [
  { href: "/contests", title: "Available Contests", description: "Browse published contests and register to take part.", icon: "calendar" },
  { href: "/my-contests", title: "My Registrations", description: "Check your registered contests and their schedules.", icon: "check", accent: "teal" },
  { href: "/submissions", title: "My Submissions & Results", description: "View quiz submissions, scores and answer feedback.", icon: "results", accent: "violet" },
  { href: "/security-history", title: "My Security History", description: "Review warnings and recorded security violations.", icon: "shield", accent: "amber" },
  { href: "/reattempts", title: "Reattempt Requests", description: "Request another attempt and view your request history.", icon: "history" },
  { href: "/profile", title: "My Profile", description: "Review your account information.", icon: "person", accent: "teal" },
];

export default function DashboardPage() {
  const router = useRouter();
  const { user, loading, isAuthenticated } = useAuth();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [loading, isAuthenticated, router]);

  if (loading || !isAuthenticated || !user) {
    return <main className="pc-loading"><span className="pc-spinner" aria-hidden="true"/><p>Loading dashboard...</p></main>;
  }

  const isAdmin = user.role === "ADMIN";
  const actions = isAdmin ? adminActions : participantActions;

  return <main className="pc-dashboard">
    <div className="pc-dashboard-heading"><div><h1>{isAdmin ? "Admin dashboard" : "Participant dashboard"}</h1><p>Welcome back, {user.first_name}.</p></div><span className="pc-role-pill"><span className="pc-role-dot"/>{isAdmin ? "Administrator" : "Participant"}</span></div>
    <section className="pc-dashboard-hero">
      <div className="pc-hero-copy"><h2>{isAdmin ? "Manage your assessments" : "Ready for your next challenge?"}</h2><p>{isAdmin ? "Create contests, manage question papers and monitor assessment activity from one workspace." : "Find available contests, register for quizzes and review your results in one place."}</p>
      <Link href={isAdmin ? "/admin/contests" : "/contests"} className="pc-hero-button">{isAdmin ? "Manage contests" : "Browse contests"}<UiIcon name="arrow" size={18}/></Link></div>
      <div className="pc-hero-aside" aria-hidden="true"><span className="pc-hero-ring pc-ring-outer"/><span className="pc-hero-ring pc-ring-inner"/><span className="pc-hero-symbol"><UiIcon name={isAdmin ? "monitor" : "questions"} size={64}/></span></div>
    </section>
    <div className="pc-section-heading"><h2>{isAdmin ? "Administration tools" : "Your workspace"}</h2><p>{isAdmin ? "Manage each part of the assessment workflow." : "Access your contests, results and account."}</p></div>
    <div className="pc-action-grid">{actions.map(action => <Link href={action.href} key={action.href} className="pc-action-card"><span className={`pc-action-icon pc-icon-${action.accent ?? "blue"}`}><UiIcon name={action.icon} size={25}/></span><span className="pc-action-arrow"><UiIcon name="arrow" size={18}/></span><h3>{action.title}</h3><p>{action.description}</p></Link>)}</div>
  </main>;
}
