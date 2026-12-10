"use client";
import { useState } from "react";
import { apiRequest } from "../services/api";
type Option = {option_text: string; is_correct: boolean; order: number};
type Question = {question_text: string; marks: number; options: Option[]};
export default function PdfQuestionImport({contestId, onSaved}: {contestId: number; onSaved: () => Promise<void>}) {
  const [file, setFile] = useState<File | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [approved, setApproved] = useState(false);
  function edit(i: number, fn: (q: Question) => Question) {
    setApproved(false);
    setQuestions(old => old.map((q, j) => j === i ? fn(q) : q));
  }
  async function preview() {
    if (!file) return;
    setBusy(true); setMessage(""); setQuestions([]); setApproved(false);
    try {
      const body = new FormData(); body.append("file", file);
      const result = await apiRequest<{questions: Question[]; total_detected: number; skipped: Record<string, number>}>("/quizzes/admin/questions/pdf-preview/", {method: "POST", body});
      setQuestions(result.questions);
      setMessage(`Detected ${result.total_detected} questions; extracted ${result.questions.length} MCQs. Skipped: ${result.skipped.short} short, ${result.skipped.long} long, ${result.skipped.subjective} other subjective, ${result.skipped.unrecognized} unrecognized. Review every question and answer.`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Extraction failed"); }
    finally { setBusy(false); }
  }
  const valid = questions.length > 0 && questions.every(q => q.question_text.trim() && Number.isInteger(q.marks) && q.marks >= 1 && q.marks <= 1000 && q.options.length >= 2 && q.options.length <= 8 && q.options.every(o => o.option_text.trim() && o.option_text.length <= 500) && q.options.filter(o => o.is_correct).length === 1);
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
    <h2 className="mb-4 text-xl font-semibold">Import Question Paper (PDF)</h2>
    <p className="mb-3 text-sm text-gray-600">Text-based PDFs, numbered questions and lettered options. Draft contests only. Maximum 5 MB.</p>
    <fieldset disabled={busy} className="space-y-3">
      <input type="file" accept="application/pdf,.pdf" onChange={e => {setFile(e.target.files?.[0] ?? null); setQuestions([]); setApproved(false);}} />
      <button type="button" disabled={!file || busy} onClick={preview} className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">Extract &amp; Preview</button>
      <p role="status">{busy ? "Processing..." : message}</p>
      {questions.map((q,i) => <div key={i} className="space-y-2 rounded border p-4">
        <div className="flex justify-between"><strong>Question {i+1}</strong><button type="button" onClick={() => {setQuestions(old => old.filter((_,j)=>j!==i)); setApproved(false);}}>Remove</button></div>
        <textarea aria-label="Question text" className="w-full rounded border p-2" value={q.question_text} onChange={e=>edit(i,q=>({...q,question_text:e.target.value}))}/>
        <label>Marks <input type="number" min={1} max={1000} className="w-20 rounded border p-1" value={q.marks} onChange={e=>edit(i,q=>({...q,marks:Number(e.target.value)}))}/></label>
        {q.options.map((o,j)=><div key={j} className="flex gap-2 items-center">
          <input type="radio" aria-label={`Correct option ${j+1}`} name={`pdf-correct-${i}`} checked={o.is_correct} onChange={()=>edit(i,q=>({...q,options:q.options.map((o,k)=>({...o,is_correct:k===j}))}))}/>
          <input aria-label={`Option ${j+1}`} className="flex-1 rounded border p-2" value={o.option_text} onChange={e=>edit(i,q=>({...q,options:q.options.map((o,k)=>k===j?{...o,option_text:e.target.value}:o)}))}/>
          <button type="button" onClick={()=>edit(i,q=>({...q,options:q.options.filter((_,k)=>k!==j)}))}>Remove</button>
        </div>)}
        <button type="button" disabled={q.options.length>=8} onClick={()=>edit(i,q=>({...q,options:[...q.options,{option_text:"",is_correct:false,order:q.options.length+1}]}))}>+ Add option</button>
        {q.options.filter(o=>o.is_correct).length!==1 && <p className="text-amber-700">Select the correct answer manually.</p>}
      </div>)}
      {questions.length>0 && <><label className="flex gap-2"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> I reviewed all questions and correct answers.</label><button type="button" disabled={!valid || !approved || busy} onClick={save} className="rounded bg-green-700 px-4 py-2 text-white disabled:opacity-50">Save {questions.length} Questions</button></>}
    </fieldset>
  </section>;
}
