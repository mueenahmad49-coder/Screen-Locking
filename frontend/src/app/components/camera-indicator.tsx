"use client";

import { useEffect, useRef } from "react";

export default function CameraIndicator({ stream, inline=false }: { stream: MediaStream | null; inline?:boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    node.srcObject = stream;
    return () => { node.srcObject = null; };
  }, [stream]);

  // Parent only displays this component after its camera health checks succeed.
  const active = !!stream?.getVideoTracks().some(
    track => track.readyState === "live" && track.enabled && !track.muted
  );

  return <section aria-label="Camera status" className={`rounded-xl border border-slate-200 bg-white p-3 shadow-lg text-xs text-slate-900 ${inline?"mb-4 w-full max-w-52":"fixed bottom-4 right-4 z-30 w-44 max-w-[45vw] sm:w-52"}`}>
    <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-slate-900">
      <video ref={video} autoPlay muted playsInline className="absolute inset-0 h-full w-full object-contain" />
    </div>
    <p role="status" className={`mt-2 flex items-center gap-2 font-semibold ${active ? "text-green-700" : "text-amber-700"}`}>
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${active ? "bg-green-600" : "bg-amber-500"}`}/>
      {active ? "Camera active" : "Camera unavailable"}
    </p>
    <p className="mt-1 font-medium text-amber-700">AI detection not enabled</p>
    <p className="mt-1 leading-relaxed text-slate-600">Local preview and camera health checks only. No video uploaded or recorded.</p>
  </section>;
}
