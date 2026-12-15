from datetime import timedelta
from django.utils import timezone
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated, BasePermission
from rest_framework.response import Response
from apps.registrations.models import Registration
from .models import QuizSession, QuizSubmission, QuizViolation
from .session_views import SESSION_TIMEOUT

class MonitoringAdminPermission(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and request.user.is_active and request.user.role == "ADMIN")

class AdminMonitoringView(APIView):
    permission_classes = [IsAuthenticated, MonitoringAdminPermission]

    def get(self, request):
        rows = {}
        def row(obj):
            key = (obj.contest_id, obj.participant_id)
            if key not in rows:
                u = obj.participant
                rows[key] = dict(contest_id=obj.contest_id, quiz=obj.contest.title,
                    max_warnings=obj.contest.exam_policy.get("max_warnings", 5),
                    student_id=u.pk, name=f"{u.first_name} {u.last_name}", email=u.email,
                    registered_at=None, session_status="Not attempted", violations=[],
                    submission_id=None, score=None, submitted_at=None, submission_type=None)
            return rows[key]
        for r in Registration.objects.select_related("contest", "participant"):
            row(r)["registered_at"] = r.registered_at
        now = timezone.now()
        seen = set()
        for s in QuizSession.objects.select_related("contest", "participant").order_by("-started_at", "-pk"):
            d = row(s)
            key = (s.contest_id, s.participant_id)
            if key in seen: continue
            seen.add(key)
            active = s.is_active and s.last_heartbeat > now-timedelta(seconds=SESSION_TIMEOUT) and s.contest.end_time > now and s.contest.status == "PUBLISHED"
            d["session_status"] = "Active" if active else ("Expired" if s.is_active else "Closed")
        for v in QuizViolation.objects.select_related("session__contest", "session__participant").order_by("created_at", "pk"):
            row(v.session)["violations"].append(dict(id=v.pk, reason=v.reason, time=v.created_at))
        for s in QuizSubmission.objects.select_related("contest", "participant"):
            d = row(s)
            d.update(submission_id=s.pk, score=s.score, submitted_at=s.submitted_at, submission_type=s.submission_type,
                session_status="Terminated" if s.submission_type == "AUTOMATIC" else "Submitted")
        return Response(list(rows.values()), headers={"Cache-Control": "no-store"})
