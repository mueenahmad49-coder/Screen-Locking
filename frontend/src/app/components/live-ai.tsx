"use client";
import { useEffect, useRef, useState } from "react";
import type { ObjectDetection } from "@tensorflow-models/coco-ssd";
import { apiRequest } from "@/app/services/api";
import { AI_LABELS, AITracker, frameAlerts, type AIFlags, type DetectionFrame, type TrackedIncident } from "@/app/services/ai-detection";

let modelPromise:Promise<ObjectDetection>|null=null;
function localModel(){
  if(!modelPromise)modelPromise=(async()=>{
    const tf=await import("@tensorflow/tfjs");
    const coco=await import("@tensorflow-models/coco-ssd");
    try {if(!await tf.setBackend("webgl"))throw new Error("WebGL unavailable");}
    catch {await tf.setBackend("cpu");}
    await tf.ready();
    return coco.load({base:"lite_mobilenet_v2"});
  })().catch(e=>{modelPromise=null;throw e;});
  return modelPromise;
}

type Props={stream:MediaStream|null;enabled:boolean;inline?:boolean;source:"browser"|"cloud";contestId:number;sessionToken:string;flags:AIFlags;tracker:AITracker;onObservation:(event:TrackedIncident)=>Promise<boolean>};
export default function LiveAI({stream,enabled,inline=false,source,contestId,sessionToken,flags,tracker,onObservation}:Props){
  const video=useRef<HTMLVideoElement>(null);
  const callback=useRef(onObservation);
  const flagRef=useRef(flags);
  useEffect(()=>{callback.current=onObservation;flagRef.current=flags;},[onObservation,flags]);
  const [status,setStatus]=useState("Waiting for quiz");
  const [counts,setCounts]=useState<DetectionFrame|null>(null);
  const [last,setLast]=useState("");
  useEffect(()=>{const node=video.current;if(node)node.srcObject=stream;return()=>{if(node)node.srcObject=null;};},[stream]);
  useEffect(()=>{
    if(!enabled||!stream)return;
    let stopped=false,timer:number|undefined,controller:AbortController|undefined;
    const canvas=document.createElement("canvas");
    tracker.interrupt();
    const run=async()=>{
      try{
        const node=video.current;
        if(!node || node.readyState<2 || !node.videoWidth || document.hidden || !stream.getVideoTracks().some(t=>t.readyState==="live"&&t.enabled&&!t.muted)){
          if(!stopped){tracker.interrupt();setStatus("Waiting for camera");setCounts(null);}
          return;
        }
        canvas.width=Math.min(640,node.videoWidth);
        canvas.height=Math.max(1,Math.round(node.videoHeight*canvas.width/node.videoWidth));
        const ctx=canvas.getContext("2d");
        if(!ctx)throw new Error("Camera canvas unavailable");
        ctx.drawImage(node,0,0,canvas.width,canvas.height);
        let frame:DetectionFrame;
        if(source==="browser"){
          const model=await localModel();
          if(stopped)return;
          const objects=await model.detect(canvas,30,0.40);
          const c={
            person_count:objects.filter(o=>o.class==="person"&&o.score>=0.45).length,
            phone_count:objects.filter(o=>o.class==="cell phone"&&o.score>=0.65).length,
            book_count:objects.filter(o=>o.class==="book"&&o.score>=0.65).length,
          };
          frame={...c,alerts:frameAlerts(c)};
        }else{
          const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.65));
          if(!blob||blob.size>300000)throw new Error("Frame unavailable");
          if(stopped)return;
          const body=new FormData();body.append("file",blob,"frame.jpg");
          controller=new AbortController();
          const timeout=window.setTimeout(()=>controller?.abort(),17000);
          try{frame=await apiRequest<DetectionFrame>(`/quizzes/contests/${contestId}/ai/detect/`,{method:"POST",body,headers:{"X-Quiz-Session":sessionToken},signal:controller.signal});}
          finally{window.clearTimeout(timeout);}
        }
        if(stopped||document.hidden)return;
        setCounts(frame);setStatus(source==="cloud"?"Cloud YOLO active":"Browser AI active");
        for(const incident of tracker.observe(frame,flagRef.current)){
          if(stopped||document.hidden)break;
          const acknowledged=await callback.current(incident);
          if(acknowledged){tracker.acknowledge(incident.kind);if(!stopped)setLast(AI_LABELS[incident.kind]);}
          if(!acknowledged && !stopped)setStatus("AI observation not saved — retrying");
        }
      }catch{
        if(!stopped){tracker.interrupt();setCounts(null);setStatus("AI unavailable — retrying; no AI warning issued");}
      }finally{
        if(!stopped)timer=window.setTimeout(()=>void run(),source==="cloud"?4000:3000);
      }
    };
    timer=window.setTimeout(()=>{setStatus("Starting AI…");void run();},0);
    return()=>{stopped=true;window.clearTimeout(timer);controller?.abort();tracker.interrupt();};
  },[enabled,stream,source,contestId,sessionToken,tracker]);
  return <section aria-label="AI camera monitoring" className={`rounded-xl border border-slate-200 bg-white p-3 shadow-lg text-xs text-slate-900 ${inline?"mb-4 w-full max-w-52":"fixed bottom-4 right-4 z-30 w-44 max-w-[45vw] sm:w-52"}`}>
    <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-slate-900">
      <video ref={video} autoPlay muted playsInline className="absolute inset-0 w-full h-full object-contain"/>
    </div>
    <p role="status" className="mt-2 font-semibold">{enabled?status:"AI waiting for active exam"}</p>
    {enabled&&counts&&<p className="mt-1">Persons: {counts.person_count} · Phones: {counts.phone_count} · Books: {counts.book_count}</p>}
    {last&&<p className="mt-1 text-amber-700">Last signal: {last}</p>}
    <p className="mt-1 text-slate-600">{source==="cloud"?"Sampled camera frames are processed by the configured YOLO service. No audio.":"Camera processing stays in this browser. Only detected event metadata is sent."}</p>
  </section>;
}
