"use client";
import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/hooks/use-auth";
import { apiRequest } from "@/app/services/api";

type Entry = { max_warnings?:number; contest_id:number; quiz:string; student_id:number; name:string; email:string; registered_at:string|null; session_status:string; violations:{id:number;reason:string;time:string}[]; submission_id:number|null; score:number|null; submitted_at:string|null; submission_type:string|null };
export default function MonitoringPage(){
 const {user,loading}=useAuth();
 const [rows,setRows]=useState<Entry[]>([]);
 const [mode,setMode]=useState("security");
 const [query,setQuery]=useState("");
 const [contest,setContest]=useState("");
 const [status,setStatus]=useState("");
 const [expanded,setExpanded]=useState<number[]>([]);
 const [error,setError]=useState("");
 const [ready,setReady]=useState(false);
 useEffect(()=>{const v=new URLSearchParams(window.location.search).get("view"); if(v==="registrations"||v==="submissions")setMode(v);},[]);
 useEffect(()=>{
  if(user?.role!=="ADMIN")return;
  let stopped=false,busy=false;
  async function refresh(){if(busy)return;busy=true;try{const data=await apiRequest<Entry[]>("/quizzes/admin/monitoring/");if(!stopped){setRows(data);setError("");setReady(true);}}catch(e){if(!stopped)setError(e instanceof Error?e.message:"Could not load monitoring data");}finally{busy=false;}}
  void refresh();const timer=setInterval(refresh,5000);return()=>{stopped=true;clearInterval(timer);};
 },[user?.role,user?.email]);
 if(loading)return <main className="p-8">Loading...</main>;
 if(user?.role!=="ADMIN")return <main className="p-8">Access denied. <Link href="/dashboard">Back</Link></main>;
 const filtered=rows.filter(r=>(!contest||String(r.contest_id)===contest)&&(!status||r.session_status===status)&&(mode!=="registrations"||r.registered_at!==null)&&(mode!=="submissions"||r.submission_id!==null)&&`${r.student_id} ${r.name} ${r.email} ${r.quiz} ${r.contest_id}`.toLowerCase().includes(query.toLowerCase()));
 const groups = new Map<number,Entry[]>();
 for(const r of filtered) groups.set(r.student_id,[...(groups.get(r.student_id)??[]),r]);
 const contests = Array.from(new Map(rows.map(r=>[r.contest_id,r.quiz])).entries());
 const date=(v:string|null)=>v?new Date(v).toLocaleString():"—";
 return <main className="min-h-screen bg-slate-100 p-6 text-slate-900"><div className="mx-auto max-w-7xl space-y-6">
 <Link href="/dashboard" className="text-blue-700">Back to Dashboard</Link><h1 className="text-3xl font-bold">Admin Quiz Monitoring</h1>
 <div className="grid gap-3 sm:grid-cols-4">{[["Student / quiz records",rows.length],["Violations",rows.reduce((n,r)=>n+r.violations.length,0)],["Auto submitted",rows.filter(r=>r.submission_type==="AUTOMATIC").length],["Active sessions",rows.filter(r=>r.session_status==="Active").length]].map(([label,value])=><div key={label} className="rounded-xl bg-white p-4 shadow-sm"><p>{label}</p><strong className="text-2xl">{value}</strong></div>)}</div>
 <div className="flex flex-wrap gap-3">{[["security","Security Logs"],["registrations","Registrations"],["submissions","Quiz Submissions"]].map(([v,label])=><button key={v} onClick={()=>setMode(v)} className={`rounded-lg px-4 py-2 ${mode===v?"bg-blue-700 text-white":"bg-white"}`}>{label}</button>)}</div>
 <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search student ID, email, name or quiz" className="w-full rounded-lg border bg-white p-3"/><div className="flex flex-wrap gap-3"><select aria-label="Contest" value={contest} onChange={e=>setContest(e.target.value)} className="border rounded p-2"><option value="">All contests</option>{contests.map(([id,name])=><option key={id} value={id}>{name} (#{id})</option>)}</select><select aria-label="Status" value={status} onChange={e=>setStatus(e.target.value)} className="border rounded p-2"><option value="">All statuses</option>{Array.from(new Set(rows.map(r=>r.session_status))).map(s=><option key={s}>{s}</option>)}</select></div><p className="text-sm text-slate-600">Refreshes every 5 seconds. Student ID is the internal account ID. Historical submission types may be unknown.</p>
 {error&&<p role="alert" className="text-red-700">{error} — displayed data may be stale.</p>}
 <div className="overflow-x-auto rounded-xl bg-white shadow-sm"><table className="w-full text-left text-sm"><thead className="bg-slate-200"><tr>{["Student ID","Name / Email","Quiz records","Violations","Action"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{Array.from(groups.entries()).sort((a,b)=>a[0]-b[0]).map(([id,entries])=><Fragment key={id}><tr className="border-b"><td className="p-3">{id}</td><td className="p-3">{entries[0].name}<br/>{entries[0].email}</td><td className="p-3">{entries.length}</td><td className="p-3">{entries.reduce((n,r)=>n+r.violations.length,0)}</td><td className="p-3"><button aria-expanded={expanded.includes(id)} className="text-blue-700" onClick={()=>setExpanded(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id])}>{expanded.includes(id)?"Hide history":"View history"}</button></td></tr>{expanded.includes(id)&&<tr><td colSpan={5} className="p-3 bg-slate-50"><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-200"><tr>{["Student ID","Name / Email","Quiz","Status","Warnings","Score","Submission","Violation history"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{entries.map(r=><tr key={`${r.contest_id}-${r.student_id}`} className="border-b align-top"><td className="p-3">{r.student_id}</td><td className="p-3">{r.name}<br/>{r.email}</td><td className="p-3">{r.quiz} (#{r.contest_id})</td><td className="p-3">{r.session_status}{mode==="registrations"&&<p>{date(r.registered_at)}</p>}</td><td className="p-3">{r.violations.length}/{r.max_warnings ?? "?"}</td><td className="p-3">{r.score??"—"}</td><td className="p-3">{r.submission_type??"—"}<br/>{date(r.submitted_at)}</td><td className="p-3">{r.violations.length?<details><summary className="cursor-pointer text-blue-700">View logs</summary>{r.violations.map(v=><div key={v.id} className="my-2 border-b pb-2">{v.reason}<br/>{date(v.time)}</div>)}</details>:"None"}</td></tr>)}</tbody></table></div></td></tr>}</Fragment>)}</tbody></table>{!filtered.length&&<p className="p-5">{ready?"No matching records.":"Loading records..."}</p>}</div></div></main>;
}
