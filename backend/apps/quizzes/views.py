from datetime import timedelta

from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.db import IntegrityError, transaction

from rest_framework import generics, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied, NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.contests.models import Contest
from apps.contests.permissions import IsAdminRole
from apps.registrations.models import Registration
from apps.registrations.permissions import IsParticipant

from .models import QuizQuestion, QuizSubmission, QuizSession
from .ordering import arrange, next_order

from .session_views import (
    validate_quiz_session,
    SESSION_TIMEOUT,
)

from .serializers import (
    QuizQuestionSerializer,
    ParticipantQuizQuestionSerializer,
    QuizSubmissionCreateSerializer,
    QuizSubmissionResultSerializer,
    QuizAnswerResultSerializer,
)


class ContestTimingView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def get(self, request, contest_id):

        contest = get_object_or_404(
            Contest,
            id=contest_id,
            status=Contest.Status.PUBLISHED,
        )

        # Capture server time once for a consistent response.
        now = timezone.now()

        if now < contest.start_time:
            timing_status = "UPCOMING"
        elif now < contest.end_time:
            timing_status = "ONGOING"
        else:
            timing_status = "ENDED"

        return Response({
            "server_time": now,
            "start_time": contest.start_time,
            "end_time": contest.end_time,
            "status": timing_status,
            "exam_policy": contest.exam_policy,
            "schedule_timezone": contest.schedule_timezone,
            "allow_mobile_exam": contest.allow_mobile_exam,
        }, headers={"Cache-Control": "no-store"})


def editable_contest(pk):
    contest = get_object_or_404(Contest.objects.select_for_update(), pk=pk)
    if contest.status != Contest.Status.DRAFT or contest.quiz_sessions.exists() or contest.quiz_submissions.exists():
        raise ValidationError("Only unused draft contests can be changed.")
    return contest


class AdminQuizQuestionListCreateView(generics.ListCreateAPIView):

    serializer_class = QuizQuestionSerializer

    permission_classes = [
        IsAuthenticated,
        IsAdminRole,
    ]

    queryset = QuizQuestion.objects.select_related(
        "contest"
    ).prefetch_related("options")


    @transaction.atomic
    def perform_create(self, serializer):
        contest = editable_contest(serializer.validated_data["contest"].pk)
        question = serializer.save(order=next_order(contest))
        arrange(contest)
        question.refresh_from_db()


class AdminQuizQuestionDetailView(generics.RetrieveUpdateDestroyAPIView):

    serializer_class = QuizQuestionSerializer

    permission_classes = [
        IsAuthenticated,
        IsAdminRole,
    ]

    queryset = QuizQuestion.objects.select_related(
        "contest"
    ).prefetch_related("options")


    @transaction.atomic
    def perform_update(self, serializer):
        contest = editable_contest(serializer.instance.contest_id)
        if serializer.validated_data.get("contest", contest).pk != contest.pk:
            raise ValidationError("Moving questions between contests is not allowed.")
        question = serializer.save(order=serializer.instance.order)
        arrange(contest)
        question.refresh_from_db()

    @transaction.atomic
    def perform_destroy(self, instance):
        contest = editable_contest(instance.contest_id)
        instance.delete()
        arrange(contest)


class BulkDeleteQuestionsView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    @transaction.atomic
    def post(self, request, contest_id):
        contest = editable_contest(contest_id)
        ids = request.data.get("ids")
        if not isinstance(ids, list) or not 1 <= len(ids) <= 1000 or any(type(i) is not int or i < 1 for i in ids):
            raise ValidationError("Select valid question IDs.")
        rows = QuizQuestion.objects.filter(contest_id=contest_id, pk__in=ids)
        if rows.count() != len(set(ids)):
            raise ValidationError("Question selection is stale or invalid.")
        rows.delete()
        arrange(contest)
        return Response({"count": len(set(ids))})


class ParticipantQuizQuestionListView(generics.ListAPIView):

    def list(self, request, *args, **kwargs):
        from .shuffle import shuffled_questions
        rows = list(self.get_serializer(self.get_queryset(), many=True).data)
        return Response(shuffled_questions(rows, request.user.pk, self.kwargs['contest_id']), headers={'Cache-Control':'no-store'})


    serializer_class = ParticipantQuizQuestionSerializer

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def get_queryset(self):  # type:ignore

        contest = get_object_or_404(
            Contest,
            id=self.kwargs.get("contest_id"),
            status=Contest.Status.PUBLISHED,
        )

        now = timezone.now()

        if not (contest.start_time <= now < contest.end_time):
            raise NotFound(
                "This contest is not currently ongoing."
            )

        is_registered = Registration.objects.filter(
            contest=contest,
            participant=self.request.user,
        ).exists()

        if not is_registered:
            raise PermissionDenied(
                "You are not registered for this contest."
            )

        if QuizSubmission.objects.filter(
            contest=contest,
            participant=self.request.user,
        ).exists():
            raise PermissionDenied(
                "You have already submitted this quiz."
            )

        # Screen Locking: Validate active quiz session.
        validate_quiz_session(
            self.request,
            contest.pk
        )

        return QuizQuestion.objects.filter(
            contest=contest
        ).prefetch_related("options")


class ParticipantQuizSubmissionCreateView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def post(self, request, contest_id):

        contest = get_object_or_404(
            Contest,
            id=contest_id,
            status=Contest.Status.PUBLISHED,
        )

        now = timezone.now()

        if not (contest.start_time <= now < contest.end_time):
            raise PermissionDenied(
                "Quiz submissions are allowed only during an ongoing contest."
            )

        is_registered = Registration.objects.filter(
            contest=contest,
            participant=request.user,
        ).exists()

        if not is_registered:
            raise PermissionDenied(
                "You are not registered for this contest."
            )

        if QuizSubmission.objects.filter(
            contest=contest,
            participant=request.user,
        ).exists():
            raise PermissionDenied(
                "You have already submitted this quiz."
            )

        # Screen Locking: Validate session before submission.
        session = validate_quiz_session(
            request,
            contest_id
        )

        leave = request.data.get("confirmed_leave") is True
        if leave and not contest.exam_policy.get("submit_on_leave", False):
            raise PermissionDenied("Automatic submission on leave is not enabled.")
        serializer = QuizSubmissionCreateSerializer(
            data=request.data,
            context={
                "request": request,
                "contest": contest,
                "allow_partial_answers": leave,
            }
        )

        serializer.is_valid(raise_exception=True)

        try:
            with transaction.atomic():

                now = timezone.now()

                cutoff = now - timedelta(
                    seconds=SESSION_TIMEOUT
                )

                # Revalidate and close the active session.
                updated = QuizSession.objects.filter(
                    pk=session.pk,
                    participant=request.user,
                    is_active=True,
                    last_heartbeat__gt=cutoff,
                    contest__start_time__lte=now,
                    contest__end_time__gt=now,
                    contest__status=Contest.Status.PUBLISHED,
                ).update(
                    is_active=False,
                    ended_at=now,
                )

                if not updated:
                    raise PermissionDenied(
                        "Quiz session is invalid or expired."
                    )

                submission = serializer.save()
                if leave:
                    submission.submission_type = "AUTOMATIC"
                    submission.save(update_fields=["submission_type"])

        except IntegrityError:
            return Response(
                {
                    "message": "Unable to save quiz submission."
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        result_serializer = QuizSubmissionResultSerializer(
            submission
        )

        return Response(
            {
                "message": "Quiz submitted successfully.",
                "result": result_serializer.data
            },
            status=status.HTTP_201_CREATED
        )


class ParticipantQuizSubmissionResultView(generics.RetrieveAPIView):

    serializer_class = QuizSubmissionResultSerializer

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def get_queryset(self):  # type:ignore

        return QuizSubmission.objects.filter(
            participant=self.request.user
        ).select_related(
            "contest",
            "participant"
        )


class ParticipantQuizAnswerResultView(generics.ListAPIView):

    serializer_class = QuizAnswerResultSerializer

    def list(self, request, *args, **kwargs):
        from .participant_views import result_rows
        submission = get_object_or_404(QuizSubmission, pk=self.kwargs["submission_id"], participant=request.user)
        return Response(result_rows(submission), headers={"Cache-Control": "no-store"})

    permission_classes = [
        IsAuthenticated,
        IsParticipant,
    ]

    def get_queryset(self):

        submission = get_object_or_404(
            QuizSubmission,
            id=self.kwargs.get("submission_id"),
            participant=self.request.user,
        )

        return submission.answers.select_related(  # type:ignore
            "question",
            "selected_option"
        )


class AdminQuizSubmissionListView(generics.ListAPIView):

    serializer_class = QuizSubmissionResultSerializer

    permission_classes = [
        IsAuthenticated,
        IsAdminRole,
    ]

    def get_queryset(self):  # type:ignore

        queryset = QuizSubmission.objects.select_related(
            "contest",
            "participant"
        )

        contest_id = self.request.query_params.get("contest")  # type:ignore

        if contest_id:
            queryset = queryset.filter(
                contest_id=contest_id
            )

        return queryset
