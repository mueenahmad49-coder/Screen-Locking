import type { ExamPolicy } from "./exam-policy";

export type ContestStatus = "DRAFT" | "PUBLISHED" | "CANCELLED";

export interface Contest {
  schedule_locked?: boolean;
  schedule_timezone?: string;
  allow_mobile_exam?: boolean;
  id: number;
  exam_policy?: ExamPolicy;
  title: string;
  description: string;
  start_time: string;
  end_time: string;
  registration_deadline: string;
  status: ContestStatus;
  created_at: string;
  updated_at: string;
}

export interface ContestData {
  schedule_timezone?: string;
  allow_mobile_exam?: boolean;
  exam_policy?: ExamPolicy;
  title: string;
  description: string;
  start_time: string;
  end_time: string;
  registration_deadline: string;
  status: ContestStatus;
}

export interface Registration {
  id: number;
  contest: number;
  contest_title: string;
  participant: number;
  participant_email: string;
  registered_at: string;
}
