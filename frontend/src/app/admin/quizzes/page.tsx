"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiRequest } from "@/app/services/api";
import PdfQuestionImport from "@/app/components/pdf-question-import";
import { useAuth } from "@/app/hooks/use-auth";
import { getContests } from "@/app/services/contests";
import {
  createQuizQuestion,
  updateQuizQuestion,
  deleteQuizQuestions,
  getAdminQuestions,
} from "../../services/quizzes";
import type { Contest } from "@/app/types/contests";
import type { QuizQuestion } from "@/app/types/quiz";

export default function AdminQuizzesPage() {
  const { user, loading: authLoading } = useAuth();

  const [contests, setContests] = useState<Contest[]>([]);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [selectedContest, setSelectedContest] = useState("");

  const [editing, setEditing] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const editable = contests.find(c=>c.id===Number(selectedContest))?.status === "DRAFT";
  const [kind, setKind] = useState<"MCQ" | "TRUE_FALSE" | "SHORT" | "LONG">("MCQ");
  const [modelAnswer, setModelAnswer] = useState("");
  const [guidelines, setGuidelines] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [marks, setMarks] = useState("2");
  const [rubricDirty, setRubricDirty] = useState(false);
  const [rubricMessage, setRubricMessage] = useState("");
  const [rubricRetry, setRubricRetry] = useState(0);
  useEffect(() => {
    if (!rubricDirty || !editable || (kind !== "SHORT" && kind !== "LONG") || !questionText.trim() || !Number.isInteger(Number(marks)) || Number(marks)<1 || Number(marks)>1000) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setRubricMessage("Updating marking guidelines with AI...");
      try {
        const result = await apiRequest<{guidelines:string}>("/quizzes/admin/rubric/", {method:"POST",signal:controller.signal,body:JSON.stringify({question:questionText,reference:modelAnswer,previous:guidelines,kind,marks:Number(marks)})});
        if (active) {setGuidelines(result.guidelines);setRubricDirty(false);setRubricMessage("Guidelines updated. Review before saving.");}
      } catch (e) {if(active)setRubricMessage("Update failed. Original guidelines preserved. Retry before saving.");}
    }, 700);
    return () => {active=false;clearTimeout(timer);controller.abort();};
  }, [rubricDirty, editable, kind, questionText, marks, modelAnswer, guidelines, rubricRetry, selectedContest, editing]);
  const [order, setOrder] = useState("1");

  const [options, setOptions] = useState([
    { option_text: "", is_correct: true, order: 1 },
    { option_text: "", is_correct: false, order: 2 },
    { option_text: "", is_correct: false, order: 3 },
    { option_text: "", is_correct: false, order: 4 },
  ]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadData = useCallback(async () => {
    try {
      setError("");

      const [contestData, questionData] = await Promise.all([
        getContests(),
        getAdminQuestions(),
      ]);

      setContests(contestData);
      setQuestions(questionData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load quiz data."
      );
    } finally {
      setLoading(false);
    }
  }, []);
useEffect(() => {
  if (!authLoading && user?.role === "ADMIN") {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
  }
}, [authLoading, user, loadData]);

  const handleOptionChange = (
    index: number,
    value: string
  ) => {
    setOptions((current) =>
      current.map((option, i) =>
        i === index ? { ...option, option_text: value } : option
      )
    );
  };

  const handleCorrectOption = (index: number) => {
    setOptions((current) =>
      current.map((option, i) => ({
        ...option,
        is_correct: i === index,
      }))
    );
  };

  const resetForm = () => {
    setRubricDirty(false); setRubricMessage("");
    setEditing(null);
    setQuestionText("");
    setKind("MCQ"); setModelAnswer(""); setGuidelines("");
    setMarks("2");
    setOrder(String(Math.max(0,...questions.filter(q=>q.contest===Number(selectedContest)).map(q=>q.order))+1));

    setOptions([
      { option_text: "", is_correct: true, order: 1 },
      { option_text: "", is_correct: false, order: 2 },
      { option_text: "", is_correct: false, order: 3 },
      { option_text: "", is_correct: false, order: 4 },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if(rubricDirty && (kind==="SHORT" || kind==="LONG")){setError("Update marking guidelines before saving.");return;}

    setError("");
    setSuccess("");

    if (!editable) { setError("Only draft contests can be changed."); return; }
    if (!selectedContest) {
      setError("Please select a contest.");
      return;
    }

    if (!questionText.trim()) {
      setError("Please enter a question.");
      return;
    }

    if ((kind === "MCQ" || kind === "TRUE_FALSE") && options.some((option) => !option.option_text.trim())) {
      setError("Please fill in all options.");
      return;
    }

    if ((kind === "MCQ" || kind === "TRUE_FALSE") && !options.some((option) => option.is_correct)) {
      setError("Please select the correct answer.");
      return;
    }

    if (Number(marks) <= 0 || Number(order) <= 0) {
      setError("Marks and question order must be greater than zero.");
      return;
    }

    setSaving(true);

    try {
      const data = {
        contest: Number(selectedContest),
        question_text: questionText.trim(),
        question_type: kind,
        model_answer: modelAnswer,
        marking_guidelines: guidelines,
        marks: Number(marks),
        order: Number(order),
        options: options.map((option) => ({
          ...option,
          option_text: option.option_text.trim(),
        })),
      };
      if (editing !== null) await updateQuizQuestion(editing,data); else await createQuizQuestion(data);
      setSuccess(editing !== null ? "Question updated successfully." : "Question added successfully.");
      resetForm();

      const updatedQuestions = await getAdminQuestions();
      setQuestions(updatedQuestions);
      setOrder(String(Math.max(0,...updatedQuestions.filter(q=>q.contest===Number(selectedContest)).map(q=>q.order))+1));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to add question."
      );
    } finally {
      setSaving(false);
    }
  };

  function editQuestion(q: QuizQuestion) {
    setRubricDirty(false); setRubricMessage("");
    setEditing(q.id); setKind(q.question_type ?? "MCQ"); setQuestionText(q.question_text);
    setMarks(String(q.marks)); setOrder(String(q.order)); setModelAnswer(q.model_answer ?? ""); setGuidelines(q.marking_guidelines ?? "");
    setOptions(q.options.map(o=>({option_text:o.option_text,is_correct:!!o.is_correct,order:o.order})));
    setError(""); setSuccess(""); document.getElementById("question-editor")?.scrollIntoView({behavior:"smooth"});
  }
  async function removeQuestions(ids: number[]) {
    if (!editable || saving || !ids.length || !window.confirm(`Delete ${ids.length} question(s)? This cannot be undone.`)) return;
    setSaving(true); setError(""); setSuccess("");
    try { await deleteQuizQuestions(Number(selectedContest),ids); setSelected([]); resetForm(); await loadData(); setSuccess("Questions deleted."); }
    catch(e) { setError(e instanceof Error ? e.message : "Delete failed."); }
    finally { setSaving(false); }
  }

  if (authLoading || loading) {
    return <div className="p-8">Loading...</div>;
  }

  if (!user || user.role !== "ADMIN") {
    return (
      <div className="p-8">
        <p className="text-red-600">You are not authorized to access this page.</p>
        <Link href="/dashboard" className="mt-4 inline-block text-blue-600">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const contestQuestions = questions.filter(
    (question) => question.contest === Number(selectedContest)
  );

  return (
    <main className="min-h-screen bg-gray-50 p-6">
      <div className="mx-auto max-w-5xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">
              Quiz Management
            </h1>
            <p className="mt-2 text-gray-600">
              Create and manage contest quiz questions.
            </p>
          </div>

          <Link
            href="/dashboard"
            className="rounded-lg border border-gray-300 px-4 py-2 hover:bg-gray-100"
          >
            Dashboard
          </Link>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-red-100 p-3 text-red-700">
            {error}
          </div>
        )}

        {success && (
          <div className="mb-4 rounded-lg bg-green-100 p-3 text-green-700">
            {success}
          </div>
        )}

        <section className="mb-8 rounded-xl bg-white p-6 shadow">

          <h2 className="mb-4 text-xl font-semibold">Select Contest</h2>

          <select
            value={selectedContest}
            disabled={saving} onChange={(e) => {resetForm(); setSelected([]); setSelectedContest(e.target.value); setOrder(String(Math.max(0,...questions.filter(q=>q.contest===Number(e.target.value)).map(q=>q.order))+1));}}
            className="w-full rounded-lg border border-gray-300 p-3"
          >
            <option value="">Choose a contest</option>
            {contests.map((contest) => (
              <option key={contest.id} value={contest.id}>
                {contest.title}
              </option>
            ))}
          </select>
        </section>

        {selectedContest && (
          <>
            <PdfQuestionImport key={selectedContest} contestId={Number(selectedContest)} onSaved={loadData} />
            <section id="question-editor" className="mb-8 rounded-xl bg-white p-6 shadow">
              <h2 className="mb-6 text-xl font-semibold">
                {editing === null ? "Add New Question" : "Edit Question"}
              </h2>

              <form onSubmit={handleSubmit} className="space-y-5">
                <fieldset disabled={!editable || saving} className="space-y-5">
                <label className="block">Question type <select className="border rounded p-2" value={kind} onChange={e=>{const k=e.target.value as typeof kind; if(k===kind)return; if((k==="SHORT" || k==="LONG") && questionText.trim() && !window.confirm("Update marking guidelines using Groq? Your model answer will be preserved."))return; setRubricDirty((k==="SHORT" || k==="LONG") && !!questionText.trim()); setRubricMessage(""); setKind(k); setMarks(String({MCQ:2,TRUE_FALSE:1,SHORT:5,LONG:10}[k])); setOptions(k==="TRUE_FALSE"?[{option_text:"True",is_correct:false,order:1},{option_text:"False",is_correct:false,order:2}]:k==="MCQ"?Array.from({length:4},(_,i)=>({option_text:"",is_correct:false,order:i+1})):[]);}}><option value="MCQ">MCQ</option><option value="TRUE_FALSE">True / False</option><option value="SHORT">Short</option><option value="LONG">Long</option></select></label>
                <div>
                  <label className="mb-2 block font-medium">
                    Question
                  </label>
                  <textarea
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 p-3"
                    rows={3}
                    placeholder="Enter your question"
                    required
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block font-medium">
                      Marks (changes regenerate subjective guidelines via Groq)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={marks}
                      onChange={(e) => {setMarks(e.target.value); if(kind==="SHORT" || kind==="LONG") {setRubricDirty(true);setRubricMessage("");}}}
                      className="w-full rounded-lg border border-gray-300 p-3"
                      required
                    />
                  </div>

                  <div>
                    <label className="mb-2 block font-medium">
                      Question Order (automatic)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={editing === null ? "" : order}
                      placeholder="Automatic"
                      readOnly
                      className="w-full rounded-lg border border-gray-300 p-3"
                    />
                  </div>
                </div>

                {(kind === "MCQ" || kind === "TRUE_FALSE") ? <div>
                  <h3 className="mb-3 font-semibold">Options</h3>
                  <p className="mb-4 text-sm text-gray-500">
                    Select the radio button beside
                    the correct answer.
                  </p>

                  <div className="space-y-3">
                    {options.map((option, index) => (
                      <div
                        key={index}
                        className="flex items-center gap-3"
                      >
                        <input
                          type="radio"
                          name="correctOption"
                          checked={option.is_correct}
                          onChange={() => handleCorrectOption(index)}
                          className="h-4 w-4"
                          aria-label={`Mark option ${index + 1} as correct`}
                        />

                        <input
                          type="text"
                          value={option.option_text}
                          readOnly={kind === "TRUE_FALSE"}
                          onChange={(e) =>
                            handleOptionChange(index, e.target.value)
                          }
                          placeholder={`Option ${index + 1}`}
                          className="w-full rounded-lg border border-gray-300 p-3"
                          required
                        />
                      </div>
                    ))}
                  </div>
                  {kind === "MCQ" && <div className="flex gap-3"><button type="button" disabled={options.length>=8} onClick={()=>setOptions(o=>[...o,{option_text:"",is_correct:false,order:o.length+1}])}>+ Add option</button><button type="button" disabled={options.length<=2} onClick={()=>setOptions(o=>o.slice(0,-1))}>Remove last option</button></div>}
                </div> : <div className="space-y-3"><label className="block">Model answer (optional)<textarea className="w-full border rounded p-2" value={modelAnswer} onChange={e=>setModelAnswer(e.target.value)}/></label><label className="block">Marking guidelines<textarea className="w-full border rounded p-2" value={guidelines} onChange={e=>setGuidelines(e.target.value)}/></label><p role="status" className="text-sm">{rubricMessage}</p><button type="button" className="rounded border p-2" onClick={()=>{if(window.confirm("Send question and reference answer to Groq to regenerate guidelines?")){setRubricDirty(true);setRubricRetry(n=>n+1);}}}>Regenerate marking guidelines</button></div>}

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-6 py-3 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? "Saving..." : editing === null ? "Add Question" : "Save Changes"}
                </button>
                {editing !== null && <button type="button" className="ml-3 underline" onClick={resetForm}>Cancel edit</button>}
                </fieldset>
              </form>
            </section>

            <section className="rounded-xl bg-white p-6 shadow">
              <h2 className="mb-4 text-xl font-semibold">
                Existing Questions ({contestQuestions.length}) — {contestQuestions.reduce((n,q)=>n+q.marks,0)} marks
              </h2>

              {!editable && <p className="mb-3 text-gray-600">Only unused draft contests can be changed.</p>}
              {editable && contestQuestions.length > 0 && <div className="mb-4 flex gap-4"><label><input type="checkbox" checked={selected.length===contestQuestions.length} onChange={e=>setSelected(e.target.checked?contestQuestions.map(q=>q.id):[])}/> Select all</label><button disabled={saving || !selected.length} className="text-red-700 disabled:opacity-50" onClick={()=>removeQuestions(selected)}>Delete selected ({selected.length})</button></div>}
              {contestQuestions.length === 0 ? (
                <p className="text-gray-500">
                  No questions have been added to this contest yet.
                </p>
              ) : (
                <div className="space-y-4">
                  {contestQuestions.map((question) => (
                    <div
                      key={question.id}
                      className="rounded-lg border border-gray-200 p-4"
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <h3 className="font-semibold">
                          {question.order}. {question.question_text}
                        </h3>
                        <span className="text-sm text-gray-600">
                          {question.marks} marks
                        </span>
                      </div>

                      <p className="text-sm text-gray-500">{question.question_type ?? "MCQ"}</p>
                      {editable && <div className="mt-2 flex gap-4"><input aria-label="Select question" type="checkbox" checked={selected.includes(question.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,question.id]:old.filter(id=>id!==question.id))}/><button disabled={saving} className="text-blue-700" onClick={()=>editQuestion(question)}>Edit</button><button disabled={saving} className="text-red-700" onClick={()=>removeQuestions([question.id])}>Delete</button></div>}
                      <ul className="mt-3 space-y-2">
                        {question.options.map((option) => (
                          <li
                            key={option.id}
                            className="text-sm text-gray-700"
                          >
                            {option.order}. {option.option_text}
                            {option.is_correct && (
                              <span className="ml-2 font-medium text-green-600">
                                (Correct)
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
