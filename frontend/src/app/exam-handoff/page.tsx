"use client";
import {useEffect,useRef,useState} from "react";
import {apiRequest} from "@/app/services/api";
export default function ExamHandoffPage(){
 const started=useRef(false); const [error,setError]=useState("");
 useEffect(()=>{
  if(started.current)return; started.current=true;
  const match=/^#(\d+):([A-Za-z0-9_-]{43})$/.exec(location.hash);
  history.replaceState(null,"",location.pathname);
  if(!match){setError("Transfer ticket missing or expired. Finish any active exam, then return to the original browser and request a fresh transfer.");return;}
  const contest=Number(match[1]);
  void apiRequest("/auth/exam-handoff/redeem/",{method:"POST",body:JSON.stringify({contest,ticket:match[2]})},false).then(()=>{
   localStorage.setItem("contest-platform-auth-change",crypto.randomUUID());
   location.replace(`/contests?exam=${contest}`);
  }).catch(e=>setError(e instanceof Error?e.message:"Transfer failed."));
 },[]);
 return <main className="p-8"><h1>Secure exam session transfer</h1><p>{error||"Verifying your participant session..."}</p></main>;
}
