"use client";
import {useEffect, useRef, useState} from "react";
type Detection = {object:string; confidence:number; bbox:number[]};
type Result = {person_count:number; phone_count:number; book_count:number; detections:Detection[]; alerts:string[]; processing_ms:number};
export default function LiveAI({stream, enabled, onViolation, onBlocked}:{stream:MediaStream|null; enabled:boolean; onViolation:(reason:string)=>void; onBlocked:(blocked:boolean)=>void}) {
  const callbacks = useRef({onViolation,onBlocked});
  useEffect(()=>{callbacks.current={onViolation,onBlocked};},[onViolation,onBlocked]);
  const video = useRef<HTMLVideoElement>(null);
  const [result,setResult] = useState<Result|null>(null);
  const [size,setSize] = useState({w:640,h:480});
  const [status,setStatus] = useState("Waiting for AI");
  const [alerts,setAlerts] = useState<string[]>([]);
  useEffect(()=>{const v=video.current; if(v) v.srcObject=stream; return ()=>{if(v) v.srcObject=null;};},[stream]);
  useEffect(()=>{
    if(!enabled || !stream) return;
    callbacks.current.onBlocked(true);
    let stopped=false;
    let timer:number;
    let controller:AbortController|undefined;
    const counts:Record<string,number>={};
    const canvas=document.createElement("canvas");
    async function detect(){
      try {
        const v=video.current;
        if(!v || v.readyState<2 || !v.videoWidth || document.hidden || !stream?.getVideoTracks().some(t=>t.readyState==="live" && t.enabled && !t.muted)) {callbacks.current.onBlocked(true);return;}
        const w=Math.min(640,v.videoWidth), h=Math.round(v.videoHeight*w/v.videoWidth);
        canvas.width=w; canvas.height=h;
        const ctx=canvas.getContext("2d"); if(!ctx) return;
        ctx.drawImage(v,0,0,w,h);
        const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.8));
        if(stopped || !blob) return;
        const url=process.env.NEXT_PUBLIC_AI_API_URL;
        if(!url) throw new Error("AI URL missing");
        const data=new FormData(); data.append("file",blob,"frame.jpg");
        controller=new AbortController();
        const timeout=window.setTimeout(()=>controller?.abort(),20000);
        let r:Result;
        try {const response=await fetch(`${url}/detect`,{method:"POST",body:data,signal:controller.signal}); if(!response.ok) throw new Error("AI request failed"); r=await response.json();} finally {window.clearTimeout(timeout);}
        if(stopped) return;
        setResult(r); setSize({w,h}); setStatus("AI connected");
        for(const key of Object.keys(counts)) if(!r.alerts.includes(key)) counts[key]=0;
        for(const key of r.alerts) counts[key]=(counts[key]||0)+1;
        const confirmed = r.alerts.filter(key=>counts[key]>=3);
        setAlerts(confirmed);
        callbacks.current.onBlocked(r.alerts.includes("NO_PERSON"));
        if(confirmed.includes("NO_PERSON")) callbacks.current.onViolation("AI: NO_PERSON");
        else if(!r.alerts.includes("NO_PERSON")) {
          const reason = ["MULTIPLE_PERSONS","MOBILE_PHONE","BOOK_DETECTED"].find(key=>confirmed.includes(key));
          if(reason) callbacks.current.onViolation(`AI: ${reason}`);
        }
      } catch {if(!stopped){callbacks.current.onBlocked(true);setStatus("AI unavailable — retrying");setResult(null);setAlerts([]);for(const key of Object.keys(counts)) counts[key]=0;}}
      finally {if(!stopped) timer=window.setTimeout(()=>void detect(),2000);}
    }
    void detect();
    return ()=>{stopped=true;window.clearTimeout(timer);controller?.abort();};
  },[enabled,stream]);
  return <section className="fixed bottom-4 right-4 z-50 w-52 rounded-xl border bg-white p-3 shadow-xl text-xs text-slate-900">
    <div className="relative bg-black rounded overflow-hidden" style={{aspectRatio:`${size.w}/${size.h}`}}>
      <video ref={video} autoPlay muted playsInline className="absolute inset-0 w-full h-full object-fill"/>
      {enabled && result && <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${size.w} ${size.h}`}>
        {result.detections.map((d,i)=><g key={i}><rect x={d.bbox[0]} y={d.bbox[1]} width={d.bbox[2]-d.bbox[0]} height={d.bbox[3]-d.bbox[1]} fill="none" stroke={d.object==="person"?"lime":"orange"} strokeWidth="2"/><text x={d.bbox[0]} y={Math.max(12,d.bbox[1]-3)} fill="white" stroke="black" strokeWidth="0.5" fontSize="14">{d.object} {Math.round(d.confidence*100)}%</text></g>)}
      </svg>}
    </div>
    <p className="mt-2 font-semibold">{enabled?status:"AI paused"}</p>
    {enabled && result && <p>Persons: {result.person_count} | Phones: {result.phone_count} | Books: {result.book_count}</p>}
    {enabled && alerts.map(a=><p key={a} className="text-amber-700 font-semibold">Review: {a.replaceAll("_"," ")}</p>)}
    <p className="text-slate-500">Local analysis • No recording</p>
  </section>;
}
