"""Authenticated AI signals. Webcam images are not persisted by this app."""
import json
import os
import uuid
from datetime import timedelta
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import URLError
from django.core import signing
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.contests.ai_policy import AI_CODES, cloud_configured, automatic_ai_warnings
from apps.contests.models import Contest
from apps.registrations.models import Registration
from apps.registrations.permissions import IsParticipant
from .models import QuizSession, QuizAIObservation, QuizViolation
from .session_views import SESSION_TIMEOUT, validate_quiz_session
from .monitoring_views import MonitoringAdminPermission

SALT = "quiz-ai-cloud-frame-v1"
COOLDOWN = 45
FRAME_LIMIT = 300_000

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def active_ai_session(request, contest_id):
    session = validate_quiz_session(request, contest_id)
    contest = session.contest
    if not contest.exam_policy.get("ai_review") or contest.start_time > timezone.now():
        raise PermissionDenied("AI monitoring is not enabled for this active exam.")
    if not Registration.objects.filter(contest=contest, participant=request.user).exists():
        raise PermissionDenied("Registration required.")
    return session

class ObservationSerializer(serializers.Serializer):
    event_id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=list(AI_CODES))
    proofs = serializers.ListField(child=serializers.CharField(max_length=2048), required=False, max_length=4)

def cloud_proofs_valid(session, kind, tokens, after=None):
    required = 4 if kind == "NO_PERSON" else 3
    if len(tokens) != required or len(set(tokens)) != required:
        return False
    try:
        frames = [signing.loads(t, salt=SALT, max_age=100) for t in tokens]
        if any(f["session"] != session.pk or kind not in f["alerts"] for f in frames):
            return False
        times = sorted(float(f["at"]) for f in frames)
        if (after is not None and times[0] <= after.timestamp()) or len({f["id"] for f in frames}) != required:
            return False
        return all(b-a >= 1.0 for a,b in zip(times,times[1:])) and times[-1]-times[0] >= (required-1)*2
    except (signing.BadSignature, KeyError, TypeError, ValueError):
        return False

class AIStatusView(APIView):
    permission_classes = [IsAuthenticated]
    def get(self, request):
        return Response({"cloud_configured": cloud_configured()}, headers={"Cache-Control": "no-store"})

class AIObservationView(APIView):
    permission_classes = [IsAuthenticated, IsParticipant]

    @transaction.atomic
    def post(self, request, contest_id):
        session = active_ai_session(request, contest_id)
        payload = ObservationSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        # Serialize observations against this participant's current session.
        session = QuizSession.objects.select_for_update().select_related("contest").get(pk=session.pk)
        now = timezone.now()
        policy = session.contest.exam_policy
        if not (session.is_active and session.last_heartbeat > now-timedelta(seconds=SESSION_TIMEOUT)
                and session.contest.status == Contest.Status.PUBLISHED
                and session.contest.start_time <= now < session.contest.end_time):
            raise PermissionDenied("Quiz session is invalid or expired.")
        kind = data["kind"]
        source = policy.get("ai_source", "browser")
        if not policy.get("ai_review") or not policy.get(AI_CODES[kind]) or source not in ("browser", "cloud"):
            raise PermissionDenied("This AI category is disabled.")
        prior = QuizAIObservation.objects.filter(event_id=data["event_id"]).first()
        if prior:
            if prior.session_id != session.pk or prior.kind != kind:
                raise PermissionDenied("Invalid event identifier.")
            return Response({"recorded": True, "automatic": automatic_ai_warnings(policy, session.mobile_mode), "event_id": str(prior.event_id)})
        last = QuizAIObservation.objects.filter(
            session__contest_id=contest_id, session__participant=request.user, kind=kind
        ).order_by("-created_at").first()
        if source == "cloud" and not cloud_proofs_valid(session, kind, data.get("proofs", []), last.created_at if last else None):
            raise ValidationError({"proofs": "Repeated new authenticated cloud detections are required."})
        if last and last.created_at > now-timedelta(seconds=COOLDOWN):
            return Response({"recorded": False, "automatic": False, "cooldown": True})
        event = QuizAIObservation.objects.create(session=session, event_id=data["event_id"], kind=kind, source=source)
        return Response({"recorded": True, "automatic": automatic_ai_warnings(policy, session.mobile_mode), "event_id": str(event.event_id)}, status=201)

class AICloudDetectionView(APIView):
    permission_classes = [IsAuthenticated, IsParticipant]
    def post(self, request, contest_id):
        session = active_ai_session(request, contest_id)
        if session.contest.exam_policy.get("ai_source") != "cloud" or not cloud_configured():
            raise PermissionDenied("Cloud YOLO is not configured for this contest.")
        # A small authenticated call; cache only rate-limit metadata, never frames.
        from django.core.cache import cache
        if not cache.add(f"ai-frame:{session.pk}", 1, timeout=2):
            return Response({"detail":"Please wait for the next frame."}, status=429)
        image = request.FILES.get("file")
        if not image or image.size > FRAME_LIMIT:
            raise ValidationError({"file":"A JPEG image up to 300 KB is required."})
        raw = image.read(FRAME_LIMIT+1)
        if len(raw)>FRAME_LIMIT or not raw.startswith(b"\xff\xd8"):
            raise ValidationError({"file":"Invalid JPEG image."})
        req = Request(os.environ["AI_CLOUD_URL"].rstrip("/")+"/detect", data=raw,
                      headers={"Content-Type":"image/jpeg","Authorization":"Bearer "+os.environ["AI_CLOUD_TOKEN"]}, method="POST")
        try:
            with build_opener(NoRedirect()).open(req, timeout=14) as response:
                result = json.loads(response.read(131073))
            counts={k:result[k] for k in ("person_count","phone_count","book_count")}
            if any(type(v) is not int or v<0 or v>100 for v in counts.values()):
                raise ValueError("Invalid detection counts")
            alerts=[]
            if counts["person_count"]==0:alerts.append("NO_PERSON")
            if counts["person_count"]>1:alerts.append("MULTIPLE_PERSONS")
            if counts["phone_count"]>0:alerts.append("MOBILE_PHONE")
            if counts["book_count"]>0:alerts.append("BOOK_DETECTED")
            proof=signing.dumps({"session":session.pk,"alerts":alerts,"at":timezone.now().timestamp(),"id":str(uuid.uuid4())}, salt=SALT)
            return Response({**counts,"alerts":alerts,"proof":proof},headers={"Cache-Control":"no-store"})
        except (URLError, TimeoutError, OSError, ValueError, KeyError, TypeError):
            return Response({"detail":"Cloud detector unavailable. No AI warning recorded."},status=503)

class AdminAIObservationsView(APIView):
    permission_classes = [IsAuthenticated, MonitoringAdminPermission]
    def get(self, request):
        query = request.query_params.get("q", "")[:150].strip()
        events = QuizAIObservation.objects.select_related("session__contest", "session__participant").order_by("-created_at")
        if query:
            events=events.filter(Q(session__participant__email__icontains=query)|Q(session__contest__title__icontains=query))
        if request.query_params.get("contest"):
            try: events=events.filter(session__contest_id=int(request.query_params["contest"]))
            except ValueError: raise ValidationError({"contest":"Invalid contest ID."})
        events=list(events[:200])
        warnings=set(QuizViolation.objects.filter(event_id__in=[e.event_id for e in events]).values_list("event_id",flat=True))
        return Response([{"id":e.pk,"student_id":e.session.participant_id,"email":e.session.participant.email,
            "contest_id":e.session.contest_id,"quiz":e.session.contest.title,"kind":e.kind,"source":e.source,
            "time":e.created_at,"mobile_mode":e.session.mobile_mode,"warning":e.event_id in warnings} for e in events],headers={"Cache-Control":"no-store"})
