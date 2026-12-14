"use client";
import { useState } from "react";
import { apiRequest } from "../services/api";
type Option = {option_text: string; is_correct: boolean; order: number};
type Kind = "MCQ" | "TRUE_FALSE" | "SHORT" | "LONG";
type Question = {question_type: Kind; model_answer: string; marking_guidelines: string; question_text: string; marks: number; options: Option[]};
export default function PdfQuestionImport({contestId, onSaved}: {contestId: number; onSaved: () => Promise<void>}) {
  const [file, setFile] = useState<File | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [approved, setApproved] = useState(false);
  const [mode,setMode] = useState<"import"|"topic"|"document">("import");
  const [topic,setTopic] = useState("");
  const [difficulty,setDifficulty] = useState("Medium");
  const kinds: Kind[] = ["MCQ","TRUE_FALSE","SHORT","LONG"];
  const [counts,setCounts] = useState<Record<Kind,number>>({MCQ:3,TRUE_FALSE:2,SHORT:1,LONG:1});
  const [marks,setMarks] = useState<Record<Kind,number>>({MCQ:2,TRUE_FALSE:1,SHORT:5,LONG:10});
  async function generate() {
    setBusy(true); setMessage(""); setQuestions([]); setApproved(false);
    try {
      const body = new FormData();
      body.append("config",JSON.stringify({counts,marks,difficulty}));
      if(mode==="document" && file) body.append("file",file); else body.append("topic",topic);
      const result=await apiRequest<{questions:Question[]; missing?: Record<Kind, number>}>(`/quizzes/admin/contests/${contestId}/questions/generate/`,{method:"POST",body});
      setQuestions(result.questions.map(q=>({...q,options:q.options.map((o,i)=>({...o,order:i+1}))})));
      setMessage(result.questions.length < kinds.reduce((s,k)=>s+counts[k],0) ? `Generated ${result.questions.length} of ${kinds.reduce((s,k)=>s+counts[k],0)} requested questions. Some could not be generated. Review before saving this partial paper.` : "AI questions generated. Verify all answers and marking guidelines before saving.");
    } catch(e) {setMessage(e instanceof Error?e.message:"Generation failed");}
    finally {setBusy(false);}
  }
  function edit(i: number, fn: (q: Question) => Question) {
    setApproved(false);
    setQuestions(old => old.map((q, j) => j === i ? fn(q) : q));
  }
  async function preview() {
    if (!file) return;
    setBusy(true); setMessage(""); setQuestions([]); setApproved(false);
    try {
      const body = new FormData(); body.append("file", file);
      const result = await apiRequest<{questions: Question[]; total_detected: number; counts: Record<Kind, number>; skipped: Record<string, number>}>("/quizzes/admin/questions/pdf-preview/", {method: "POST", body});
      setQuestions(result.questions);
      setMessage(`Detected ${result.total_detected}; extracted ${result.questions.length}: ${result.counts.MCQ} MCQs, ${result.counts.TRUE_FALSE} True/False, ${result.counts.SHORT} short, ${result.counts.LONG} long. Unrecognized: ${result.skipped.unrecognized}. Review all questions.`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Extraction failed"); }
    finally { setBusy(false); }
  }
  const valid = questions.length > 0 && questions.every(q => q.question_text.trim() && q.question_text.length <= 10000 && Number.isInteger(q.marks) && q.marks >= 1 && q.marks <= 1000 && (q.question_type === "SHORT" || q.question_type === "LONG" ? q.options.length === 0 : q.options.length >= 2 && q.options.length <= 8 && q.options.every(o => o.option_text.trim() && o.option_text.length <= 500) && q.options.filter(o => o.is_correct).length === 1));
  async function save() {
    if (!valid || !approved || busy) return;
    setBusy(true); setMessage("");
    try {
      const result = await apiRequest<{count: number}>(`/quizzes/admin/contests/${contestId}/questions/import/`, {method: "POST", body: JSON.stringify({questions})});
      setQuestions([]); setApproved(false); setMessage(`Saved ${result.count} questions.`);
      try { await onSaved(); } catch { setMessage(`Saved ${result.count} questions. Refresh the page to see them.`); }
    } catch (e) { setMessage(e instanceof Error ? e.message : "Import failed"); }
    finally { setBusy(false); }
  }
  return <section className="mb-8 rounded-xl bg-white p-6 shadow text-gray-900">
    <h2 className="mb-4 text-xl font-semibold">Import or Generate Question Paper</h2>
    <p className="mb-3 text-sm text-gray-600">PDF, Word (DOCX), PowerPoint (PPTX), TXT. Numbered questions and lettered options. Draft contests only. Maximum 20 MB.</p>
    <fieldset disabled={busy} className="space-y-3">
      <label className="block">Source <select className="border rounded p-2" value={mode} onChange={e=>{setMode(e.target.value as typeof mode);setQuestions([]);setApproved(false);setFile(null);setMessage("");}}><option value="import">Import existing questions</option><option value="topic">AI from topic</option><option value="document">AI from document</option></select></label>
      {mode==="topic" ? <textarea className="w-full border rounded p-2" placeholder="Enter topic" maxLength={1000} value={topic} onChange={e=>setTopic(e.target.value)}/> : <input key={mode} type="file" accept=".pdf,.docx,.pptx,.txt" onChange={e => {setFile(e.target.files?.[0] ?? null); setQuestions([]); setApproved(false);}} />}
      {mode!=="import" && <div className="space-y-2"><p>Online AI: source text is sent to Google Gemini. Do not upload confidential material.</p><label>Difficulty <select value={difficulty} onChange={e=>setDifficulty(e.target.value)}>{["Easy","Medium","Hard"].map(d=><option key={d}>{d}</option>)}</select></label>{kinds.map(k=><div key={k} className="flex gap-3 items-center"><span>{k}</span><label>Count <input className="border w-20" type="number" min={0} max={50} value={counts[k]} onChange={e=>setCounts(o=>({...o,[k]:Number(e.target.value)}))}/></label><label>Marks <input className="border w-20" type="number" min={1} max={1000} disabled={counts[k]===0} value={marks[k]} onChange={e=>setMarks(o=>({...o,[k]:Number(e.target.value)}))}/></label></div>)}<p>Total: {kinds.reduce((s,k)=>s+counts[k],0)} questions / {kinds.reduce((s,k)=>s+counts[k]*marks[k],0)} marks (max 50 questions per request)</p><button type="button" className="rounded bg-blue-600 text-white p-2 disabled:opacity-50" disabled={busy || (mode==="topic"?!topic.trim():!file) || kinds.reduce((s,k)=>s+counts[k],0)<1 || kinds.reduce((s,k)=>s+counts[k],0)>50} onClick={generate}>Generate with AI</button></div>}
      {mode==="import" && <button type="button" disabled={!file || busy} onClick={preview} className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">Extract &amp; Preview</button>}
      <p role="status">{busy ? "Processing... Large AI papers may take several minutes. Keep this page open." : message}</p>
      {questions.map((q,i) => <div key={i} className="space-y-2 rounded border p-4">
        <div className="flex justify-between"><strong>Question {i+1}</strong><button type="button" onClick={() => {setQuestions(old => old.filter((_,j)=>j!==i)); setApproved(false);}}>Remove</button></div>
        <textarea aria-label="Question text" className="w-full rounded border p-2" value={q.question_text} onChange={e=>edit(i,q=>({...q,question_text:e.target.value}))}/>
        <label>Marks <input type="number" min={1} max={1000} className="w-20 rounded border p-1" value={q.marks} onChange={e=>edit(i,q=>({...q,marks:Number(e.target.value)}))}/></label>
        <label className="block">Question type <select className="rounded border p-2" value={q.question_type} onChange={e=>{const kind=e.target.value as Kind; edit(i,q=>({...q,question_type:kind,options:kind==="TRUE_FALSE"?[{option_text:"True",is_correct:false,order:1},{option_text:"False",is_correct:false,order:2}]:kind==="MCQ"?Array.from({length:4},(_,j)=>({option_text:"",is_correct:false,order:j+1})):[]}));}}><option value="MCQ">MCQ</option><option value="TRUE_FALSE">True / False</option><option value="SHORT">Short</option><option value="LONG">Long</option></select></label>
        {(q.question_type === "SHORT" || q.question_type === "LONG") ? <><label className="block">Model answer (optional)<textarea className="w-full rounded border p-2" value={q.model_answer} onChange={e=>edit(i,q=>({...q,model_answer:e.target.value}))}/></label><label className="block">Marking guidelines<textarea className="w-full rounded border p-2" value={q.marking_guidelines} onChange={e=>edit(i,q=>({...q,marking_guidelines:e.target.value}))}/></label></> : <>
        {q.options.map((o,j)=><div key={j} className="flex gap-2 items-center">
          <input type="radio" aria-label={`Correct option ${j+1}`} name={`pdf-correct-${i}`} checked={o.is_correct} onChange={()=>edit(i,q=>({...q,options:q.options.map((o,k)=>({...o,is_correct:k===j}))}))}/>
          <input aria-label={`Option ${j+1}`} readOnly={q.question_type==="TRUE_FALSE"} className="flex-1 rounded border p-2" value={o.option_text} onChange={e=>edit(i,q=>({...q,options:q.options.map((o,k)=>k===j?{...o,option_text:e.target.value}:o)}))}/>
          {q.question_type==="MCQ" && <button type="button" onClick={()=>edit(i,q=>({...q,options:q.options.filter((_,k)=>k!==j)}))}>Remove</button>}
        </div>)}
        {q.question_type==="MCQ" && <button type="button" disabled={q.options.length>=8} onClick={()=>edit(i,q=>({...q,options:[...q.options,{option_text:"",is_correct:false,order:q.options.length+1}]}))}>+ Add option</button>}
        {q.options.filter(o=>o.is_correct).length!==1 && <p className="text-amber-700">Select the correct answer manually.</p>}</>}
      </div>)}
      {questions.length>0 && <><label className="flex gap-2"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> I reviewed all questions and correct answers.</label><button type="button" disabled={!valid || !approved || busy} onClick={save} className="rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50">Save {questions.length} Questions</button></>}
    </fieldset>
  </section>;
}
