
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
import { DEFAULT_ZONE, formatInZone, toZoneInput, wallTimeToISO, zoneOptions } from "@/app/services/schedule-time";
import { useServerNow } from "@/app/hooks/use-server-now";
import { apiRequest } from "@/app/services/api";

const emptyForm = {
  title: "",
  description: "",
  start_time: "",
  end_time: "",
  registration_deadline: "",
};

const scheduleFields = ["registration_deadline", "start_time", "end_time"] as const;
const timingLockedMessage = "Exam timings are locked after the exam starts or is attempted.";

function scheduleLocked(contest: Contest, now: number | null) {
  return contest.schedule_locked === true ||
    (contest.status !== "DRAFT" && (now === null || Date.parse(contest.start_time) <= now));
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
  const {now,readNow}=useServerNow(isAuthenticated && user?.role === "ADMIN");
  const [zone,setZone]=useState(DEFAULT_ZONE);
  const [allowMobile,setAllowMobile]=useState(false);
  const [cloudReady,setCloudReady]=useState(false);
  useEffect(()=>{
    if(!isAuthenticated||user?.role!=="ADMIN")return;
    let cancelled=false;
    apiRequest<{cloud_configured:boolean}>("/quizzes/ai/status/").then(r=>{if(!cancelled)setCloudReady(r.cloud_configured);}).catch(()=>{if(!cancelled)setCloudReady(false);});
    return()=>{cancelled=true;};
  },[isAuthenticated,user?.role]);
  const editedContest = contests.find(c => c.id === editingId);
  const timingLocked = Boolean(editedContest && scheduleLocked(editedContest, now));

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
    setZone(DEFAULT_ZONE);
    setAllowMobile(false);
    setEditingId(null);
  }

  function handleEdit(contest: Contest) {
    setPolicy({...defaultExamPolicy, ...contest.exam_policy});
    setEditingId(contest.id);
    const savedZone=contest.schedule_timezone || DEFAULT_ZONE;
    setZone(savedZone);
    setAllowMobile(contest.allow_mobile_exam === true);
    setForm({
      title: contest.title,
      description: contest.description,
      start_time: toZoneInput(contest.start_time,savedZone),
      end_time: toZoneInput(contest.end_time,savedZone),
      registration_deadline: toZoneInput(contest.registration_deadline,savedZone),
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

    if (editingId !== null && !editedContest) {
      setError("Contest details are no longer available. Refresh and try again.");
      return;
    }

    const lockedNow = !!editedContest && scheduleLocked(editedContest, readNow());
    const zoneChanged = !!editedContest && zone !== (editedContest.schedule_timezone || DEFAULT_ZONE);
    const changedSchedule = scheduleFields.filter(field =>
      !editedContest || zoneChanged || form[field] !== toZoneInput(editedContest[field], editedContest.schedule_timezone || DEFAULT_ZONE)
    );
    if (lockedNow && changedSchedule.length) {
      setError(timingLockedMessage + " Unsaved timing changes cannot be applied. Cancel Editing and reopen the contest.");
      return;
    }
    if (lockedNow && status === "DRAFT" && editedContest?.status !== "DRAFT") {
      setError("A started exam cannot be moved back to Draft.");
      return;
    }

    let timings: Pick<ContestData,"start_time"|"end_time"|"registration_deadline">;
    try {
      const instant=(field: typeof scheduleFields[number]) => editedContest && !changedSchedule.includes(field) ? editedContest[field] : wallTimeToISO(form[field],zone);
      timings={start_time:instant("start_time"),end_time:instant("end_time"),registration_deadline:instant("registration_deadline")};
      if (Date.parse(timings.registration_deadline)>Date.parse(timings.start_time)) throw new Error("Registration deadline must be before or at contest start time.");
      if (Date.parse(timings.end_time)<=Date.parse(timings.start_time)) throw new Error("Contest end time must be after start time.");
      if(!editedContest || editedContest.status==="DRAFT"){
        if((policy.ai_enforce || policy.ai_mobile_enforce) && !policy.ai_review)throw new Error("Enable AI observation logging first.");
        if(policy.ai_review && ![policy.mobile,policy.book,policy.multiple,policy.absence].some(Boolean))throw new Error("Choose at least one AI detection category.");
        if(policy.ai_review && policy.ai_source==="cloud" && !cloudReady)throw new Error("Cloud YOLO is not configured. Choose browser AI.");
        if(policy.ai_mobile_enforce && !allowMobile)throw new Error("Enable mobile browser access before enabling mobile AI warnings.");
      }
      if(allowMobile && (policy.advanced || policy.strict)) throw new Error("Mobile browser mode requires Normal security. Disable mobile mode or select Normal.");
    } catch(err) {setError(err instanceof Error?err.message:"Invalid schedule.");return;}
    const data: ContestData = {exam_policy:policy,title:form.title,description:form.description,...timings,status,schedule_timezone:zone,allow_mobile_exam:allowMobile};

    setSaving(true);

    try {
      if (editingId !== null) {
        // Only send changed timestamps, preserving exact server values and
        // avoiding minute precision truncation on untouched datetime inputs.
        const { start_time, end_time, registration_deadline, ...otherFields } = data;
        const timings = { start_time, end_time, registration_deadline };
        const updates: Partial<ContestData> = { ...otherFields };
        if (!zoneChanged || lockedNow) delete updates.schedule_timezone;
        if (editedContest?.status !== "DRAFT") { delete updates.exam_policy; delete updates.allow_mobile_exam; }
        if (!lockedNow) {
          for (const field of changedSchedule) updates[field] = timings[field];
        }
        await updateContest(editingId, updates);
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
      if (newStatus === "DRAFT" && contest.status !== "DRAFT" && scheduleLocked(contest, readNow())) {
        setError("A started exam cannot be moved back to Draft.");
        return;
      }
      if (newStatus === "PUBLISHED" && (((contest.exam_policy?.ai_enforce || contest.exam_policy?.ai_mobile_enforce) && !contest.exam_policy?.ai_review) || (contest.exam_policy?.ai_review && contest.exam_policy?.ai_source==="cloud" && !cloudReady))) {
        setError("Check AI settings and configure the selected detector before publication.");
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

            <div className="space-y-2">
              <label htmlFor="schedule-zone" className="block text-sm font-medium">Contest time zone</label>
              <select id="schedule-zone" className="w-full rounded-lg border p-3" value={zone} disabled={timingLocked} onChange={e=>setZone(e.target.value)}>
                {[...new Set([zone,...zoneOptions()])].map(z=><option value={z} key={z}>{z}</option>)}
              </select>
              <p className="text-sm text-slate-600">Dates you enter use this time zone, not your laptop or phone. Changing the zone keeps the entered clock times and changes the actual schedule.</p>
              <p className="text-sm text-slate-600">Official server time: {now===null?"Synchronizing…":formatInZone(new Date(now).toISOString(),zone)}</p>
            </div>
            {timingLocked && (
              <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-800">
                {timingLockedMessage} Registration deadline, start time, end time and time zone are read-only. If server time is not available, wait for synchronization.
              </p>
            )}

            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Registration Deadline
                </label>
                <input
                  type="datetime-local"
                  disabled={timingLocked}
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
                  disabled={timingLocked}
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
                  disabled={timingLocked}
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
                  <option value="DRAFT" disabled={timingLocked && editedContest?.status !== "DRAFT"}>Draft</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
            </div>

            <fieldset className="border rounded p-4 space-y-2" disabled={editingId !== null && contests.find(c=>c.id===editingId)?.status !== "DRAFT"}>
              <legend className="font-bold">Exam security and question settings</legend>
              <label className="block rounded-lg border p-3"><input type="checkbox" checked={allowMobile} onChange={e=>{setAllowMobile(e.target.checked);if(!e.target.checked)setPolicy(p=>({...p,ai_mobile_enforce:false}));}}/> Allow mobile browser exam (Normal security only)<span className="block text-sm text-slate-600">Students can take the quiz on Android/iPhone using camera and browser checks. No native Guard or OS-level lockdown. Select before publication.</span></label>
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-700" role="status">{policy.ai_review?"AI flags are possible observations, not proof of cheating. Review-only is recommended until accuracy is validated.":"Camera-only mode: camera health checks are active; no AI detection."}</p>
              {([ ["clipboard_restrict","Restrict clipboard inside quiz"], ["screenshot_shortcuts","Detect screenshot shortcuts inside quiz"], ["shuffle","Enable shuffling"], ["MCQ","Shuffle MCQ questions"], ["options","Shuffle MCQ options"], ["TRUE_FALSE","Shuffle True/False"], ["SHORT","Shuffle short questions"], ["LONG","Shuffle long questions"] ] as const).map(([key,label])=><label key={key} className="block"><input type="checkbox" checked={policy[key]} onChange={e=>setPolicy(p=>({...p,[key]:e.target.checked}))}/> {label}</label>)}
              <section className="rounded-lg border p-4 space-y-3">
                <h3 className="font-semibold">AI camera detection</h3>
                <label className="block"><input type="checkbox" checked={policy.ai_review} onChange={e=>setPolicy(p=>({...p,ai_review:e.target.checked,ai_enforce:e.target.checked?p.ai_enforce:false,ai_mobile_enforce:e.target.checked?p.ai_mobile_enforce:false}))}/> Enable AI observation logs</label>
                <label className="block">Detector <select className="ml-2 rounded border p-2" disabled={!policy.ai_review} value={policy.ai_source} onChange={e=>setPolicy(p=>({...p,ai_source:e.target.value==="cloud"?"cloud":"browser"}))}><option value="browser">Browser AI (COCO-SSD)</option><option value="cloud" disabled={!cloudReady}>Cloud YOLO {cloudReady?"":"— not configured"}</option></select></label>
                <p className="text-xs text-slate-600">Browser AI processes video locally. Cloud AI sends sampled JPEG frames to the configured service. Neither mode records audio.</p>
                {([["mobile","Mobile phone"],["book","Books (not every type of notes)"],["multiple","Multiple persons"],["absence","Student absence"]] as const).map(([key,label])=><label key={key} className="block"><input type="checkbox" checked={policy[key]} disabled={!policy.ai_review} onChange={e=>setPolicy(p=>({...p,[key]:e.target.checked}))}/> {label}</label>)}
                <label className="block"><input type="checkbox" checked={policy.ai_enforce} disabled={!policy.ai_enforce && !policy.ai_review} onChange={e=>{if(!e.target.checked||window.confirm("AI may misclassify objects and people. Repeated signals can count towards the warning limit and auto-submit the exam. Enable only for validated desktop exams?"))setPolicy(p=>({...p,ai_enforce:e.target.checked}));}}/> Automatic AI warnings (desktop)</label>
                <label className="block"><input type="checkbox" checked={policy.ai_mobile_enforce} disabled={!policy.ai_mobile_enforce && (!policy.ai_review || !allowMobile)} onChange={e=>{if(!e.target.checked||window.confirm("Have you tested mobile camera detection with real devices, lighting and positioning? Repeated false detections can auto-submit an exam. Enable only for validated mobile exams."))setPolicy(p=>({...p,ai_mobile_enforce:e.target.checked}));}}/> Automatic AI warnings (mobile)</label>
                <p className="text-xs text-slate-600">Desktop and mobile are independent opt-ins. Repeated samples are required; continuous detections are deduplicated. Enabled warnings count towards the configured auto-submit limit. Leave both off for review-only.</p>
              </section>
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
                        Starts: {formatInZone(contest.start_time,contest.schedule_timezone || DEFAULT_ZONE)}
                      </p>
                      {scheduleLocked(contest, now) && (
                        <p className="mt-2 text-xs font-semibold text-amber-700">Schedule locked</p>
                      )}
                    </div>

                    {contest.allow_mobile_exam && <span className="text-sm">Mobile enabled</span>}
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
                      <option value="DRAFT" disabled={contest.status !== "DRAFT" && scheduleLocked(contest, now)}>Draft</option>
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
