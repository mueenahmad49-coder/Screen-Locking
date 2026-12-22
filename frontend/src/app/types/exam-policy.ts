export const defaultExamPolicy = {"clipboard_restrict": true, "screenshot_shortcuts": true, "advanced": false, "strict": false, "submit_on_leave": false, "ai_enforce": false, "ai_mobile_enforce": false, "ai_review": false, "ai_source": "browser" as "browser" | "cloud", "mobile": true, "book": false, "multiple": false, "absence": false, "shuffle": false, "MCQ": true, "options": true, "TRUE_FALSE": true, "SHORT": false, "LONG": false, "allowed_apps": "calculatorapp.exe,calc.exe", "max_warnings": 5};
export type ExamPolicy = typeof defaultExamPolicy;

