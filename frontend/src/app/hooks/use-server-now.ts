"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {apiRequest} from "@/app/services/api";

// Estimate server time using a monotonic clock, never the device wall clock.
export function useServerNow(enabled: boolean) {
  const anchor = useRef<{server:number; tick:number} | null>(null);
  const [now,setNow] = useState<number | null>(null);
  const readNow = useCallback(() => {
    const a = anchor.current;
    if (!a || performance.now()-a.tick > 120000) return null;
    return a.server + performance.now()-a.tick;
  },[]);
  useEffect(() => {
    if (!enabled) { anchor.current=null; return; }
    let active=true, busy=false;
    const sync=async()=>{
      if (busy || !active) return;
      busy=true;
      const begin=performance.now();
      try {
        const response=await apiRequest<{server_time:string}>("/contests/clock/",{cache:"no-store"});
        const server=Date.parse(response.server_time);
        if (!Number.isFinite(server)) throw new Error("Invalid server time.");
        if(active){anchor.current={server,tick:(begin+performance.now())/2};setNow(readNow());}
      } catch { if(active) setNow(readNow()); }
      finally {busy=false;}
    };
    const tick=window.setInterval(()=>setNow(readNow()),1000);
    const interval=window.setInterval(()=>void sync(),30000);
    const visible=()=>{if(!document.hidden){anchor.current=null;setNow(null);void sync();}};
    void sync();
    document.addEventListener("visibilitychange",visible);
    window.addEventListener("pageshow",visible);
    return ()=>{active=false;anchor.current=null;window.clearInterval(tick);window.clearInterval(interval);document.removeEventListener("visibilitychange",visible);window.removeEventListener("pageshow",visible);};
  },[enabled,readNow]);
  return {now,readNow};
}
