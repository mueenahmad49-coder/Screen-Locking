
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/app/hooks/use-auth";

export default function DashboardPage() {
  const router = useRouter();
  const { user, loading, isAuthenticated, logout } = useAuth();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [loading, isAuthenticated, router]);

  async function handleLogout() {
    await logout();
    router.replace("/login");
  }

  if (loading || !isAuthenticated || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-slate-600">Loading dashboard...</p>
      </main>
    );
  }

  const isAdmin = user.role === "ADMIN";

  const cardClass =
    "block rounded-xl bg-white p-6 shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-lg cursor-pointer";

  return (
    <main className="min-h-screen bg-slate-100">
      <nav className="flex items-center justify-between bg-white px-6 py-4 shadow-sm">
        <h1 className="text-xl font-bold text-blue-700">
          Contest Platform
        </h1>

        <button
          onClick={handleLogout}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
        >
          Logout
        </button>
      </nav>

      <div className="mx-auto max-w-6xl px-6 py-10">
        <div className="mb-8">
          <h2 className="text-3xl font-bold text-slate-900">
            Welcome, {user.first_name}!
          </h2>

          <p className="mt-2 text-slate-600">
            You are logged in as{" "}
            <span className="font-semibold">{user.role}</span>.
          </p>

          <p className="mt-1 text-sm text-slate-500">
            {user.email}
          </p>
        </div>

        {isAdmin ? (
          <section>
            <h3 className="mb-5 text-2xl font-bold text-slate-900">
              Admin Dashboard
            </h3>

            <div className="grid gap-6 md:grid-cols-2">
              <Link href="/admin/contests" className={cardClass}>
                <h4 className="text-lg font-semibold">
                  Contest Management
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  Create, update, publish, and manage contests.
                </p>
              </Link>

              <Link href="/admin/quizzes" className={cardClass}>
                <h4 className="text-lg font-semibold">
                  Quiz Management
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  Manage contest questions and options.
                </p>
              </Link>

              <Link href="/admin/monitoring?view=registrations" className={cardClass}>
                <h4 className="text-lg font-semibold">
                  Registrations
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  View participants registered for contests.
                </p>
              </Link>

              <Link href="/admin/monitoring?view=submissions" className={cardClass}>
                <h4 className="text-lg font-semibold">
                  Quiz Submissions
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  Review participants&apos; quiz submissions and scores.
                </p>
              </Link>
              <Link href="/admin/reattempts" className={cardClass}>Reattempt requests</Link>
              <Link href="/admin/appeals" className={cardClass}><h4 className="text-lg font-semibold">Review Appeals</h4><p>Review requests and marks history.</p></Link>
              <Link href="/admin/submissions" className={cardClass}>
                <h4 className="text-lg font-semibold">Teacher Grading &amp; Results</h4>
                <p className="mt-2 text-sm text-slate-600">Evaluate written answers and publish results.</p>
              </Link>
              <Link href="/admin/monitoring" className={cardClass}>
                <h4 className="text-lg font-semibold">Security Logs</h4>
                <p className="mt-2 text-sm text-slate-600">Monitor quiz sessions and security violations.</p>
              </Link>
            </div>
          </section>
        ) : (
          <section>
            <h3 className="mb-5 text-2xl font-bold text-slate-900">
              Participant Dashboard
            </h3>

            <div className="grid gap-6 md:grid-cols-2">
              <Link href="/contests" className={cardClass}>
                <h4 className="text-lg font-semibold text-slate-900">
                  Available Contests
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  Explore published programming contests and participate.
                </p>
                <p className="mt-4 text-sm font-semibold text-blue-600">
                  View Contests →
                </p>
              </Link>

              <Link href="/reattempts" className={cardClass}>Request reattempt / attempt history</Link>
              <Link href="/my-contests" className={cardClass}>
                <h4 className="text-lg font-semibold text-slate-900">
                  My Registrations
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  View the contests you have registered for.
                </p>
                <p className="mt-4 text-sm font-semibold text-blue-600">
                  View Registrations →
                </p>
              </Link>

              <Link href="/submissions" className={cardClass}>
                <h4 className="text-lg font-semibold text-slate-900">
                  My Submissions
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  View your quiz submissions and scores.
                </p>
                <p className="mt-4 text-sm font-semibold text-blue-600">
                  View Submissions →
                </p>
              </Link>

              <Link href="/security-history" className={cardClass}>
                <h4 className="text-lg font-semibold text-slate-900">My Security History</h4>
                <p className="mt-2 text-sm text-slate-600">View your quiz warnings and violations.</p>
              </Link>
              <Link href="/profile" className={cardClass}>
                <h4 className="text-lg font-semibold text-slate-900">
                  My Profile
                </h4>
                <p className="mt-2 text-sm text-slate-600">
                  View your account information.
                </p>
                <p className="mt-4 text-sm font-semibold text-blue-600">
                  View Profile →
                </p>
              </Link>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
