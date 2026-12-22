import type { ExamPolicy } from "../types/exam-policy";
import { apiRequest } from "./api";

import type {
    QuizQuestion,
    QuizAnswerInput,
    QuestionType,
    QuizQuestionData,
    QuizSubmission,
} from "@/app/types/quiz";

export interface ContestTiming {
    schedule_timezone?: string;
    allow_mobile_exam?: boolean;
    exam_policy?: ExamPolicy;
    server_time: string;
    start_time: string;
    end_time: string;
    status: "UPCOMING" | "ONGOING" | "ENDED";
}


export interface QuizAnswerResult {
    question: number;
    question_text: string;
    selected_option: number | null;
    selected_option_text: string | null;
    is_correct: boolean | null;
    question_type?: QuestionType;
    written_answer?: string;
    awarded_marks?: number | null;
    feedback?: string;
    marks: number;
}


export interface QuizSessionResponse {
    mobile_mode?: boolean | null;
    message: string;
    session_token: string;
    heartbeat_interval: number;
    session_timeout: number;
    violation_count: number;
}


export interface QuizSessionStatus {
    message: string;
    is_active: boolean;
}


// Admin Quiz Questions

export async function getAdminQuestions() {
    return apiRequest<QuizQuestion[]>(
        "/quizzes/admin/questions/"
    );
}


export async function createQuizQuestion(
    data: QuizQuestionData
) {
    return apiRequest<QuizQuestion>(
        "/quizzes/admin/questions/",
        {
            method: "POST",
            body: JSON.stringify(data),
        }
    );
}


// Start Quiz Session

export async function startQuizSession(
    contestId: number,
    participantId: number,
    resumeToken?: string,
    strictConsent = false,
    mobileMode = false
): Promise<QuizSessionResponse> {

    return apiRequest<QuizSessionResponse>(
        `/quizzes/contests/${contestId}/session/start/`,
        {
            method: "POST",
            body: JSON.stringify({participant_id: participantId, resume_token: resumeToken, strict_consent: strictConsent, mobile_mode: mobileMode}),
        }
    );
}


// Quiz Session Heartbeat

export async function sendQuizHeartbeat(
    contestId: number,
    sessionToken: string
): Promise<QuizSessionStatus> {

    return apiRequest<QuizSessionStatus>(
        `/quizzes/contests/${contestId}/session/heartbeat/`,
        {
            method: "POST",
            body: JSON.stringify({
                session_token: sessionToken,
            }),
        }
    );
}


// End Quiz Session

export async function endQuizSession(
    contestId: number,
    sessionToken: string
): Promise<QuizSessionStatus> {

    return apiRequest<QuizSessionStatus>(
        `/quizzes/contests/${contestId}/session/end/`,
        {
            method: "POST",
            body: JSON.stringify({
                session_token: sessionToken,
            }),
        }
    );
}


// Participant Quiz Questions

export async function getContestQuestions(
    contestId: number,
    sessionToken: string
) {

    return apiRequest<QuizQuestion[]>(
        `/quizzes/contests/${contestId}/questions/`,
        {
            headers: {
                "X-Quiz-Session": sessionToken,
            },
        }
    );
}


// Contest Timing

export async function getContestTiming(
    contestId: number
): Promise<ContestTiming> {

    return apiRequest<ContestTiming>(
        `/quizzes/contests/${contestId}/timing/`, {cache:"no-store"}
    );
}


// Submit Quiz

export async function submitQuiz(
    contestId: number,
    answers: QuizAnswerInput[],
    sessionToken: string,
    confirmedLeave = false
) {

    const response = await apiRequest<{
        message: string;
        result: QuizSubmission;
    }>(
        `/quizzes/contests/${contestId}/submit/`,
        {
            method: "POST",

            headers: {
                "X-Quiz-Session": sessionToken,
            },

            body: JSON.stringify({
                answers, confirmed_leave: confirmedLeave,
            }),
        }
    );

    return response.result;
}


// Get Participant Submission

export async function getQuizSubmission(
    submissionId: number
) {

    return apiRequest<QuizSubmission>(
        `/quizzes/submissions/${submissionId}/`
    );
}


// Admin Quiz Submissions

export async function getQuizSubmissions(
    contestId?: number
) {

    const endpoint = contestId
        ? `/quizzes/admin/submissions/?contest=${contestId}`
        : "/quizzes/admin/submissions/";

    return apiRequest<QuizSubmission[]>(endpoint);
}


// Get Quiz Submission Answers

export async function getQuizSubmissionAnswers(
    submissionId: number
) {

    return apiRequest<QuizAnswerResult[]>(
        `/quizzes/submissions/${submissionId}/answers/`
    );
}


export async function reportQuizViolation(contestId: number, sessionToken: string,
    eventId: string, reason: string, answers: QuizAnswerInput[]) {
    return apiRequest<{violation_count: number; terminated: boolean; result: QuizSubmission | null}>(
        `/quizzes/contests/${contestId}/session/violation/`, {
            method: "POST", body: JSON.stringify({session_token: sessionToken, event_id: eventId, reason, answers}),
        });
}

export async function updateQuizQuestion(id: number, data: QuizQuestionData) {
    return apiRequest<QuizQuestion>(`/quizzes/admin/questions/${id}/`, {method: "PUT", body: JSON.stringify(data)});
}
export async function deleteQuizQuestions(contest: number, ids: number[]) {
    return apiRequest<{count:number}>(`/quizzes/admin/contests/${contest}/questions/delete/`, {method:"POST", body:JSON.stringify({ids})});
}
