
"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { useAuth } from "@/app/hooks/use-auth";
import {
  getContests,
  createContest,
  updateContest,
  deleteContest,
} from "@/app/services/contests";

import type { Contest, ContestData, ContestStatus } from "@/app/types/contests";

import { defaultExamPolicy } from "@/app/types/exam-policy";
import { AI_DETECTION_ENABLED } from "@/app/types/ai-camera-mode";

const emptyForm = {
  title: "",
  description: "",
  start_time: "",
  end_time: "",
  registration_deadline: "",
};

function toLocalDateTime(value: string) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export default function AdminContestsPage() {
  const router = useRouter();
  const { user, loading: authLoading, isAuthenticated } = useAuth();

  const [policy, setPolicy] = useState(defaultExamPolicy);
  const [contests, setContests] = useState<Contest[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [status, setStatus] = useState<ContestStatus>("DRAFT");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadContests = useCallback(async () => {
    try {
      setError("");
      const data = await getContests();
      setContests(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load contests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    } else if (!authLoading && user && user.role !== "ADMIN") {
      router.replace("/dashboard");
    }
  }, [authLoading, isAuthenticated, user, router]);

  useEffect(() => {
    if (!authLoading && isAuthenticated && user?.role === "ADMIN") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      loadContests();
    }
  }, [authLoading, isAuthenticated, user, loadContests]);

  function resetForm() {
    setPolicy(defaultExamPolicy);
    setForm(emptyForm);
    setStatus("DRAFT");
    setEditingId(null);
  }

  function handleEdit(contest: Contest) {
    setPolicy({...defaultExamPolicy, ...contest.exam_policy});
    setEditingId(contest.id);
    setForm({
      title: contest.title,
      description: contest.description,
      start_time: toLocalDateTime(contest.start_time),
      end_time: toLocalDateTime(contest.end_time),
      registration_deadline: toLocalDateTime(
        contest.registration_deadline
      ),
    });
    setStatus(contest.status);
    setError("");
    setSuccess("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    const start = new Date(form.start_time).getTime();
    const end = new Date(form.end_time).getTime();
    const deadline = new Date(form.registration_deadline).getTime();

    if (deadline > start) {
      setError("Registration deadline must be before or at contest start time.");
      return;
    }

    if (end <= start) {
      setError("Contest end time must be after start time.");
      return;
    }

    if (policy.ai_enforce) {
      setError("Automatic AI enforcement is unavailable. Turn it off before saving this contest.");
      return;
    }

    const data: ContestData = {
      exam_policy: policy,
      title: form.title,
      description: form.description,
      start_time: new Date(form.start_time).toISOString(),
      end_time: new Date(form.end_time).toISOString(),
      registration_deadline: new Date(
        form.registration_deadline
      ).toISOString(),
      status,
    };

    setSaving(true);

    try {
      if (editingId !== null) {
        await updateContest(editingId, data);
        setSuccess("Contest updated successfully.");
      } else {
        await createContest(data);
        setSuccess("Contest created successfully.");
      }

      resetForm();
      await loadContests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save contest.");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(
    contest: Contest,
    newStatus: ContestStatus
  ) {
    setError("");
    setSuccess("");

    try {
      if (newStatus === "PUBLISHED" && contest.exam_policy?.ai_enforce) {
        setError("Automatic AI enforcement is unavailable. Use a contest with AI enforcement turned off.");
        return;
      }
      await updateContest(contest.id, { status: newStatus });
      setSuccess("Contest status updated successfully.");
      await loadContests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update status.");
    }
  }

  async function handleDelete(contest: Contest) {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${contest.title}"?`
    );

    if (!confirmed) return;

    setError("");
    setSuccess("");

    try {
      await deleteContest(contest.id);
      setSuccess("Contest deleted successfully.");
      await loadContests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete contest.");
    }
  }

  if (
    authLoading ||
    loading ||
    !isAuthenticated ||
    !user ||
    user.role !== "ADMIN"
  ) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-slate-600">Loading admin contest management...</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-10">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">
              Contest Management
            </h1>
            <p className="mt-2 text-slate-600">
              Create and manage programming contests.
            </p>
          </div>

          <Link
            href="/dashboard"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
          >
            Back to Dashboard
          </Link>
        </div>

        {error && (
          <div className="mb-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {success && (
          <div className="mb-5 rounded-lg bg-green-50 p-4 text-sm text-green-700">
            {success}
          </div>
        )}

        <section className="mb-10 rounded-xl bg-white p-6 shadow-sm">
          <h2 className="mb-6 text-xl font-bold text-slate-900">
            {editingId !== null ? "Edit Contest" : "Create New Contest"}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-medium">
                Contest Title
              </label>
              <input
                type="text"
                required
                maxLength={200}
                value={form.title}
                onChange={(e) =>
                  setForm({ ...form, title: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-blue-600"
                placeholder="Enter contest title"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium">
                Description
              </label>
              <textarea
                required
                rows={4}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-blue-600"
                placeholder="Describe the contest"
              />
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Registration Deadline
                </label>
                <input
                  type="datetime-local"
                  required
                  value={form.registration_deadline}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      registration_deadline: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-4 py-3"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium">
                  Contest Start Time
                </label>
                <input
                  type="datetime-local"
                  required
                  value={form.start_time}
                  onChange={(e) =>
                    setForm({ ...form, start_time: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-4 py-3"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium">
                  Contest End Time
                </label>
                <input
                  type="datetime-local"
                  required
                  value={form.end_time}
                  onChange={(e) =>
                    setForm({ ...form, end_time: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-4 py-3"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium">
                  Contest Status
                </label>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as ContestStatus)
                  }
                  className="w-full rounded-lg border border-slate-300 px-4 py-3"
                >
                  <option value="DRAFT">Draft</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
            </div>

            <fieldset className="border rounded p-4 space-y-2" disabled={editingId !== null && contests.find(c=>c.id===editingId)?.status !== "DRAFT"}>
              <legend className="font-bold">Exam security and question settings</legend>
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-700" role="status">{AI_DETECTION_ENABLED ? "AI detection is configured for review-only testing. Automatic AI enforcement is unavailable." : "Camera-only mode: webcam preview and camera health checks are active during the exam. AI object detection and AI violations are not enabled."}</p>
              {([ ["clipboard_restrict","Restrict clipboard inside quiz"], ["screenshot_shortcuts","Detect screenshot shortcuts inside quiz"], ["shuffle","Enable shuffling"], ["MCQ","Shuffle MCQ questions"], ["options","Shuffle MCQ options"], ["TRUE_FALSE","Shuffle True/False"], ["SHORT","Shuffle short questions"], ["LONG","Shuffle long questions"] ] as const).map(([key,label])=><label key={key} className="block"><input type="checkbox" checked={policy[key]} onChange={e=>setPolicy(p=>({...p,[key]:e.target.checked}))}/> {label}</label>)}
              <label className="block"><input type="checkbox" checked={policy.ai_enforce} disabled={!policy.ai_enforce} onChange={()=>setPolicy(p=>({...p,ai_enforce:false}))}/> Automatic AI enforcement (unavailable; uncheck if previously enabled)</label>
              <div className="rounded-lg border p-3 space-y-2"><p className="font-medium">Planned AI detections</p>{([["mobile","Mobile phone"],["book","Books / notes"],["multiple","Multiple persons"],["absence","Student absence"]] as const).map(([key,label])=><label key={key} className="block text-slate-600"><input type="checkbox" checked={policy[key]} disabled/> {label} <span className="text-xs">(inactive policy setting)</span></label>)}</div>
              <label className="block"><input type="checkbox" checked={policy.submit_on_leave} onChange={e=>setPolicy(p=>({...p,submit_on_leave:e.target.checked}))}/> Automatically submit saved answers on confirmed Leave Quiz (not accidental window closure)</label>
              <label className="block">Security mode <select className="border p-2" value={policy.strict ? "strict" : policy.advanced ? "advanced" : "normal"} onChange={e=>setPolicy(p=>({...p,advanced:e.target.value!=="normal",strict:e.target.value==="strict"}))}><option value="normal">Normal</option><option value="advanced">Advanced</option><option value="strict">Strict (preview)</option></select></label>
              <p className="text-sm">Strict requires consent, one monitor and Guard verification; foreground applications outside the allowlist are reported. OS lockdown is not included.</p>
              <label className="block">Maximum warnings <input type="number" min={1} max={5} value={policy.max_warnings} onChange={e=>setPolicy(p=>({...p,max_warnings:Number(e.target.value)}))}/></label>
              <div className="grid grid-cols-2 gap-2">{([ ["Calculator","calculator.exe,calculatorapp.exe,calc.exe"],["Word","winword.exe"],["PowerPoint","powerpnt.exe"],["Excel","excel.exe"],["Notepad","notepad.exe,notepad++.exe"],["PDF Reader","acrord32.exe,acrobat.exe,sumatrapdf.exe,foxitpdfreader.exe"],["VS Code","code.exe"],["Terminal","cmd.exe,powershell.exe,pwsh.exe"] ] as const).map(([label,names])=>{const list=names.split(",");return <label key={label}><input type="checkbox" checked={list.every(n=>policy.allowed_apps.split(",").map(x=>x.trim()).includes(n))} onChange={e=>setPolicy(p=>({...p,allowed_apps:[...new Set([...p.allowed_apps.split(",").map(x=>x.trim()).filter(x=>x&&!list.includes(x)),...(e.target.checked?list:[])])].join(",")}))}/> {label}</label>})}</div><label className="block">Allowed application executable names (comma separated)<input className="border w-full" value={policy.allowed_apps} onChange={e=>setPolicy(p=>({...p,allowed_apps:e.target.value}))}/></label>
            </fieldset>
            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-blue-600 px-6 py-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving
                  ? "Saving..."
                  : editingId !== null
                    ? "Update Contest"
                    : "Create Contest"}
              </button>

              {editingId !== null && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-lg border border-slate-300 px-6 py-3 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel Editing
                </button>
              )}
            </div>
          </form>
        </section>

        <section>
          <h2 className="mb-5 text-xl font-bold text-slate-900">
            All Contests ({contests.length})
          </h2>

          {contests.length === 0 ? (
            <div className="rounded-xl bg-white p-8 text-center text-slate-500">
              No contests have been created yet.
            </div>
          ) : (
            <div className="space-y-4">
              {contests.map((contest) => (
                <article
                  key={contest.id}
                  className="rounded-xl bg-white p-6 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">
                        {contest.title}
                      </h3>
                      <p className="mt-2 text-sm text-slate-600">
                        {contest.description}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        Starts: {new Date(contest.start_time).toLocaleString()}
                      </p>
                    </div>

                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
                      {contest.status}
                    </span>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-3 border-t border-slate-100 pt-4">
                    <button
                      onClick={() => handleEdit(contest)}
                      className="rounded-lg bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      Edit
                    </button>

                    <select
                      value={contest.status}
                      onChange={(e) =>
                        handleStatusChange(
                          contest,
                          e.target.value as ContestStatus
                        )
                      }
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      aria-label={`Change status for ${contest.title}`}
                    >
                      <option value="DRAFT">Draft</option>
                      <option value="PUBLISHED">Published</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>

                    <button
                      onClick={() => handleDelete(contest)}
                      className="rounded-lg bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100"
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
