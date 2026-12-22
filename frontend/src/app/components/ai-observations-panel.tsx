"use client";
import {useEffect,useState} from "react";
import {apiRequest} from "@/app/services/api";
import {AI_LABELS,type AIKind} from "@/app/services/ai-detection";
type Event={id:number;student_id:number;email:string;contest_id:number;quiz:string;kind:AIKind;source:"browser"|"cloud";time:string;mobile_mode?:boolean|null;warning:boolean};
export default function AIObservationsPanel(){
  const [query,setQuery]=useState("");
  const [rows,setRows]=useState<Event[]>([]);
  const [error,setError]=useState("");
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let stopped=false,busy=false;
    const refresh=async()=>{if(busy)return;busy=true;try{const data=await apiRequest<Event[]>("/quizzes/admin/ai-observations/?q="+encodeURIComponent(query));if(!stopped){setRows(data);setError("");setReady(true);}}catch(e){if(!stopped)setError(e instanceof Error?e.message:"Could not load AI observations");}finally{busy=false;}};
    const first=setTimeout(refresh,300);
    const timer=setInterval(refresh,5000);
    return()=>{stopped=true;clearTimeout(first);clearInterval(timer);};
  },[query]);
  return <section className="space-y-4">
    <h2 className="text-xl font-semibold">AI camera observations</h2>
    <p className="text-sm text-slate-600">Latest 200 signals · refresh every 5 seconds. These are possible detections, not confirmed misconduct. No camera images are stored in this log.</p>
    <input aria-label="Search AI observations" placeholder="Search student email or quiz" className="w-full rounded-lg border bg-white p-3" value={query} onChange={e=>setQuery(e.target.value)}/>
    {error&&<p role="alert" className="text-red-700">{error} — displayed data may be stale.</p>}
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full text-left text-sm"><thead className="bg-slate-100"><tr>{["Student","Contest","Device mode","Detection","Detector","Time","Outcome"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.id} className="border-t"><td className="p-3">{row.email}<span className="block text-xs">#{row.student_id}</span></td><td className="p-3">{row.quiz} (#{row.contest_id})</td><td className="p-3">{row.mobile_mode===true?"Mobile":row.mobile_mode===false?"Desktop":"Unknown"}</td><td className="p-3">{AI_LABELS[row.kind]??row.kind}</td><td className="p-3">{row.source==="cloud"?"Cloud YOLO":"Browser AI"}</td><td className="p-3 whitespace-nowrap">{new Date(row.time).toLocaleString()}</td><td className="p-3">{row.warning?<span className="pc-count-pill pc-count-warn">Warning recorded</span>:"Observation only"}</td></tr>)}</tbody></table>
      {!rows.length&&<p className="p-5">{ready?"No matching AI observations.":"Loading AI observations…"}</p>}
    </div>
  </section>;
}
