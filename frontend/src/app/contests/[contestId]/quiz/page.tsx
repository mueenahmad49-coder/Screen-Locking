"use client";
import {cameraKind, listCameras, preferredCamera, cameraConstraints, type CameraChoice} from "../../../services/camera-choice";

import {
  Suspense,
  useCallback,
  useEffect,
  useState,
  useRef,
} from "react";

import Link from "next/link";
import {apiRequest} from "@/app/services/api";
import LiveAI from "@/app/components/live-ai";
import { isMobileDevice, supportsMobileExam } from "@/app/services/mobile-exam";
import { ScheduleDate } from "@/app/components/schedule-date";
import CameraIndicator from "@/app/components/camera-indicator";
import { AITracker, AI_LABELS, AI_POLICY_KEYS, type TrackedIncident } from "@/app/services/ai-detection";
import { useParams } from "next/navigation";

import { useAuth } from "@/app/hooks/use-auth";

import {
  getContestQuestions,
  getContestTiming,
  submitQuiz,
  getQuizSubmissionAnswers,
  startQuizSession,
  sendQuizHeartbeat,
  endQuizSession,
  reportQuizViolation,
  type QuizAnswerResult,
  type ContestTiming,
  type QuizSessionResponse,
} from "@/app/services/quizzes";

import type { QuizQuestion, QuizAnswerInput } from "@/app/types/quiz";


type DraftAnswers = Record<number, number | string>;
const isWritten = (q: QuizQuestion) => q.question_type === "SHORT" || q.question_type === "LONG";
function answerPayload(answers: DraftAnswers): QuizAnswerInput[] {
  return Object.entries(answers).flatMap(([id, value]): QuizAnswerInput[] => {
    if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) return [];
    if (typeof value === "string" && value.trim()) return [{question_id: Number(id), written_answer: value}];
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return [{question_id: Number(id), selected_option_id: value}];
    return [];
  });
}
function answered(q: QuizQuestion, value: number | string | undefined) {
  return isWritten(q) ? typeof value === "string" && !!value.trim() : typeof value === "number" && q.options.some(o => o.id === value);
}
function WrittenAnswer({question, value, disabled, onChange}: {question: QuizQuestion; value: string; disabled: boolean; onChange: (value: string) => void}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const resize = () => { node.style.height = "auto"; node.style.height = `${node.scrollHeight + 2}px`; };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [value]);
  return <div>
    <textarea ref={ref} aria-label={`Answer question ${question.order}`} rows={question.question_type === "LONG" ? 7 : 3}
      value={value} maxLength={30000} disabled={disabled} onChange={e => onChange(e.target.value)}
      placeholder="Write your answer here..." spellCheck={false}
      className="block w-full resize-none overflow-hidden rounded-lg border border-gray-300 p-3 leading-6 text-gray-900 disabled:opacity-50" />
    <div className="mt-2 flex flex-wrap justify-between text-sm text-gray-500"><span>Words: {value.trim() ? value.trim().split(/\s+/).length : 0}</span><span>Characters: {value.length} / 30000</span></div>
  </div>;
}

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.max(
    0,
    Math.ceil(milliseconds / 1000)
  );

  const hours = Math.floor(totalSeconds / 3600);

  const minutes = Math.floor(
    (totalSeconds % 3600) / 60
  );

  const seconds = totalSeconds % 60;

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0"),
  ].join(":");
}


function QuizContent({participantId,mobileMode}: {participantId: number;mobileMode:boolean}) {

  const params = useParams<{ contestId: string }>();

  const contestId = Number(params.contestId);

  const { user, loading: authLoading } = useAuth();

  const isParticipant =
    !authLoading && user?.role === "PARTICIPANT" && user.id === participantId;


  const [questions, setQuestions] =
    useState<QuizQuestion[]>([]);

  const [answers, setAnswers] =
    useState<DraftAnswers>({});

  const [results, setResults] =
    useState<QuizAnswerResult[]>([]);

  const [timing, setTiming] =
    useState<ContestTiming | null>(null);
  const detectionEnabled=timing?.exam_policy?.ai_review===true;
  const aiSource=timing?.exam_policy?.ai_source==="cloud"?"cloud":"browser";
  const [sessionMobileMode,setSessionMobileMode]=useState<boolean|null|undefined>(undefined);
  const chosenMobileMode=sessionMobileMode===undefined?mobileMode:sessionMobileMode;
  const automaticAI = detectionEnabled && chosenMobileMode!==null && !!(chosenMobileMode?timing?.exam_policy?.ai_mobile_enforce:timing?.exam_policy?.ai_enforce);
  const [aiTracker]=useState(()=>new AITracker());

  const [clockOffsetMs, setClockOffsetMs] =
    useState<number | null>(null);

  const [clientNowMs, setClientNowMs] =
    useState<number | null>(null);

  const [score, setScore] =
    useState<number | null>(null);

  const [gradingPending, setGradingPending] = useState(false);

  const [submissionId, setSubmissionId] =
    useState<number | null>(null);

  const [loading, setLoading] = useState(true);

  const [questionsLoading, setQuestionsLoading] =
    useState(false);

  const [submitting, setSubmitting] =
    useState(false);

  const [error, setError] = useState("");


  // Quiz session states

  const [sessionToken, setSessionToken] =
    useState<string | null>(null);

  const [sessionError, setSessionError] =
    useState("");
  const [recoveryStarted, setRecoveryStarted] = useState<number | null>(null);
  const [recoveryNow, setRecoveryNow] = useState(0);
  useEffect(() => {
    if (recoveryStarted === null) return;
    const timer = window.setInterval(() => setRecoveryNow(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, [recoveryStarted]);

  const [heartbeatInterval, setHeartbeatInterval] =
    useState(10);

  const [sessionLoading, setSessionLoading] =
    useState(true);

  const [closing, setClosing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasEnteredFullscreen, setHasEnteredFullscreen] = useState(false);
  const [mobileStarted,setMobileStarted]=useState(false);
  const examReady=mobileMode?mobileStarted:isFullscreen;
  const hasStarted=mobileMode?mobileStarted:hasEnteredFullscreen;
  const foregroundReady=()=>!document.hidden && (mobileMode || (document.hasFocus() && document.fullscreenElement===document.documentElement));
  const [fullscreenError, setFullscreenError] = useState("");
  const [enteringFullscreen, setEnteringFullscreen] = useState(false);
  const [violationCount, setViolationCount] = useState(0);
  const [warning, setWarning] = useState("");
  const warningPending = useRef(false);
  const [incident, setIncident] = useState<{id: string; reason: string; answers: QuizAnswerInput[]} | null>(null);
  const [reportError, setReportError] = useState("");
  const [terminated, setTerminated] = useState(false);
  const [retry, setRetry] = useState(0);
  const answersRef = useRef(answers);

  const confirmingClose = useRef(false);
  const recoveryKey = `quiz-recovery:${participantId}:${contestId}`;
  const [sessionRetry, setSessionRetry] = useState(0);
  const [recoveryRetry, setRecoveryRetry] = useState(0);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [windowLease, setWindowLease] = useState(false);
  const [leaseConflict, setLeaseConflict] = useState(false);
  const [guardReady, setGuardReady] = useState(false);
  const [strictConsent, setStrictConsent] = useState(false);
  const [focusMessage, setFocusMessage] = useState("");
  const focusExisting = () => {
    if(mobileMode){setFocusMessage("Return to the original exam tab or close it to allow recovery.");return;}
    setFocusMessage("Looking for the original quiz window...");
    window.postMessage({source:"contest-guard",command:"focusExisting",ownerKey:recoveryKey},location.origin);
  };
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if(e.source===window && e.origin===location.origin && e.data?.source==="guard-focus")
        setFocusMessage(e.data.focused ? "Original window restored." : "No registered window found. Close the original quiz if it is still open; recovery will retry automatically.");
    };
    window.addEventListener("message",receive);
    return () => window.removeEventListener("message",receive);
  }, []);
  useEffect(() => {
    if (!windowLease) return;
    try {
      const saved = JSON.parse(localStorage.getItem(recoveryKey) || "null");
      if (saved?.answers && typeof saved.answers === "object") { answersRef.current = saved.answers; setAnswers(saved.answers); }
    } catch { /* storage unavailable */ }
  }, [windowLease, recoveryKey]);


  useEffect(() => {
    const updateFullscreen = () => {
      const active = document.fullscreenElement === document.documentElement;
      setIsFullscreen(active);
      if (active) setHasEnteredFullscreen(true);
    };
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  const enterFullscreen = async () => {
    setFullscreenError("");
    if(mobileMode){if(document.hidden)return;setMobileStarted(true);return;}
    setEnteringFullscreen(true);
    try {
      if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) {
        throw new Error("Fullscreen is unavailable. Please use a supported browser.");
      }
      await document.documentElement.requestFullscreen();
      const active = document.fullscreenElement === document.documentElement;
      setIsFullscreen(active);
      if (active) setHasEnteredFullscreen(true);
    } catch (err) {
      setFullscreenError(err instanceof Error ? err.message : "Unable to enter fullscreen. Please try again.");
    } finally {
      setEnteringFullscreen(false);
    }
  };


  const sessionRequest = useRef<
    Promise<QuizSessionResponse> | null
  >(null);

  const questionsRequested = useRef(false);

  const submissionCompleted = useRef(false);

  const submissionInProgress = useRef(false);

  const closingRef = useRef(false);
  const authEpoch = useRef<string | null>(null);
  const accountInvalid = useRef(false);
  const [accountChanged, setAccountChanged] = useState(false);
  useEffect(() => {
    authEpoch.current = localStorage.getItem("contest-platform-auth-change");
    const invalidate = (event: StorageEvent) => {
      if (event.key !== "contest-platform-auth-change") return;
      accountInvalid.current = true;
      closingRef.current = true;
      setAccountChanged(true);
      setIncident(null);
      setSessionToken(null);
    };
    window.addEventListener("storage", invalidate);
    return () => window.removeEventListener("storage", invalidate);
  }, []);
  const identityValid = () => !accountInvalid.current &&
    localStorage.getItem("contest-platform-auth-change") === authEpoch.current;



  const cameraStream = useRef<MediaStream | null>(null);
  const cameraGeneration = useRef(0);
  const cameraBusy = useRef(false);
  const cameraPrompt = useRef(false);
  const [choices,setChoices] = useState<CameraChoice[]>([]);
  const [selectedCamera,setSelectedCamera] = useState("");
  const [previewOK,setPreviewOK] = useState(false);
  const previewValid = useRef(false);
  const cameraHealthy = useRef(false);
  const monitorCleanup = useRef<(() => void) | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const cameraLive = () => cameraHealthy.current && Boolean(cameraStream.current?.getVideoTracks().some(t => t.readyState === "live" && t.enabled && !t.muted));
  const stopCamera = useCallback(() => {
    cameraGeneration.current++;
    previewValid.current = false;
    setPreviewOK(false);
    cameraHealthy.current = false;
    monitorCleanup.current?.();
    monitorCleanup.current = null;
    cameraStream.current?.getTracks().forEach(t => t.stop());
    cameraStream.current = null;
  }, []);
  useEffect(() => {
    window.addEventListener("pagehide", stopCamera);
    return () => { window.removeEventListener("pagehide", stopCamera); stopCamera(); };
  }, [stopCamera]);
  const enableCamera = async (id?:string) => {
    if (cameraBusy.current || !identityValid() || closingRef.current) return;
    cameraBusy.current = true;
    cameraPrompt.current = true;
    setCameraLoading(true);
    setCameraReady(false);
    setCameraError("");
    setPermissionBlocked(false);
    stopCamera();
    const generation = cameraGeneration.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera requires localhost or HTTPS.");
      if (!mobileMode && !id) {
        const valid = () => generation === cameraGeneration.current && identityValid() && !closingRef.current;
        const list = await listCameras(navigator.mediaDevices,valid);
        if (valid()) { setChoices(list); setSelectedCamera(preferredCamera(list)); }
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia(cameraConstraints(mobileMode ? undefined : id));
      if (generation !== cameraGeneration.current || !identityValid() || closingRef.current) {
        stream.getTracks().forEach(t => t.stop()); return;
      }
      cameraStream.current = stream;
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error("No video track available.");
      const matchesChoice = () => {
        if (mobileMode) return true;
        const actual = track.getSettings().deviceId;
        return (!actual || actual === id) && cameraKind(track.label) !== "linked";
      };
      if (!matchesChoice()) throw new Error("Choose a built-in or USB webcam and retry.");
      // Independent video element keeps monitoring alive across UI changes.
      const video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.srcObject = stream;
      const canvas = document.createElement("canvas");
      canvas.width = 64; canvas.height = 48;
      const ctx = canvas.getContext("2d", {willReadFrequently: true});
      if (!ctx) throw new Error("Unable to initialize camera monitoring.");
      let timer: number | undefined;
      const fail = (message: string) => {
        if (generation !== cameraGeneration.current) return;
        stopCamera(); setCameraReady(false); setCameraError(message); setCameraLoading(false);
      };
      const ended = () => fail("Camera disconnected. Reconnect to continue.");
      monitorCleanup.current = () => {
        if (timer !== undefined) window.clearInterval(timer);
        track.removeEventListener("ended", ended);
        video.pause(); video.srcObject = null;
      };
      track.addEventListener("ended", ended);
      void video.play().catch(() => fail("Camera playback failed. Reconnect to continue."));
      let previous: Uint8Array | null = null;
      let darkSince: number | null = null;
      let unavailableSince: number | null = null;
      let lastChange = performance.now();
      let goodFrames = 0;
      timer = window.setInterval(() => {
        if (generation !== cameraGeneration.current) return;
        const now = performance.now();
        if (!matchesChoice() || track.readyState !== "live" || !track.enabled) { ended(); return; }
        if (track.muted || video.readyState < 2 || !video.videoWidth) {
          goodFrames = 0;
          unavailableSince ??= now;
          if (now - unavailableSince >= 5000) fail("No camera frames received. Reconnect to continue.");
          return;
        }
        unavailableSince = null;
        try {
          ctx.drawImage(video, 0, 0, 64, 48);
          const pixels = ctx.getImageData(0, 0, 64, 48).data;
          const gray = new Uint8Array(64 * 48);
          let dark = 0, difference = 0;
          for (let i = 0; i < gray.length; i++) {
            const j = i * 4;
            gray[i] = Math.round(0.299 * pixels[j] + 0.587 * pixels[j+1] + 0.114 * pixels[j+2]);
            if (gray[i] < 18) dark++;
            if (previous) difference += Math.abs(gray[i] - previous[i]);
          }
          if (!previous || difference / gray.length > 0.35) lastChange = now;
          previous = gray;
          if (dark / gray.length >= 0.98) {
            goodFrames = 0; darkSince ??= now;
            if (now - darkSince >= 5000) fail("Black camera feed detected. Check lighting or reconnect your webcam.");
            return;
          }
          darkSince = null;
          if (now - lastChange >= 10000) { fail("Camera feed appears frozen. Reconnect to continue."); return; }
          goodFrames++;
          if (goodFrames >= 2 && !cameraHealthy.current && !previewValid.current) {
            if (mobileMode) { cameraHealthy.current = true; setCameraReady(true); }
            else { previewValid.current = true; setPreviewOK(true); }
            setCameraError(""); setCameraLoading(false);
          }
        } catch { fail("Unable to read camera frames. Reconnect to continue."); }
      }, 500);
    } catch (err) {
      if (generation === cameraGeneration.current) {
        stopCamera();
        const denied = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
        setPermissionBlocked(denied);
        setCameraError(denied ? "Camera permission blocked. Allow camera in Chrome site settings, then retry." : err instanceof Error ? err.message : "Camera unavailable.");
      }
    } finally {
      cameraBusy.current = false; cameraPrompt.current = false;
      if (!cameraStream.current) setCameraLoading(false);
    }
  };
  useEffect(() => {
    let disposed = false;
    let permission: PermissionStatus | undefined;
    const changed = () => {
      if (disposed || !permission) return;
      setPermissionBlocked(permission.state === "denied");
      if (permission.state === "granted" || permission.state === "prompt") setCameraError("");
    };
    void navigator.permissions?.query({name: "camera" as PermissionName}).then(p => {
      if (disposed) return;
      permission = p; changed(); p.addEventListener("change", changed);
    }).catch(() => {});
    return () => { disposed = true; permission?.removeEventListener("change", changed); };
  }, []);
  const cameraPreview = (node: HTMLVideoElement | null) => {
    if (node && node.srcObject !== cameraStream.current) node.srcObject = cameraStream.current;
  };

  // Synchronize official contest time

  const syncTiming = useCallback(async () => {

    try {

      const requestStartedAt = performance.now();

      const data = await getContestTiming(contestId);

      const requestFinishedAt = performance.now();

      const requestMidpoint =
        (requestStartedAt + requestFinishedAt) / 2;

      const serverTimestamp =
        new Date(data.server_time).getTime();

      if (!Number.isFinite(serverTimestamp)) {
        throw new Error(
          "Invalid server time received."
        );
      }

      setClockOffsetMs(
        serverTimestamp - requestMidpoint
      );

      setTiming(data);

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to synchronize contest time."
      );

    } finally {

      setLoading(false);

    }

  }, [contestId]);


  // Synchronize time every 30 seconds

  useEffect(() => {

    if (!isParticipant) {
      return;
    }

    const initialSync = window.setTimeout(() => {
      void syncTiming();
    }, 0);

    const synchronizationInterval =
      window.setInterval(() => {
        void syncTiming();
      }, 30000);

    const resync=()=>{if(!document.hidden)void syncTiming();};
    document.addEventListener("visibilitychange",resync);
    window.addEventListener("pageshow",resync);
    return () => {
      document.removeEventListener("visibilitychange",resync);
      window.removeEventListener("pageshow",resync);
      window.clearTimeout(initialSync);

      window.clearInterval(
        synchronizationInterval
      );

    };

  }, [syncTiming, isParticipant]);


  // Update countdown every second

  useEffect(() => {

    if (clockOffsetMs === null) {
      return;
    }

    const updateClock = () => {
      setClientNowMs(performance.now());
    };

    const initialClock = window.setTimeout(
      updateClock,
      0
    );

    const timerInterval = window.setInterval(
      updateClock,
      1000
    );

    return () => {

      window.clearTimeout(initialClock);

      window.clearInterval(timerInterval);

    };

  }, [clockOffsetMs]);


  const serverNowMs =
    clientNowMs !== null && clockOffsetMs !== null
      ? clientNowMs + clockOffsetMs
      : null;


  const startTimestamp = timing
    ? new Date(timing.start_time).getTime()
    : null;

  const endTimestamp = timing
    ? new Date(timing.end_time).getTime()
    : null;


  let contestStatus:
    | "UPCOMING"
    | "ONGOING"
    | "ENDED"
    | null = null;


  if (
    serverNowMs !== null &&
    startTimestamp !== null &&
    endTimestamp !== null
  ) {

    if (serverNowMs < startTimestamp) {

      contestStatus = "UPCOMING";

    } else if (serverNowMs < endTimestamp) {

      contestStatus = "ONGOING";

    } else {

      contestStatus = "ENDED";

    }

  }


  const remainingTime =
    serverNowMs !== null && endTimestamp !== null
      ? Math.max(0, endTimestamp - serverNowMs)
      : null;


  const timeUntilStart =
    serverNowMs !== null && startTimestamp !== null
      ? Math.max(0, startTimestamp - serverNowMs)
      : null;


  const contestAvailable =
    contestStatus === "UPCOMING" ||
    contestStatus === "ONGOING";


  // Automatic AI enforcement is not offered in this release. Do not silently downgrade an exam that requires it.
  const requiresUnavailableAI = !!(mobileMode?timing?.exam_policy?.ai_mobile_enforce:timing?.exam_policy?.ai_enforce) && !detectionEnabled;
  const mobileDenied=!!timing && mobileMode && !supportsMobileExam(timing);
  const canPrepare = !!timing && isParticipant && contestAvailable && !requiresUnavailableAI && !mobileDenied && !accountChanged && !terminated && score === null && !closing;
  useEffect(() => {
    setGuardReady(false);
    if (!canPrepare) return;
    if (timing?.exam_policy?.strict && !strictConsent) {setSessionError("Strict exam requires your consent.");setSessionLoading(false);return;}
    if (!timing?.exam_policy?.advanced) { setGuardReady(true); return; }
    if (!/Chrome\//.test(navigator.userAgent) || /Edg\/|OPR\/|Firefox\//.test(navigator.userAgent)) {
      setSessionError("Open this exam in normal Google Chrome."); setSessionLoading(false); return;
    }
    let finished = false;
    const receive = (e: MessageEvent) => {
      if(e.source!==window || e.origin!==location.origin || e.data?.source!=="guard-ready" || finished) return;
      if(e.data.ready!==true || (timing?.exam_policy?.strict && e.data.strictReady!==true)) return;
      finished=true; window.clearTimeout(timeout); window.clearInterval(poll);
      setSessionError(""); setGuardReady(true);
    };
    const send=()=>window.postMessage({source:"contest-guard",command:"probe",strict:!!timing?.exam_policy?.strict},location.origin);
    const poll=window.setInterval(send,500);
    const timeout=window.setTimeout(()=>{finished=true;window.clearInterval(poll);setSessionError("Secure Exam Guard setup required. Reload the extension and verify the Windows Agent.");setSessionLoading(false);},8000);
    window.addEventListener("message",receive); send();
    return ()=>{finished=true;window.clearInterval(poll);window.clearTimeout(timeout);window.removeEventListener("message",receive);};
  }, [canPrepare, timing?.exam_policy?.advanced, timing?.exam_policy?.strict, strictConsent, sessionRetry]);
  useEffect(() => {
    if (!canPrepare || !guardReady) return;
    if (!navigator.locks) {setSessionError("Browser does not support secure quiz locking.");setSessionLoading(false);return;}
    let disposed=false;
    let release: (()=>void)|undefined;
    const controller=new AbortController();
    const announce=()=>window.postMessage({source:"contest-guard",command:"registerOwner",ownerKey:recoveryKey},location.origin);
    let pulse: number|undefined;
    void navigator.locks.request(recoveryKey,{signal:controller.signal},async()=>{
      if(disposed)return;
      setLeaseConflict(false);setWindowLease(true);announce();pulse=window.setInterval(announce,2000);
      await new Promise<void>(resolve=>{release=resolve;});
    }).catch(()=>{});
    const timer=window.setTimeout(()=>{if(!release&&!disposed){setLeaseConflict(true);window.postMessage({source:"contest-guard",command:"focusExisting",ownerKey:recoveryKey},location.origin);}},700);
    return ()=>{disposed=true;controller.abort();release?.();window.clearTimeout(timer);if(pulse!==undefined)window.clearInterval(pulse);if(release)window.postMessage({source:"contest-guard",command:"unregisterOwner",ownerKey:recoveryKey},location.origin);setWindowLease(false);setLeaseConflict(false);};
  },[canPrepare,guardReady,recoveryKey]);

  useEffect(() => {
    if (!contestAvailable || !isParticipant || accountChanged || terminated || score !== null || sessionError || closing) {
      stopCamera();
      setCameraReady(false);
    }
  }, [contestAvailable, isParticipant, accountChanged, terminated, score, sessionError, closing, stopCamera]);
  const reportAI = async (event: TrackedIncident):Promise<boolean> => {
    const policy=timing?.exam_policy;
    const active=()=>identityValid() && cameraLive() && foregroundReady() && !warningPending.current && !closingRef.current && !confirmingClose.current && !submissionCompleted.current && !submissionInProgress.current;
    if (!policy?.ai_review || !policy[AI_POLICY_KEYS[event.kind]] || !isParticipant || !sessionToken || contestStatus!=="ONGOING" || !examReady || !active()) return false;
    try{
      const result=await apiRequest<{recorded:boolean;automatic:boolean;cooldown?:boolean}>(`/quizzes/contests/${contestId}/ai/observe/`,{method:"POST",body:JSON.stringify({event_id:event.eventId,kind:event.kind,proofs:event.proofs}),headers:{"X-Quiz-Session":sessionToken}});
      if(result.recorded && result.automatic && active()){
        warningPending.current=true;
        setIncident({id:event.eventId,reason:"AI: "+event.kind,answers:answerPayload(answersRef.current)});
        setWarning(AI_LABELS[event.kind]+" — automated camera signal; contact your instructor if incorrect.");
      }
      return result.recorded || result.cooldown===true;
    }catch{return false;}
  };
  useEffect(() => {
    const onGuardApp = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin || e.data?.source !== "guard-agent") return;
      const app = e.data.app;
      if (typeof app !== "string" || !/^[a-z0-9.+-]+[.](exe|bin)$/i.test(app)) return;
      if (!isParticipant || !sessionToken || contestStatus !== "ONGOING" || !identityValid() || incident || warningPending.current || closingRef.current || submissionCompleted.current || submissionInProgress.current) return;
      warningPending.current = true;
      const reason = "Restricted application running: " + app;
      setIncident({id: crypto.randomUUID(), reason, answers: answerPayload(answersRef.current)});
      setWarning(reason);
    };
    window.addEventListener("message", onGuardApp);
    return () => window.removeEventListener("message", onGuardApp);
  });
  useEffect(() => {
    if (!sessionToken || !timing?.exam_policy?.advanced || contestStatus !== "ONGOING") return;
    const timer = window.setInterval(() => window.postMessage({source:"contest-guard",command:"pollApps"},location.origin),2000);
    return () => window.clearInterval(timer);
  }, [sessionToken, timing?.exam_policy?.advanced, contestStatus]);
  // Monitor one incident until the participant explicitly resumes.
  useEffect(() => {
    if (!isParticipant || !sessionToken || !hasStarted ||
        contestStatus !== "ONGOING" || score !== null || sessionError) return;

    const report = (reason: string) => {
      if (!identityValid() || (!cameraHealthy.current && !(mobileMode && reason==="Quiz tab became hidden.")) || cameraPrompt.current || warningPending.current || closingRef.current || confirmingClose.current ||
          submissionCompleted.current || submissionInProgress.current) return;
      warningPending.current = true;
      setIncident({id: crypto.randomUUID(), reason, answers: answerPayload(answersRef.current)});
      setWarning(reason);
    };
    const onBlur = () => {if(!mobileMode)report("Quiz window lost focus.");};
    const onVisibility = () => {
      if (document.hidden) report("Quiz tab became hidden.");
    };
    const onFullscreen = () => {
      if (!mobileMode && document.fullscreenElement !== document.documentElement)
        report("Fullscreen mode was exited.");
    };
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.ctrlKey && event.shiftKey && key === "f12") return;
      if (timing?.exam_policy?.screenshot_shortcuts !== false && (key === "printscreen" || (event.metaKey && event.shiftKey && key === "s"))) {
        if (event.cancelable) event.preventDefault();
        report("Screenshot shortcut detected.");
        return;
      }
      const modifier = event.ctrlKey || event.metaKey;
      const clipboardKeys: Record<string, string> = {
        c: "Copy", v: "Paste", x: "Cut", a: "Select all",
      };
      let reason = "";
      if (timing?.exam_policy?.clipboard_restrict !== false && modifier && Object.prototype.hasOwnProperty.call(clipboardKeys, key)) {
        reason = `${clipboardKeys[key]} shortcut detected.`;
      } else if (key === "f12" || (modifier && event.shiftKey && ["i", "j", "c"].includes(key))) {
        reason = "Developer tools shortcut detected.";
      } else if (modifier && key === "u") {
        reason = "View source shortcut detected.";
      } else if (modifier && key === "p") {
        reason = "Print shortcut detected.";
      } else if (modifier && key === "s") {
        reason = "Save page shortcut detected.";
      } else if (timing?.exam_policy?.clipboard_restrict !== false && key === "insert" && (event.ctrlKey || event.shiftKey)) {
        reason = "Clipboard shortcut detected.";
      } else if (timing?.exam_policy?.clipboard_restrict !== false && key === "delete" && event.shiftKey) {
        reason = "Cut shortcut detected.";
      }
      if (reason) {
        if (event.cancelable) event.preventDefault();
        if (!event.repeat) report(reason);
        return;
      }
      const restricted = (modifier && (key === "tab" || key === "t" ||
        key === "n" || key === "w" || key === "pageup" || key === "pagedown" ||
        /^[1-9]$/.test(key))) || (event.altKey && key === "tab");
      if (!restricted) return;
      if (event.cancelable) event.preventDefault();
      report("Restricted window or tab shortcut detected.");
    };
    const blockedEvents: Record<string, string> = {
      copy: "Copy attempt detected.",
      paste: "Paste attempt detected.",
      cut: "Cut attempt detected.",
      contextmenu: "Right-click or context menu attempt detected.",
      dragstart: "Drag attempt detected.",
      drop: "Drop attempt detected.",
    };
    const onBlockedAction = (event: Event) => {
      if (timing?.exam_policy?.clipboard_restrict === false && ["copy", "paste", "cut"].includes(event.type)) return;
      if (event.cancelable) event.preventDefault();
      if(mobileMode && ["contextmenu","dragstart","drop"].includes(event.type))return;
      report(blockedEvents[event.type]);
    };
    // Prevent selection silently: ordinary clicks must not count as violations.
    const onSelect = (event: Event) => {
      if (mobileMode && event.target instanceof HTMLElement && event.target.closest("textarea,input")) return;
      if (event.cancelable) event.preventDefault();
    };
    const onDragOver = (event: Event) => {
      if (event.cancelable) event.preventDefault();
    };
    for (const type of Object.keys(blockedEvents)) {
      document.addEventListener(type, onBlockedAction, true);
    }
    document.addEventListener("selectstart", onSelect, true);
    document.addEventListener("dragover", onDragOver, true);
    window.getSelection()?.removeAllRanges();
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("keydown", onKey, true);
    const onKeyUp = (event: KeyboardEvent) => { if (event.key.toLowerCase() === "printscreen") onKey(event); };
    window.addEventListener("keyup", onKeyUp, true);
    if(document.hidden)onVisibility();else if(!document.hasFocus())onBlur();
    return () => {
      for (const type of Object.keys(blockedEvents)) {
        document.removeEventListener(type, onBlockedAction, true);
      }
      document.removeEventListener("selectstart", onSelect, true);
      document.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [isParticipant, sessionToken, hasStarted, mobileMode, contestStatus, score, sessionError, timing?.exam_policy?.clipboard_restrict, timing?.exam_policy?.screenshot_shortcuts]);

  useEffect(() => {
    if (!incident || !sessionToken || !isParticipant || !identityValid()) return;
    let cancelled = false;
    const send = async () => {
      setReportError("");
      try {
        const response = await reportQuizViolation(contestId, sessionToken, incident.id, incident.reason, incident.answers);
        if (cancelled) return;
        setViolationCount(response.violation_count);
        if (incident.reason.startsWith("Restricted application running: ")) window.postMessage({source:"contest-guard",command:"ackApp",app:incident.reason.slice("Restricted application running: ".length)},window.location.origin);
        if (response.terminated) {
          submissionCompleted.current = true;
          if(!mobileMode) await releaseGuardAfterSubmission();
          try { localStorage.removeItem(recoveryKey); } catch {}
          setTerminated(true);
          setSessionToken(null);
          if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
        }
        setIncident(null);
      } catch (err) {
        if (!cancelled) setReportError(err instanceof Error ? err.message : "Unable to record violation. Retry required.");
      }
    };
    void send();
    return () => { cancelled = true; };
  }, [incident, sessionToken, contestId, retry, isParticipant]);

  useEffect(() => {
    if (!terminated) return;
    const timer = window.setTimeout(() => { if(!mobileMode)window.close(); if (!window.closed) window.location.replace("/contests"); }, 3000);
    return () => window.clearTimeout(timer);
  }, [terminated,mobileMode]);

  const resumeQuiz = async () => {
    if (incident || terminated || !cameraLive()) return;
    setFullscreenError("");
    if (document.hidden || (!mobileMode && !document.hasFocus())) {
      setFullscreenError("Return focus to the quiz window first.");
      return;
    }
    if (!mobileMode && document.fullscreenElement !== document.documentElement) {
      await enterFullscreen();
    }
    if (foregroundReady()) {
      warningPending.current = false;
      setWarning("");
    }
  };

  // Start a single active quiz session

  useEffect(() => {

    if (!timing || requiresUnavailableAI || mobileDenied || !isParticipant || !contestAvailable || !identityValid() || !windowLease || !guardReady) {
      return;
    }

    let cancelled = false;

    if (!sessionRequest.current) {

      sessionRequest.current =
        (async () => {
          let savedToken: string | undefined;
          try { savedToken = JSON.parse(localStorage.getItem(recoveryKey) || "null")?.token; } catch {}
          if (savedToken) {
            // Resume only with the original token, verified by the backend.
            return startQuizSession(contestId, participantId, savedToken, strictConsent, mobileMode);
          }
          return startQuizSession(contestId, participantId, undefined, strictConsent, mobileMode);
        })();

    }

    const request = sessionRequest.current;

    request
      .then((data) => {

        if (cancelled) {
          return;
        }

        try { localStorage.setItem(recoveryKey, JSON.stringify({token: data.session_token, answers: answersRef.current})); } catch {}
        setSessionMobileMode(data.mobile_mode);
        setSessionToken(data.session_token);
        setRecoveryStarted(null);
        setViolationCount(data.violation_count);

        setHeartbeatInterval(
          data.heartbeat_interval
        );

        setSessionError("");

        setSessionLoading(false);

      })
      .catch((err) => {

        if (cancelled) {
          return;
        }

        if (err instanceof Error && err.message === "Another quiz window is already active.") {
          const now = performance.now();
          setRecoveryStarted(previous => previous ?? now);
          setRecoveryNow(now);
        } else { setRecoveryStarted(null); }
        setSessionError(
          err instanceof Error
            ? err.message
            : "Unable to start quiz session."
        );

        setSessionLoading(false);

      });

    return () => {

      cancelled = true;

    };

  }, [
    contestId,
    isParticipant,
    contestAvailable,
    participantId, windowLease, guardReady, sessionRetry, recoveryRetry, recoveryKey, timing?.exam_policy?.advanced, strictConsent, requiresUnavailableAI, mobileDenied, mobileMode,
  ]);


  useEffect(() => {
    if (!sessionToken || !windowLease) return;
    try { localStorage.setItem(recoveryKey, JSON.stringify({token: sessionToken, answers})); } catch {}
  }, [sessionToken, answers, recoveryKey, windowLease]);
  useEffect(() => {
    if (sessionError !== "Another quiz window is already active." || !windowLease || !contestAvailable) return;
    const timer = window.setTimeout(() => {
      sessionRequest.current = null; setSessionError(""); setSessionLoading(true); setRecoveryRetry(n => n + 1);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [sessionError, windowLease, contestAvailable]);
  // Send heartbeat to backend

  useEffect(() => {

    if (
      !sessionToken ||
      !contestAvailable ||
      !isParticipant ||
      score !== null ||
      closing
    ) {
      return;
    }

    let cancelled = false;

    let heartbeatRunning = false;

    const heartbeat = async () => {

      if (
        !identityValid() || heartbeatRunning ||
        
        submissionCompleted.current ||
        submissionInProgress.current ||
        closingRef.current
      ) {
        return;
      }

      heartbeatRunning = true;

      try {

        const response = await sendQuizHeartbeat(
          contestId,
          sessionToken
        );

        if (!cancelled && response.is_active && contestStatus === "ONGOING" && timing?.exam_policy?.advanced) window.postMessage({source:"contest-guard",command:"renew",deadline:endTimestamp,allowedApps:timing.exam_policy.allowed_apps,strict:!!timing.exam_policy.strict},window.location.origin);

        if (
          !response.is_active &&
          !cancelled &&
          !submissionCompleted.current &&
          !submissionInProgress.current &&
          !closingRef.current
        ) {

          window.postMessage({source:"contest-guard",command:"end"},location.origin);
          setSessionError(
            "Your quiz session is no longer active."
          );

          setSessionToken(null);

        }

      } catch (err) {

        if (
          !cancelled &&
          !submissionCompleted.current &&
          !submissionInProgress.current &&
          !closingRef.current
        ) {

          setSessionError(
            err instanceof Error
              ? err.message
              : "Quiz session connection lost."
          );

          setSessionToken(null);

        }

      } finally {

        heartbeatRunning = false;

      }

    };

    void heartbeat();
    const interval = window.setInterval(
      () => void heartbeat(),
      heartbeatInterval * 1000
    );

    return () => {

      cancelled = true;

      window.clearInterval(interval);

    };

  }, [
    contestId,
    sessionToken,
    heartbeatInterval,
    incident,
    contestStatus,
    endTimestamp,
    contestAvailable,
    isParticipant,
    score,
    closing,
  ]);


  useEffect(() => {
    if (score !== null || terminated) window.postMessage({source:"contest-guard",command:"end"},window.location.origin);
  }, [score, terminated, contestStatus, accountChanged]);

  // Close session after contest ends

  useEffect(() => {

    if (
      contestStatus !== "ENDED" ||
      !sessionToken ||
      submissionCompleted.current ||
      submissionInProgress.current
    ) {
      return;
    }

    void endQuizSession(
      contestId,
      sessionToken
    ).catch(() => {
      // Backend timeout handles failed close requests.
    });

  }, [
    contestId,
    contestStatus,
    sessionToken,
  ]);


  // Load questions with the session token

  const loadQuestions = useCallback(async () => {

    if (!cameraLive() || !sessionToken || !examReady || warningPending.current || !foregroundReady()) {
      return;
    }

    setQuestionsLoading(true);

    try {

      const data = await getContestQuestions(
        contestId,
        sessionToken
      );

      setQuestions(data);

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to load quiz questions."
      );

    } finally {

      setQuestionsLoading(false);

    }

  }, [contestId, sessionToken, examReady, cameraReady, mobileMode]);


  useEffect(() => {

    if (
      contestStatus !== "ONGOING" ||
      !sessionToken ||
      !isParticipant ||
      !examReady ||
      !cameraReady ||
      warning ||
      questionsRequested.current
    ) {
      return;
    }

    const requestTimer = window.setTimeout(() => {

      if (!cameraLive() || !foregroundReady() || warningPending.current) return;
      questionsRequested.current = true;

      void loadQuestions();

    }, 0);

    return () => {

      window.clearTimeout(requestTimer);

    };

  }, [
    contestStatus,
    sessionToken,
    isParticipant,
    examReady,
    warning,
    cameraReady,
    loadQuestions,
  ]);


  // Handle selected answer

  const handleAnswerChange = (
    questionId: number,
    optionId: number | string
  ) => {

    if (
      contestStatus !== "ONGOING" ||
      !sessionToken ||
      !examReady ||
      !cameraLive() ||
      warningPending.current || !foregroundReady() ||
      submitting ||
      closing
    ) {
      return;
    }

    if (!identityValid() || submissionInProgress.current || submissionCompleted.current || closingRef.current) return;
    const question = questions.find(q => q.id === questionId);
    if (!question || (isWritten(question) ? typeof optionId !== "string" : !answered(question, optionId))) return;
    const next = {...answersRef.current, [questionId]: optionId};
    answersRef.current = next;
    setAnswers(next);
    try { localStorage.setItem(recoveryKey, JSON.stringify({token: sessionToken, answers: next})); } catch {}

  };


  // Close the quiz session manually

  const handleCloseQuiz = async () => {
    if (incident) return;

    if (
      closingRef.current ||
      submissionInProgress.current
    ) {
      return;
    }

    if (score === null && sessionToken) {
      confirmingClose.current = true;
      const confirmed = window.confirm(timing?.exam_policy?.submit_on_leave ? "Leave and submit your saved answers now? This cannot be undone." : "Leave this quiz? Saved answers and warnings will be retained. The timer continues.");
      confirmingClose.current = false;
      if (!confirmed) return;
    }

    closingRef.current = true;

    setClosing(true);

    try {
      if (score === null && sessionToken && timing?.exam_policy?.submit_on_leave) {
        await submitQuiz(contestId, answerPayload(answersRef.current), sessionToken, true);
        submissionCompleted.current = true;
        try { localStorage.removeItem(recoveryKey); } catch {}
        if(!mobileMode) await releaseGuardAfterSubmission();
      }

      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      if(!mobileMode)window.close();

      if (!window.closed) {

        window.location.replace("/contests");

      }

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to close quiz session."
      );

      closingRef.current = false;

      setClosing(false);

    }

  };


  // Submit quiz using the active session token

  const handleSubmit = async () => {

    setError("");

    if (
      submissionInProgress.current ||
      submissionCompleted.current ||
      closingRef.current
    ) {
      return;
    }

    if (!cameraLive()) { setError("Reconnect camera before submitting."); return; }
    if (!examReady || warningPending.current || !foregroundReady()) {
      setError(mobileMode?"Return to the active quiz tab before submitting.":"Enter fullscreen before submitting.");
      return;
    }

    if (!sessionToken) {

      setError(
        "No active quiz session found."
      );

      return;

    }

    if (contestStatus !== "ONGOING") {

      setError(
        "The contest has ended or is not active."
      );

      return;

    }

    if (
      questions.length === 0 ||
      !questions.every(q => answered(q, answersRef.current[q.id]))
    ) {

      setError(
        "Please answer every question before submitting."
      );

      return;

    }

    submissionInProgress.current = true;

    setSubmitting(true);

    try {

      const answerData = answerPayload(Object.fromEntries(questions.map(q => [q.id, answersRef.current[q.id]])));

      const submission = await submitQuiz(
        contestId,
        answerData,
        sessionToken
      );

      submissionCompleted.current = true;

      try { localStorage.removeItem(recoveryKey); } catch {}
      if(!mobileMode) await releaseGuardAfterSubmission();
      setGradingPending(submission.grading_status === "PENDING");
      setScore(submission.score);

      setSubmissionId(submission.id);

      setSessionToken(null);
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }

      const answerResults =
        await getQuizSubmissionAnswers(
          submission.id
        );

      setResults(answerResults);

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to submit the quiz."
      );

    } finally {

      submissionInProgress.current = false;

      setSubmitting(false);

    }

  };


  if (accountChanged || (!authLoading && user?.id !== participantId)) {
    return <main className="p-8"><h1 className="text-xl font-bold">Account changed</h1><p>This quiz window is no longer valid. No new warning is issued for the account change.</p><button onClick={() => {if(!mobileMode)window.close(); if (!window.closed) window.location.replace("/login");}}>Close window</button></main>;
  }
  if (terminated) {
    return <main className="flex min-h-screen items-center justify-center bg-slate-900 p-6 text-white"><section role="alert" className="text-center"><h1 className="text-3xl font-bold text-red-400">Quiz Terminated!</h1><p className="mt-4">{warning || "Security violation limit reached."} Quiz automatically submitted. Closing window...</p></section></main>;
  }

  // Authentication loading

  if (authLoading) {

    return (
      <div className="p-8">
        Checking authentication...
      </div>
    );

  }


  // Participant authorization

  if (!user || user.role !== "PARTICIPANT") {

    return (

      <div className="p-8">

        <p className="text-red-600">
          You are not authorized to access this quiz.
        </p>

        <Link
          href="/dashboard"
          className="mt-4 inline-block text-blue-600"
        >
          Back to Dashboard
        </Link>

      </div>

    );

  }


  if (loading) {

    return (
      <div className="p-8">
        Synchronizing contest time...
      </div>
    );

  }


  if (!timing || serverNowMs === null) {

    return (

      <main className="min-h-screen p-8">

        <div className="mx-auto max-w-3xl">

          <p className="rounded-lg bg-red-100 p-4 text-red-700">

            {error ||
              "Unable to synchronize contest time."}

          </p>

          <button
            onClick={() => void syncTiming()}
            className="mt-4 rounded-lg bg-blue-600 px-5 py-2 text-white"
          >
            Retry Synchronization
          </button>

        </div>

      </main>

    );

  }


  // Show submission result

  if (score !== null) {

    return (

      <main className="min-h-screen bg-gray-50 p-6">

        <div className="mx-auto max-w-4xl">

          <section className="rounded-xl bg-white p-6 shadow">

            <h2 className="text-2xl font-bold text-green-700">

              Quiz Submitted Successfully!

            </h2>

            <div className="my-6 rounded-lg bg-blue-50 p-5">

              <p className="text-gray-600">
                {gradingPending ? "Provisional Score — Written answers pending grading" : "Your Score"}
              </p>

              <p className="text-4xl font-bold text-blue-700">
                {score}
              </p>

              <p className="mt-2 text-sm text-gray-600">
                Submission ID: {submissionId}
              </p>

            </div>

            <h3 className="mb-4 text-xl font-semibold">
              Answer Breakdown
            </h3>

            {results.length === 0 ? (

              <p className="text-gray-600">

                Your score is saved, but the answer
                breakdown is not available yet.

              </p>

            ) : (

              <div className="space-y-4">

                {results.map((result, index) => (

                  <div
                    key={result.question}
                    className="rounded-lg border border-gray-200 p-4"
                  >

                    <p className="font-semibold">

                      {index + 1}. {result.question_text}

                    </p>

                    <p className="mt-2 text-gray-700">

                      Your Answer:{" "}
                      {result.written_answer || result.selected_option_text}

                    </p>

                    <p
                      className={`mt-2 font-medium ${
                        result.is_correct == null ? "text-gray-600" : result.is_correct
                          ? "text-green-600"
                          : "text-red-600"
                      }`}
                    >

                      {result.is_correct == null ? (result.awarded_marks == null ? "Pending grading" : `${result.awarded_marks} / ${result.marks} marks`) : result.is_correct ? "Correct" : "Incorrect"}

                    </p>

                  </div>

                ))}

              </div>

            )}

            <button
              onClick={() => void handleCloseQuiz()}
              className="mt-6 rounded-lg bg-blue-600 px-6 py-3 text-white"
            >

              Back to Contests

            </button>

          </section>

        </div>

      </main>

    );

  }


  if(mobileDenied && !sessionToken) return <main className="min-h-screen p-6"><section className="mx-auto max-w-lg rounded-xl bg-white p-6"><h1 className="text-xl font-bold">Mobile exam not enabled</h1><p className="mt-3">Use a supported desktop browser or ask your instructor to enable Normal mobile browser mode before publishing the contest.</p><Link href="/contests" className="mt-4 inline-block rounded bg-blue-600 p-3 text-white">Back to Contests</Link></section></main>;

  if (leaseConflict && !windowLease && contestAvailable) {
    return <main className="flex min-h-screen items-center justify-center p-8"><section className="text-center"><h1 className="text-xl font-bold">Quiz already open</h1><p>Click Open running quiz to focus the original secure exam. If it closes, this window will retry automatically.</p><button className="mt-4 rounded bg-blue-600 p-3 text-white" onClick={focusExisting}>Open running quiz</button><p role="status" className="mt-3">{focusMessage}</p></section></main>;
  }
  if (recoveryStarted !== null && contestAvailable && windowLease && !sessionToken && (!sessionError || sessionError === "Another quiz window is already active.")) {
    const remaining = Math.max(0, 30 - Math.floor((recoveryNow - recoveryStarted) / 1000));
    return <main className="flex min-h-screen items-center justify-center bg-slate-900 p-6 text-white"><section className="w-full max-w-lg rounded-xl bg-slate-800 p-8 text-center shadow" role="status"><h1 className="text-2xl font-bold text-blue-300">Recovering Your Quiz</h1><p className="mt-4">Your previous session is still registered. Please wait while we reconnect automatically.</p><p className="my-5 text-4xl font-bold tabular-nums">{remaining > 0 ? `${remaining}s` : "Checking..."}</p><p className="text-sm">Estimated wait. Do not refresh or close this window. We retry every 5 seconds. If the original quiz is still open, return to it.</p><p className="mt-4 text-amber-300">Your exam timer continues. Previously saved answers and warnings are retained.</p><button className="mt-5 rounded bg-blue-700 px-4 py-2" onClick={focusExisting}>Open running quiz</button><p className="mt-2">{focusMessage}</p></section></main>;
  }
  // Block duplicate or invalid quiz sessions

  if (sessionError && contestStatus !== "ENDED") {

    return (

      <main className="flex min-h-screen items-center justify-center bg-gray-100 p-6">

        <div className="w-full max-w-lg rounded-xl bg-white p-8 text-center shadow">

          <h1 className="text-2xl font-bold text-red-600">

            Quiz Access Denied

          </h1>

          <p className="mt-4 text-gray-700">

            {sessionError}

          </p>

          <p className="mt-3 text-sm text-gray-500">

            Only one active quiz session is allowed
            for each participant in this contest.

          </p>

          {timing?.exam_policy?.strict && !strictConsent && <section className="mt-4"><p>Strict preview checks your foreground application and monitor count during setup. Other Chrome sites are restricted during the exam. You may decline and close the quiz.</p><button className="rounded bg-blue-700 p-2 text-white" onClick={()=>{setStrictConsent(true);setSessionRetry(n=>n+1);}}>I consent to Strict exam checks</button></section>}
          {timing?.exam_policy?.advanced && <section className="mt-4 space-y-3 text-left"><p>Before starting, allow the exam security setup. No exam session is created until verification succeeds.</p>{sessionError === "Open this exam in normal Google Chrome." && <button className="block text-blue-700 underline" onClick={async()=>{try {const data=await apiRequest<{ticket:string}>("/auth/exam-handoff/issue/",{method:"POST",body:JSON.stringify({contest:Number(contestId)})}); window.location.href=`secureexam://${window.location.origin === "https://proctor-contest.vercel.app" ? "cloud" : "open"}/${contestId}/${data.ticket}`;}catch(e){setSessionError(e instanceof Error?e.message:"Transfer failed");}}}>Open normal Chrome and switch its account to this participant (allow launcher prompt)</button>}<p>First time: run the supplied Windows setup, load the secure_exam_extension folder at chrome://extensions, and register the Windows Agent. Sign in again in normal Chrome if needed.</p><button className="rounded bg-blue-700 p-2 text-white" onClick={()=>{sessionRequest.current=null;setSessionError("");setSessionRetry(n=>n+1);}}>Verify setup again</button></section>}
          {sessionError === "Another quiz window is already active." && (
            <p className="mt-4 text-sm text-gray-600">
              An existing session is still registered. Retrying every 5 seconds. If the original window is open, return to it. Otherwise recovery will continue after its heartbeat expires.
            </p>
          )}

          <button
            onClick={() => void handleCloseQuiz()}
            className="mt-6 rounded-lg bg-red-600 px-6 py-3 text-white"
          >

            Close Quiz Window

          </button>

        </div>

      </main>

    );

  }


  if (contestAvailable && requiresUnavailableAI && !sessionToken) {
    return <main className="flex min-h-screen items-center justify-center bg-gray-100 p-6"><section role="alert" className="w-full max-w-lg rounded-xl bg-white p-8 text-center shadow"><h1 className="text-2xl font-bold">AI enforcement unavailable</h1><p className="mt-4">This contest requires automatic AI enforcement, which is not available in the current release. Ask your teacher for a camera-only contest. No exam session has been started.</p><button onClick={() => void handleCloseQuiz()} className="mt-6 rounded-lg bg-blue-600 px-6 py-3 text-white">Back to Contests</button></section></main>;
  }

  // Wait until backend grants a session

  if (
    contestAvailable &&
    (sessionLoading || !sessionToken)
  ) {

    return (

      <main className="flex min-h-screen items-center justify-center">

        <p className="text-lg font-medium">

          Establishing secure quiz session...

        </p>

      </main>

    );

  }


  if (contestAvailable && !cameraReady) {
    return <main className="flex min-h-screen items-center justify-center bg-slate-900 p-6 text-white">
      <section className="w-full max-w-lg rounded-xl bg-slate-800 p-8 text-center">
        <h1 className="text-2xl font-bold">{hasStarted ? "Quiz Paused — Camera Unavailable" : "Camera Required"}</h1>
        <p className="mt-4">Enable your webcam to continue. {detectionEnabled ? (aiSource==="cloud"?"Sampled JPEG frames are sent securely to the configured detector. No audio is collected.":"AI runs locally in this browser. Only observation metadata is sent; no video or audio is uploaded.") : "Camera health is checked locally. AI object detection is not enabled; this page does not upload or record video or audio."}</p>
        {detectionEnabled&&<p className="mt-3 text-sm">{automaticAI?"Automatic AI warnings can count toward the auto-submit limit.":"AI signals are recorded for instructor review only."} AI can make mistakes; notify your instructor if a detection is incorrect.</p>}
        <p className="mt-3">{contestStatus === "UPCOMING" ? "Starts in" : "Time remaining"}: {formatTime((contestStatus === "UPCOMING" ? timeUntilStart : remainingTime) ?? 0)}</p>
        <p className="mt-3">Your answers are preserved while the camera is unavailable.</p>
        {permissionBlocked && <div className="mt-4 rounded bg-slate-700 p-4 text-left text-sm"><p>1. Click the camera or site information icon beside the address.</p><p>2. Set Camera to Allow, or reset the blocked permission.</p><p>3. Return here and press Retry Camera Permission.</p></div>}
        {cameraError && <p role="alert" className="mt-4 text-red-300">{cameraError}</p>}
        {!mobileMode && <p className="mt-4 text-sm">Use a built-in or USB webcam. Granting permission may briefly activate your default camera. Check the preview before continuing.</p>}
        {mobileMode || !choices.length ? (
        <button disabled={cameraLoading || closing} onClick={() => void enableCamera()} className="mt-6 w-full rounded bg-blue-600 p-3 disabled:opacity-50">{cameraLoading ? "Connecting / checking video feed..." : permissionBlocked ? "Retry Camera Permission" : "Enable / Reconnect Camera"}</button>
        ) : <div className="mt-4 space-y-3">
          <label className="block text-left" htmlFor="exam-camera">Exam webcam</label>
          <select id="exam-camera" className="w-full rounded bg-white p-3 text-black" disabled={cameraLoading || closing}
            value={selectedCamera} onChange={e=>{stopCamera(); setCameraError(""); setSelectedCamera(e.target.value);}}>
            <option value="">Select a webcam</option>
            {choices.map(d=><option key={d.id} value={d.id} disabled={d.kind==="linked"}>
              {d.label}{d.kind==="linked" ? " (phone / virtual camera unavailable)" : ""}
            </option>)}
          </select>
          {previewOK ? <>
            <video ref={cameraPreview} autoPlay muted playsInline aria-label="Webcam preview" className="mx-auto w-64 rounded bg-black" />
            <button disabled={closing} className="w-full rounded bg-blue-600 p-3" onClick={()=>{
              const track = cameraStream.current?.getVideoTracks()[0];
              if (!previewValid.current || closingRef.current || !identityValid()) return;
              if (!track || track.readyState!=="live" || !track.enabled || track.muted ||
                  (track.getSettings().deviceId && track.getSettings().deviceId!==selectedCamera)) {
                stopCamera(); setCameraError("Camera unavailable. Preview again."); return;
              }
              cameraHealthy.current=true; setCameraReady(true);
            }}>Confirm webcam and continue</button>
          </> : <button className="w-full rounded bg-blue-600 p-3 disabled:opacity-50" disabled={!selectedCamera || cameraLoading || closing}
            onClick={()=>void enableCamera(selectedCamera)}>{cameraLoading?"Checking webcam...":"Preview webcam"}</button>}
          <button className="w-full rounded border p-2" disabled={cameraLoading || closing}
            onClick={()=>void enableCamera()}>Refresh camera list</button>
        </div>}
        <button disabled={closing} onClick={() => void handleCloseQuiz()} className="mt-3 w-full rounded border p-3">Back to Contests</button>
      </section>
    </main>;
  }

  // Hide questions until the participant acknowledges the incident.
  if (contestAvailable && warning) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-900 p-6 text-white">
        <section role="alert" className="w-full max-w-lg rounded-xl bg-slate-800 p-8 text-center shadow">
          <h1 className="text-3xl font-bold text-red-400">Security Warning!</h1>
          <p className="mt-4">{warning}</p>
          <p className="mt-2 text-slate-300">Restricted actions are not allowed during the contest.</p>
          <p className="mt-5 text-sm">Violation Count</p>
          <p className="text-4xl font-bold text-red-400">{violationCount} / {timing?.exam_policy?.max_warnings ?? 3}</p>
          <p className="mt-5 text-sm">Time Remaining</p>
          <p className="text-2xl font-bold tabular-nums">{formatTime(remainingTime ?? 0)}</p>
          <p className="mt-3 text-sm text-slate-300">Your selected answers are preserved. The timer continues.</p>
          {fullscreenError && <p className="mt-3 text-red-300">{fullscreenError}</p>}
          {incident && <p className="mt-3">{reportError || "Recording violation..."}</p>}
          {incident && reportError && <button onClick={() => setRetry(n => n + 1)} className="mt-3 rounded bg-red-700 px-4 py-2">Retry recording</button>}
          <button type="button" onClick={() => void resumeQuiz()} disabled={enteringFullscreen || closing || submitting || !!incident}
            className="mt-6 w-full rounded-lg bg-blue-600 px-5 py-3 font-semibold disabled:opacity-50">Resume Quiz</button>
          <button type="button" onClick={() => void handleCloseQuiz()} disabled={closing || submitting || enteringFullscreen || !!incident}
            className="mt-3 w-full rounded-lg border border-slate-500 px-5 py-3 disabled:opacity-50">Back to Contests</button>
        </section>
      </main>
    );
  }

  // Require fullscreen before displaying questions; keep session and timer alive.
  if (contestAvailable && !examReady) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-900 p-6 text-white">
        <section className="w-full max-w-lg rounded-xl bg-slate-800 p-8 text-center shadow">
          <h1 className="text-2xl font-bold">
            {mobileMode?"Mobile browser exam":hasEnteredFullscreen ? "Fullscreen Required" : "Secure Quiz Environment"}
          </h1>
          <p className="mt-4 text-slate-300">
            {mobileMode ? "Keep this browser tab visible and your camera active. The official server timer continues." : hasEnteredFullscreen
              ? "Return to fullscreen to continue. Your selected answers are preserved."
              : "You must enter fullscreen mode to attempt this quiz."}
          </p>
          <p className="mt-5 text-sm text-slate-300">
            {contestStatus === "UPCOMING" ? "Contest Starts In" : "Time Remaining"}
          </p>
          <p className="mt-2 text-3xl font-bold tabular-nums">
            {formatTime((contestStatus === "UPCOMING" ? timeUntilStart : remainingTime) ?? 0)}
          </p>
          <p className="mt-3 text-sm text-green-400">Secure Quiz Session Active</p>
          <video ref={cameraPreview} autoPlay muted playsInline className="mx-auto mt-4 w-48 rounded bg-black" />
          <p className="text-sm text-green-400">Camera active</p>
          {!detectionEnabled && <p className="mt-1 text-sm text-amber-300">AI detection not enabled — camera health checks only</p>}
          <ul className="mt-5 space-y-2 rounded-lg bg-slate-700 p-4 text-left text-sm">
            <li>{mobileMode?"Mobile browser mode: tab visibility and browser checks only. OS apps, screenshots and other devices cannot be reliably blocked.":"Fullscreen mode is required."}</li>
            <li>Only one quiz session is allowed.</li>
            {detectionEnabled&&<li>{automaticAI?"Automatic AI warnings count toward the configured warning limit.":"AI detection is review-only for your exam mode."}</li>}
            <li>Do not leave the quiz window.</li>
            <li>Copy, paste, cut, right-click, drag and restricted shortcuts are prohibited.</li>
            <li>{timing?.exam_policy?.max_warnings ?? 3} recorded violations automatically submit and close your quiz.</li>
            <li>Submit before the official deadline.</li>
          </ul>
          {(fullscreenError || error) && (
            <p role="alert" className="mt-4 text-sm text-red-300">{fullscreenError || error}</p>
          )}
          <button type="button" onClick={() => void enterFullscreen()}
            disabled={enteringFullscreen || closing || submitting}
            className="mt-6 w-full rounded-lg bg-blue-600 px-5 py-3 font-semibold hover:bg-blue-700 disabled:opacity-50">
            {mobileMode?"Start mobile exam":enteringFullscreen ? "Entering fullscreen..." : hasEnteredFullscreen ? "Return to Fullscreen" : "Enter Fullscreen & Start Quiz"}
          </button>
          <button type="button" onClick={() => void handleCloseQuiz()} disabled={closing || submitting || enteringFullscreen}
            className="mt-3 w-full rounded-lg border border-slate-500 px-5 py-3 disabled:opacity-50">
            {closing ? "Closing..." : "Back to Contests"}
          </button>
        </section>
      </main>
    );
  }

  // Main quiz interface

  return (

    <main className={`pc-exam-main min-h-screen bg-gray-50 ${mobileMode?"p-3 pb-12 break-words":"p-6 pb-52 lg:pr-64"} ${contestStatus === "ONGOING" && sessionToken ? "select-none" : ""}`}>

      <div className="mx-auto max-w-4xl">

        <div className="pc-exam-header mb-8 flex flex-wrap items-center justify-between gap-4">

          <div>

            <h1 className="text-3xl font-bold text-gray-900">

              Contest Quiz

            </h1>

            <p className="mt-2 text-gray-600">

              Answer all questions and submit before
              the official deadline.

            </p>

          </div>

          <button
            onClick={() => void handleCloseQuiz()}
            disabled={closing || submitting}
            className="rounded-lg border border-gray-300 px-4 py-2 hover:bg-gray-100 disabled:opacity-50"
          >

            {closing
              ? "Closing..."
              : "Back to Contests"}

          </button>

        </div>


        {/* Active session indicator */}

        {sessionToken && contestAvailable && (

          <div className="pc-exam-status mb-5 rounded-lg bg-green-100 p-4 text-green-700">

            Secure Quiz Session Active — {mobileMode?"Mobile browser mode":isFullscreen ? "Fullscreen Active" : "Fullscreen Inactive"} — Warnings: {violationCount} / {timing?.exam_policy?.max_warnings ?? 3}

          </div>

        )}


        {contestAvailable && cameraReady && (detectionEnabled && sessionToken && timing.exam_policy ? <LiveAI enabled={contestStatus === "ONGOING" && examReady && !warning && !closing && !accountChanged && !terminated && score === null} stream={cameraStream.current} source={aiSource} contestId={contestId} sessionToken={sessionToken} flags={timing.exam_policy} tracker={aiTracker} onObservation={reportAI} inline={mobileMode}/> : <CameraIndicator stream={cameraStream.current} inline={mobileMode}/>)}
        <p className="mb-3 text-sm">Official deadline: <ScheduleDate value={timing.end_time} zone={timing.schedule_timezone}/></p>
        {/* Official contest timer */}

        <section className="pc-exam-timer mb-6 rounded-xl bg-white p-6 text-center shadow">

          {contestStatus === "UPCOMING" && (

            <>

              <p className="font-semibold text-blue-700">

                Contest Starts In

              </p>

              <p className="mt-2 text-4xl font-bold tabular-nums text-blue-800">

                {formatTime(timeUntilStart ?? 0)}

              </p>

              <p className="mt-2 text-sm text-gray-500">

                The quiz will become available
                automatically when the contest starts.

              </p>

            </>

          )}


          {contestStatus === "ONGOING" && (

            <>

              <p className="font-semibold text-green-700">

                Time Remaining

              </p>

              <p className="mt-2 text-4xl font-bold tabular-nums text-green-800">

                {formatTime(remainingTime ?? 0)}

              </p>

              <p className="mt-2 text-sm text-gray-500">

                The contest ends according to the
                official server schedule.

              </p>

            </>

          )}


          {contestStatus === "ENDED" && (

            <>

              <p className="font-semibold text-red-700">

                Contest Ended

              </p>

              <p className="mt-2 text-gray-600">

                The official contest deadline has
                passed. Quiz submissions are closed.

              </p>

            </>

          )}

        </section>


        {error && (

          <div className="mb-5 rounded-lg bg-red-100 p-4 text-red-700">

            {error}

          </div>

        )}


        {contestStatus === "ONGOING" && <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 grid grid-cols-2 content-around gap-12 overflow-hidden opacity-20 select-none">
          {Array.from({length: 8}, (_, i) => <div key={i} className="rotate-[-20deg] text-center text-sm font-bold text-slate-700">{user.email} · Contest {contestId}<br />{serverNowMs !== null ? new Date(serverNowMs).toISOString() : ""}</div>)}
        </div>}
        {/* Quiz questions */}

        {contestStatus === "ONGOING" &&
          examReady &&
          cameraReady &&
          sessionToken && (

          <>

            {questionsLoading ? (

              <div className="rounded-xl bg-white p-6 shadow">

                Loading quiz questions...

              </div>

            ) : questions.length === 0 ? (

              <div className="rounded-xl bg-white p-6 shadow">

                No questions are available for this contest.

                <button
                  onClick={() => void loadQuestions()}
                  className="ml-4 text-blue-600"
                >
                  Retry
                </button>

              </div>

            ) : (

              <>

                <div className="pc-question-progress mb-5 rounded-lg bg-white p-4 shadow">

                  <p className="font-medium">

                    Total Questions: {questions.length}

                  </p>

                  <p className="mt-1 text-sm text-gray-500">

                    Answered: {questions.filter(q => answered(q, answers[q.id])).length}
                    {" "}of{" "}{questions.length}

                  </p>
                  <div className="pc-progress-track" role="progressbar" aria-label="Answered questions" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={questions.filter(q => answered(q, answers[q.id])).length}>
                    <span style={{ width: `${questions.filter(q => answered(q, answers[q.id])).length / questions.length * 100}%` }} />
                  </div>
                  <div className="pc-question-nav" aria-label="Question navigation">
                    {questions.map((q, index) => <button key={q.id} type="button" aria-label={`Question ${index+1}${answered(q, answers[q.id]) ? ", answered" : ", unanswered"}`} className={answered(q, answers[q.id]) ? "pc-question-done" : ""} onClick={() => document.getElementById(`pc-question-${q.id}`)?.scrollIntoView({block:"start"})}>{index+1}</button>)}
                  </div>
                </div>


                <div className="space-y-6">

                  {questions.map((question, index) => (

                    <section
                      key={question.id}
                      id={`pc-question-${question.id}`}
                      className="pc-question-card rounded-xl bg-white p-6 shadow"
                    >

                      <div className="mb-4 flex flex-wrap justify-between gap-2">

                        <h2 className="text-lg font-semibold">

                          Question {index + 1}:{" "}
                          {question.question_text}

                        </h2>

                        <span className="pc-question-marks text-sm text-gray-500">

                          {question.marks} marks

                        </span>

                      </div>


                      <div className="space-y-3">

                        {isWritten(question) ? <WrittenAnswer question={question}
                          value={typeof answers[question.id] === "string" ? String(answers[question.id]) : ""}
                          disabled={submitting || closing || !!warning}
                          onChange={value => handleAnswerChange(question.id, value)} /> : question.options.map((option) => (

                          <label
                            key={option.id}
                            className="pc-answer-option flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 p-3 hover:bg-gray-50"
                          >

                            <input
                              type="radio"
                              name={`question-${question.id}`}
                              value={option.id}
                              checked={
                                answers[question.id] ===
                                option.id
                              }
                              onChange={() =>
                                handleAnswerChange(
                                  question.id,
                                  option.id
                                )
                              }
                              disabled={
                                contestStatus !== "ONGOING" ||
                                !sessionToken ||
                                submitting ||
                                closing
                              }
                              className="h-4 w-4"
                            />

                            <span>

                              {option.option_text}

                            </span>

                          </label>

                        ))}

                      </div>

                    </section>

                  ))}

                </div>


                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={
                    submitting ||
                    closing ||
                    contestStatus !== "ONGOING" ||
                    questionsLoading ||
                    !sessionToken
                  }
                  className="mt-8 rounded-lg bg-blue-600 px-8 py-3 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >

                  {submitting
                    ? "Submitting..."
                    : "Submit Quiz"}

                </button>

              </>

            )}

          </>

        )}

      </div>

    </main>

  );

}


function ParticipantQuizPageInner() {
  const params = useParams<{ contestId: string }>();
  const {user, loading: authLoading} = useAuth();
  const [mobileMode,setMobileMode]=useState(false);
  const [popupAllowed, setPopupAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    if (authLoading) return;
    const mobile=isMobileDevice();
    const mobileRoute=mobile && new URLSearchParams(window.location.search).get("mobile")==="1";
    let allowed = false;
    try {
      allowed = Boolean(
        window.opener &&
        !window.opener.closed &&
        window.opener.location.origin === window.location.origin &&
        user?.role === "PARTICIPANT" &&
        window.name === `secureQuiz_${user.id}_${Number(params.contestId)}`
      );
    } catch {
      allowed = false;
    }
    const timer = window.setTimeout(() => {setMobileMode(mobileRoute);setPopupAllowed(mobile?mobileRoute:allowed);}, 0);
    return () => window.clearTimeout(timer);
  }, [params.contestId, user?.id, user?.role, authLoading]);

  if (authLoading || popupAllowed === null) {
    return <main className="p-8">Validating quiz window...</main>;
  }

  if (!popupAllowed || !user || user.role !== "PARTICIPANT") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-100 p-6">
        <div className="w-full max-w-lg rounded-xl bg-white p-8 text-center shadow">
          <h1 className="text-2xl font-bold text-red-600">Quiz Access Denied</h1>
          <p className="mt-4 text-gray-700">Open the quiz using Attempt Quiz from Available Contests. Direct browser tab access is not allowed.</p>
          <Link href="/contests" className="mt-6 inline-block rounded-lg bg-blue-600 px-6 py-3 text-white">Back to Contests</Link>
        </div>
      </main>
    );
  }

  return (
    <Suspense fallback={<main className="p-8">Loading quiz...</main>}>
      <QuizContent key={`${params.contestId}-${user.id}`} participantId={user.id} mobileMode={mobileMode} />
    </Suspense>
  );
}
export default function ParticipantQuizPage() { return <Suspense fallback={<main>Loading exam...</main>}><ParticipantQuizPageInner /></Suspense>; }

async function releaseGuardAfterSubmission(): Promise<void> {
  await new Promise<void>(resolve => {
    let attempts = 0;
    let timer: number | undefined;
    const finish = () => { if (timer !== undefined) window.clearInterval(timer); window.removeEventListener("message", receive); resolve(); };
    const receive = (e: MessageEvent) => { if (e.source === window && e.origin === location.origin && e.data?.source === "guard-release" && e.data.released === true) finish(); };
    const send = () => { if (++attempts > 8) { finish(); return; } window.postMessage({source:"contest-guard",command:"end"},location.origin); };
    window.addEventListener("message", receive);
    timer = window.setInterval(send, 1000);
    send();
  });
}
