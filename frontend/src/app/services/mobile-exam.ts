export function isMobileDevice() {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}
export function supportsMobileExam(contest: { allow_mobile_exam?: boolean; exam_policy?: {advanced?:boolean;strict?:boolean;ai_enforce?:boolean} }) {
  return contest.allow_mobile_exam === true && !contest.exam_policy?.advanced &&
    !contest.exam_policy?.strict && !contest.exam_policy?.ai_enforce;
}
