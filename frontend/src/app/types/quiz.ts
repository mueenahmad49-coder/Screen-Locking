export type QuestionType = "MCQ" | "TRUE_FALSE" | "SHORT" | "LONG";
export type QuizAnswerInput = { question_id: number; selected_option_id?: number; written_answer?: string };


export interface QuizOption {
  id: number;
  option_text: string;
  is_correct?: boolean;
  order: number;
}

export interface QuizQuestion {
  model_answer?: string;
  marking_guidelines?: string;
  id: number;
  contest: number;
  question_text: string;
  question_type?: QuestionType;
  marks: number;
  order: number;
  options: QuizOption[];
  created_at: string;
  updated_at: string;
}

export interface QuizOptionData {
  option_text: string;
  is_correct: boolean;
  order: number;
}

export interface QuizQuestionData {
  model_answer?: string;
  marking_guidelines?: string;
  contest: number;
  question_text: string;
  question_type?: QuestionType;
  marks: number;
  order: number;
  options: QuizOptionData[];
}

export interface QuizSubmission {
  id: number;
  contest: number;
  contest_title: string;
  participant: number;
  participant_email: string;
  score: number;
  grading_status?: "PENDING" | "GRADED";
  result_status?: "PENDING" | "SAVED" | "GRADED";
  can_publish?: boolean;
  submitted_at: string;
}
