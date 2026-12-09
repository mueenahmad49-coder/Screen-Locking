from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated, BasePermission
from rest_framework.response import Response
from apps.registrations.models import Registration
from .models import QuizSubmission, QuizViolation


class ParticipantOnly(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and request.user.is_active and request.user.role == "PARTICIPANT")


class ParticipantDashboardView(APIView):
    permission_classes = [IsAuthenticated, ParticipantOnly]

    def get(self, request):
        user = request.user
        registrations = [dict(id=r.pk, contest_id=r.contest_id, title=r.contest.title,
            registered_at=r.registered_at, start_time=r.contest.start_time,
            end_time=r.contest.end_time, status=r.contest.status)
            for r in Registration.objects.filter(participant=user).select_related("contest").order_by("-registered_at")]
        submissions = [dict(id=s.pk, contest_id=s.contest_id, title=s.contest.title,
            score=s.score, submitted_at=s.submitted_at, submission_type=s.submission_type)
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
        rows = [dict(question=a.question_id, question_text=a.question.question_text,
            selected_option_text=a.selected_option.option_text,
            is_correct=a.selected_option.is_correct, marks=a.question.marks if a.selected_option.is_correct else 0)
            for a in QuizAnswer.objects.filter(submission=submission).select_related("question", "selected_option").order_by("question__order")]
        return Response(rows, headers={"Cache-Control": "no-store"})
