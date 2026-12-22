
from datetime import timedelta

from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.db import transaction, IntegrityError

from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied

from apps.contests.models import Contest
from apps.contests.scheduling import is_mobile_request, mobile_is_allowed
from apps.contests.ai_policy import automatic_ai_warnings
from apps.registrations.models import Registration
from apps.registrations.permissions import IsParticipant

from .models import QuizSession, QuizSubmission, QuizViolation, QuizAIObservation
from .serializers import (QuizSessionTokenSerializer, QuizViolationSerializer,
    QuizSubmissionCreateSerializer, QuizSubmissionResultSerializer)


SESSION_TIMEOUT = 30


class QuizSessionStartView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def post(self, request, contest_id):
        # Never start a quiz under a different cookie-authenticated account.
        expected = request.data.get("participant_id")
        if type(expected) is not int or expected != request.user.pk:
            raise PermissionDenied("Account changed. Reopen the quiz from your dashboard.")

        contest = get_object_or_404(
            Contest,
            id=contest_id,
            status=Contest.Status.PUBLISHED,
        )

        mobile_mode = is_mobile_request(request)
        if mobile_mode and not mobile_is_allowed(contest):
            raise PermissionDenied("This exam requires a desktop browser. Mobile access is not enabled for this contest.")

        if contest.exam_policy.get("strict") and request.data.get("strict_consent") is not True:
            raise PermissionDenied("Strict exam consent is required.")

        now = timezone.now()

        if now >= contest.end_time:
            raise PermissionDenied(
                "This contest has already ended."
            )

        if not Registration.objects.filter(
            contest=contest,
            participant=request.user,
        ).exists():
            raise PermissionDenied(
                "You are not registered for this contest."
            )

        cutoff = now - timedelta(seconds=SESSION_TIMEOUT)

        try:
            with transaction.atomic():

                QuizSession.objects.filter(
                    contest=contest,
                    participant=request.user,
                    is_active=True,
                    last_heartbeat__lte=cutoff,
                ).update(
                    is_active=False,
                    ended_at=now,
                )

                if QuizSubmission.objects.filter(
                    contest=contest,
                    participant=request.user,
                ).exists():
                    raise PermissionDenied(
                        "You have already submitted this quiz."
                    )

                resume_token = request.data.get("resume_token")
                if resume_token:
                    token_serializer = QuizSessionTokenSerializer(data={"session_token": resume_token})
                    token_serializer.is_valid(raise_exception=True)
                    resumed = QuizSession.objects.filter(contest=contest, participant=request.user,
                        session_token=token_serializer.validated_data["session_token"], is_active=True).first()
                    if resumed:
                        if resumed.mobile_mode is not None and resumed.mobile_mode != mobile_mode:
                            raise PermissionDenied("Resume the quiz in its original desktop or mobile mode.")
                        resumed.last_heartbeat = now
                        resumed.save(update_fields=["last_heartbeat"])
                        return Response({"message": "Quiz session recovered.", "session_token": str(resumed.session_token), "mobile_mode": resumed.mobile_mode,
                            "heartbeat_interval": 10, "session_timeout": SESSION_TIMEOUT,
                            "violation_count": QuizViolation.objects.filter(session__contest=contest, session__participant=request.user).count()})

                if QuizSession.objects.filter(
                    contest=contest,
                    participant=request.user,
                    is_active=True,
                ).exists():

                    return Response(
                        {
                            "message": "Another quiz window is already active."
                        },
                        status=status.HTTP_409_CONFLICT,
                    )

                session = QuizSession.objects.create(
                    contest=contest,
                    participant=request.user,
                    last_heartbeat=now,
                    mobile_mode=mobile_mode,
                )

        except IntegrityError:
            return Response(
                {
                    "message": "Another quiz window is already active."
                },
                status=status.HTTP_409_CONFLICT,
            )

        return Response(
            {
                "message": "Quiz session started successfully.",
                "session_token": str(session.session_token),
                "mobile_mode": session.mobile_mode,
                "heartbeat_interval": 10,
                "session_timeout": SESSION_TIMEOUT,
                "violation_count": QuizViolation.objects.filter(session__contest=contest, session__participant=request.user).count(),
            },
            status=status.HTTP_201_CREATED,
        )


class QuizSessionHeartbeatView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def post(self, request, contest_id):

        serializer = QuizSessionTokenSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)

        token = serializer.validated_data["session_token"]

        now = timezone.now()

        cutoff = now - timedelta(seconds=SESSION_TIMEOUT)

        updated = QuizSession.objects.filter(
            contest_id=contest_id,
            participant=request.user,
            session_token=token,
            is_active=True,
            last_heartbeat__gt=cutoff,
            contest__end_time__gt=now,
            contest__status=Contest.Status.PUBLISHED,
        ).update(
            last_heartbeat=now
        )

        if not updated:
            return Response(
                {
                    "message": "Quiz session is invalid or expired.",
                    "is_active": False,
                },
                status=status.HTTP_200_OK,
            )

        return Response({
            "message": "Heartbeat received.",
            "is_active": True,
        })


class QuizSessionEndView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def post(self, request, contest_id):

        serializer = QuizSessionTokenSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)

        token = serializer.validated_data["session_token"]

        session = get_object_or_404(
            QuizSession,
            contest_id=contest_id,
            participant=request.user,
            session_token=token,
        )

        QuizSession.objects.filter(
            pk=session.pk,
            is_active=True,
        ).update(
            is_active=False,
            ended_at=timezone.now(),
        )

        return Response({
            "message": "Quiz session closed successfully.",
            "is_active": False,
        })


def validate_quiz_session(request, contest_id):

    serializer = QuizSessionTokenSerializer(
        data={
            "session_token": request.headers.get(
                "X-Quiz-Session"
            )
        }
    )

    serializer.is_valid(raise_exception=True)

    token = serializer.validated_data["session_token"]

    now = timezone.now()

    cutoff = now - timedelta(seconds=SESSION_TIMEOUT)

    session = QuizSession.objects.filter(
        contest_id=contest_id,
        participant=request.user,
        session_token=token,
        is_active=True,
        last_heartbeat__gt=cutoff,
        contest__end_time__gt=now,
        contest__status=Contest.Status.PUBLISHED,
    ).first()

    if session is None:
        raise PermissionDenied(
            "Quiz session is invalid or expired."
        )

    return session


class QuizViolationView(APIView):
    permission_classes = [IsAuthenticated, IsParticipant]

    @transaction.atomic
    def post(self, request, contest_id):
        payload = QuizViolationSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        session = get_object_or_404(QuizSession, contest_id=contest_id,
            participant=request.user, session_token=data["session_token"])
        # A write locks the active session before counting incidents (also on SQLite).
        now = timezone.now()
        updated = QuizSession.objects.filter(pk=session.pk, is_active=True,
            last_heartbeat__gt=now-timedelta(seconds=SESSION_TIMEOUT),
            contest__start_time__lte=now, contest__end_time__gt=now,
            contest__status=Contest.Status.PUBLISHED).update(last_heartbeat=now)
        events = QuizViolation.objects.filter(session__contest_id=contest_id,
            session__participant=request.user)
        existing = events.filter(event_id=data["event_id"], session=session).exists()
        if existing:
            result = QuizSubmission.objects.filter(contest_id=contest_id, participant=request.user).first()
            return Response({"violation_count": events.count(), "terminated": result is not None,
                "result": QuizSubmissionResultSerializer(result).data if result else None})
        if not updated:
            raise PermissionDenied("Quiz session is invalid or expired.")
        if not Registration.objects.filter(contest_id=contest_id, participant=request.user).exists():
            raise PermissionDenied("You are not registered for this contest.")
        # Temporary classroom policy: AI observations do not count as violations.
        policy = session.contest.exam_policy
        reason = data["reason"]
        ai_kind = {"AI: NO_PERSON":"absence", "AI: MULTIPLE_PERSONS":"multiple", "AI: MOBILE_PHONE":"mobile", "AI: BOOK_DETECTED":"book"}.get(reason)
        if reason.startswith("AI:"):
            # A matching, previously accepted observation is required. AI
            # review records never contribute to the ordinary warning count.
            if not (automatic_ai_warnings(policy, session.mobile_mode) and policy.get(ai_kind, False)):
                raise PermissionDenied("Automatic AI warning is not enabled.")
            if not QuizAIObservation.objects.filter(
                event_id=data["event_id"], session=session, kind=reason[4:],
                source=policy.get("ai_source", "browser"),
                created_at__gte=now-timedelta(minutes=3),
            ).exists():
                raise PermissionDenied("A confirmed AI observation is required.")
        count = events.count()
        result = None
        if count >= policy.get("max_warnings", 3) - 1:
            submission = QuizSubmissionCreateSerializer(data={"answers": data["answers"]},
                context={"request": request, "contest": session.contest, "allow_partial_answers": True})
            submission.is_valid(raise_exception=True)
            result = submission.save()
            result.submission_type = "AUTOMATIC"
            result.save(update_fields=["submission_type"])
            QuizSession.objects.filter(pk=session.pk).update(is_active=False, ended_at=now)
        QuizViolation.objects.create(session=session, event_id=data["event_id"], reason=data["reason"])
        return Response({"violation_count": count + 1, "terminated": result is not None,
            "result": QuizSubmissionResultSerializer(result).data if result else None})
