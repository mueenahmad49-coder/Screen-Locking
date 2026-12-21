"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/hooks/use-auth";
import { ScheduleDate } from "@/app/components/schedule-date";
import { useServerNow } from "@/app/hooks/use-server-now";
import { apiRequest } from "@/app/services/api";

type Registration = {schedule_timezone?:string;id:number; contest_id:number; title:string; registered_at:string; start_time:string; end_time:string; status:string};
type Submission = {id:number; contest_id:number; title:string; score:number; submitted_at:string; submission_type:string; grading_status?:string; total_marks:number; total_questions:number; attempted:number; percentage:number|null; categories:{question_type:string; total:number; obtained:number|null}[]};
type Violation = {id:number; contest_id:number; title:string; reason:string; time:string};
type Data = {registrations:Registration[]; submissions:Submission[]; violations:Violation[]};
type Answer = {attempted:boolean; order:number; question:number; question_text:string; selected_option_text:string|null; is_correct:boolean|null; marks:number; question_type:string; written_answer:string; awarded_marks:number|null; feedback:string};
type Mode = "profile" | "registrations" | "submissions" | "security";
const date = (value:string) => new Date(value).toLocaleString();
const panel = "rounded-xl bg-white p-5 shadow-sm";
export default function ParticipantPage({mode}:{mode:Mode}) {
  const {user, loading} = useAuth();
  const {now}=useServerNow(!loading && user?.role==="PARTICIPANT" && mode==="registrations");
  const [data,setData] = useState<Data|null>(null);
  const [error,setError] = useState("");
  const [reload,setReload] = useState(0);
  const [refreshing,setRefreshing] = useState(true);
  const [lastUpdated,setLastUpdated] = useState("");
  const [expanded,setExpanded] = useState<number|null>(null);
  const [answers,setAnswers] = useState<Answer[]|null>(null);
  const [answerError,setAnswerError] = useState("");
  useEffect(() => {
    if (loading || user?.role !== "PARTICIPANT" || mode === "profile") return;
    let cancelled = false;
    setRefreshing(true);
    apiRequest<Data>("/quizzes/participant/dashboard/", {cache:"no-store"}).then(value => {if(!cancelled){setData(value);setError("");setLastUpdated(new Date().toLocaleTimeString());}}).catch(err => {if(!cancelled)setError(err instanceof Error?err.message:"Unable to load data.");}).finally(()=>{if(!cancelled)setRefreshing(false);});
    return () => {cancelled=true;};
  },[loading,user?.id,user?.role,mode,reload]);
  useEffect(() => {
    if(expanded===null || user?.role!=="PARTICIPANT") return;
    let cancelled=false;
    apiRequest<Answer[]>(`/quizzes/participant/submissions/${expanded}/answers/`, {cache:"no-store"}).then(value=>{if(!cancelled)setAnswers(value);}).catch(err=>{if(!cancelled)setAnswerError(err instanceof Error?err.message:"Unable to load answers.");});
    return ()=>{cancelled=true;};
  },[expanded,user?.id,user?.role,reload]);
  useEffect(()=>{if(mode!=="submissions"||user?.role!=="PARTICIPANT")return;const timer=setInterval(()=>setReload(n=>n+1),30000);return ()=>clearInterval(timer);},[mode,user?.role]);
  if(loading) return <main className="p-8">Loading...</main>;
  if(!user || user.role!=="PARTICIPANT") return <main className="p-8">Participant access required. <Link className="text-blue-700 underline" href="/dashboard">Back to dashboard</Link></main>;
  const title = {profile:"My Profile",registrations:"My Registrations",submissions:"My Submissions & Results",security:"My Security History"}[mode];
  return <main className="min-h-screen bg-slate-100 p-6 text-slate-900"><div className="mx-auto max-w-5xl space-y-5">
    <Link href="/dashboard" className="text-blue-700 font-semibold">Back to Dashboard</Link>
    <h1 className="text-3xl font-bold">{title}</h1>
    {mode==="profile" ? <section className={panel}><dl className="grid gap-4 sm:grid-cols-2">{[["Account ID",user.id],["First name",user.first_name],["Last name",user.last_name],["Email",user.email],["Role",user.role],["Joined",date(user.date_joined)]].map(([label,value])=><div key={label}><dt className="text-sm text-slate-500">{label}</dt><dd className="font-semibold break-all">{value}</dd></div>)}</dl></section> : <>
    <div className="flex items-center gap-4">
      <button type="button" disabled={refreshing} className="rounded bg-blue-700 px-4 py-2 text-white hover:bg-blue-800 disabled:opacity-50" onClick={()=>{setRefreshing(true);setError("");setAnswerError("");setReload(n=>n+1);}}>
        {refreshing?"Refreshing...":"Refresh"}
      </button>
      <span role="status" className="text-sm text-slate-600">
        {refreshing?"Fetching latest records...":error?"Refresh failed":lastUpdated?"Last updated: "+lastUpdated:""}
      </span>
    </div>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!data && !error && <p>Loading records...</p>}
    {data && mode==="registrations" && <>{data.registrations.length===0 && <p>No registered contests yet.</p>}{data.registrations.map(r=><section key={r.id} className={panel}><h2 className="text-xl font-bold">{r.title}</h2><p>Status: {r.status!=="PUBLISHED"?r.status:now===null?"Checking time":now<Date.parse(r.start_time)?"Upcoming":now>=Date.parse(r.end_time)?"Ended":"Ongoing"}</p><p>Registered: {date(r.registered_at)}</p><p>Starts: <ScheduleDate value={r.start_time} zone={r.schedule_timezone}/></p><p>Ends: <ScheduleDate value={r.end_time} zone={r.schedule_timezone}/></p></section>)}<Link href="/contests" className="inline-block rounded bg-blue-700 px-4 py-2 text-white">Open Available Contests</Link></>}
    {data && mode==="submissions" && <>{data.submissions.length===0 && <p>No quiz submissions yet.</p>}{data.submissions.map(s=><section key={s.id} className={panel}><h2 className="text-xl font-bold">{s.title}</h2><p className="text-2xl font-bold text-blue-700">{s.grading_status==="PENDING"?"Objective score":"Final score"}: {s.score}{s.grading_status!=="PENDING"?` / ${s.total_marks}`:""}</p><p className="font-semibold">{s.grading_status==="PENDING"?"Awaiting teacher publication":"Final result"}</p>{s.percentage!==null&&<p>Percentage: {s.percentage}%</p>}<p>Attempted: {s.attempted} / {s.total_questions} | Unanswered: {s.total_questions-s.attempted}</p><table className="my-3 w-full text-left"><thead><tr><th>Category</th><th>Marks</th></tr></thead><tbody>{s.categories.map(c=><tr key={c.question_type} className="border-b"><td className="py-2">{({MCQ:"MCQs",TRUE_FALSE:"True / False",SHORT:"Short Questions",LONG:"Long Questions"} as Record<string,string>)[c.question_type]}</td><td>{c.obtained===null?"Pending publication":`${c.obtained} / ${c.total}`}</td></tr>)}</tbody></table><p>Submitted: {date(s.submitted_at)}</p><p>Type: {s.submission_type}</p>{s.grading_status==="GRADED" && <Link className="block text-blue-700 underline" href={`/appeals?submission=${s.id}`}>Request Review</Link>}<button className="mt-3 text-blue-700 underline" onClick={()=>{setAnswers(null);setAnswerError("");setExpanded(expanded===s.id?null:s.id);}}>{expanded===s.id?"Hide answers":"View answer breakdown"}</button>{expanded===s.id && <div className="mt-4 space-y-3">{answerError && <p className="text-red-700">{answerError}</p>}{!answers&&!answerError&&<p>Loading answers...</p>}{answers?.length===0&&<p>No answered questions recorded.</p>}{answers?.map(a=><div key={a.question} className="rounded border p-3"><p className="font-semibold">Q{a.order}. {a.question_text}</p><p className="whitespace-pre-wrap break-words">Your answer: {a.attempted?(a.written_answer || a.selected_option_text):"Not attempted"}</p>{!a.attempted?<p>Unanswered — 0 / {a.marks}</p>:a.question_type==="SHORT"||a.question_type==="LONG" ? <p>{a.awarded_marks===null?"Awaiting teacher publication":`Marks: ${a.awarded_marks} / ${a.marks}`}</p> : <p>{a.is_correct?"Correct":"Incorrect"} — Marks: {a.awarded_marks} / {a.marks}</p>}{a.feedback && <p>Feedback: {a.feedback}</p>}</div>)}</div>}</section>)}</>}
    {data && mode==="security" && <><p className="font-semibold">Total recorded violations: {data.violations.length}</p>{data.violations.length===0&&<p>No security violations recorded.</p>}{data.violations.map(v=><section key={v.id} className={panel}><h2 className="font-bold">{v.title}</h2><p className="text-red-700">{v.reason}</p><p className="text-sm text-slate-600">{date(v.time)}</p></section>)}</>}
    </>}
  </div></main>;
}
