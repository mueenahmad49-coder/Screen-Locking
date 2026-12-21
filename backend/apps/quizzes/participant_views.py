from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated, BasePermission
from rest_framework.response import Response
from apps.registrations.models import Registration
from .models import QuizSubmission, QuizViolation



def result_rows(submission):
    from .models import QuizQuestion
    from .serializers import QuizAnswerResultSerializer
    answers = {a.question_id: a for a in submission.answers.select_related("question", "selected_option", "submission")}
    rows = []
    for q in QuizQuestion.objects.filter(contest_id=submission.contest_id).order_by("order"):
        a = answers.get(q.pk)
        row = dict(QuizAnswerResultSerializer(a).data) if a else dict(question=q.pk, question_text=q.question_text, question_type=q.question_type, selected_option=None, selected_option_text=None, written_answer="", is_correct=None, marks=q.marks, awarded_marks=0, feedback="")
        row.update(attempted=a is not None, order=q.order)
        rows.append(row)
    return rows

def result_summary(submission):
    rows = result_rows(submission)
    categories = []
    for kind in ("MCQ", "TRUE_FALSE", "SHORT", "LONG"):
        group = [r for r in rows if r["question_type"] == kind]
        hidden = kind in ("SHORT", "LONG") and submission.grading_status != "GRADED"
        categories.append(dict(question_type=kind, total=sum(r["marks"] for r in group), obtained=None if hidden else sum(r["awarded_marks"] or 0 for r in group)))
    total = sum(r["marks"] for r in rows)
    return dict(total_marks=total, total_questions=len(rows), attempted=sum(r["attempted"] for r in rows), percentage=round(100*submission.score/total,2) if total and submission.grading_status=="GRADED" else None, categories=categories)

class ParticipantOnly(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and request.user.is_active and request.user.role == "PARTICIPANT")


class ParticipantDashboardView(APIView):
    permission_classes = [IsAuthenticated, ParticipantOnly]

    def get(self, request):
        user = request.user
        registrations = [dict(id=r.pk, contest_id=r.contest_id, title=r.contest.title,
            registered_at=r.registered_at, start_time=r.contest.start_time,
            end_time=r.contest.end_time, status=r.contest.status, schedule_timezone=r.contest.schedule_timezone)
            for r in Registration.objects.filter(participant=user).select_related("contest").order_by("-registered_at")]
        submissions = [dict(id=s.pk, contest_id=s.contest_id, title=s.contest.title,
            score=s.score, grading_status=s.grading_status, submitted_at=s.submitted_at, submission_type=s.submission_type, **result_summary(s))
            for s in QuizSubmission.objects.filter(participant=user).select_related("contest").order_by("-submitted_at")]
        violations = [dict(id=v.pk, contest_id=v.session.contest_id, title=v.session.contest.title,
            reason=v.reason, time=v.created_at)
            for v in QuizViolation.objects.filter(session__participant=user).select_related("session__contest").order_by("-created_at")]
        return Response(dict(registrations=registrations, submissions=submissions, violations=violations),
                        headers={"Cache-Control": "no-store"})


class OwnSubmissionAnswersView(APIView):
    permission_classes = [IsAuthenticated, ParticipantOnly]

    def get(self, request, pk):
        from django.shortcuts import get_object_or_404
        from .models import QuizAnswer
        submission = get_object_or_404(QuizSubmission, pk=pk, participant=request.user)
        from .serializers import QuizAnswerResultSerializer
        rows = submission.answers.select_related("question", "selected_option", "submission").order_by("question__order")
        return Response(result_rows(submission), headers={"Cache-Control": "no-store"})
