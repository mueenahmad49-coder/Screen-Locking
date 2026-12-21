"use client";
import { useEffect, useState } from "react";
import { DEFAULT_ZONE, formatInZone } from "@/app/services/schedule-time";

export function ScheduleDate({value,zone}: {value:string;zone?:string}) {
  const official=zone || DEFAULT_ZONE;
  const [local,setLocal]=useState("");
  useEffect(()=>{const timer=window.setTimeout(()=>setLocal(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),0);return()=>window.clearTimeout(timer);},[]);
  return <span className="inline-block align-top"><time dateTime={value}>{formatInZone(value,official)} <span className="text-xs">({official})</span></time>{local && local!==official && <span className="block text-xs text-slate-600">Your local time: {formatInZone(value,local)} ({local})</span>}</span>;
}
