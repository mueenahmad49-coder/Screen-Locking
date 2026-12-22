import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone

from apps.contests.models import Contest


class QuizQuestion(models.Model):

    class QuestionType(models.TextChoices):
        MCQ = "MCQ", "Multiple Choice"
        TRUE_FALSE = "TRUE_FALSE", "True / False"
        SHORT = "SHORT", "Short Question"
        LONG = "LONG", "Long Question"

    question_type = models.CharField(
        max_length=20,
        choices=QuestionType.choices,
        default=QuestionType.MCQ
    )

    model_answer = models.TextField(
        blank=True,
        default=""
    )

    marking_guidelines = models.TextField(
        blank=True,
        default=""
    )

    contest = models.ForeignKey(
        Contest,
        on_delete=models.CASCADE,
        related_name="quiz_questions"
    )

    question_text = models.TextField()

    marks = models.PositiveIntegerField(default=1)

    order = models.PositiveIntegerField(default=1)

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order"]
        constraints = [
            models.UniqueConstraint(
                fields=["contest", "order"],
                name="unique_question_order_per_contest"
            )
        ]

    def __str__(self):
        return f"{self.contest.title} - Question {self.order}"


class QuizOption(models.Model):

    question = models.ForeignKey(
        QuizQuestion,
        on_delete=models.CASCADE,
        related_name="options"
    )

    option_text = models.CharField(max_length=500)

    is_correct = models.BooleanField(default=False)

    order = models.PositiveIntegerField(default=1)

    class Meta:
        ordering = ["order"]
        constraints = [
            models.UniqueConstraint(
                fields=["question", "order"],
                name="unique_option_order_per_question"
            )
        ]

    def __str__(self):
        return self.option_text


class QuizSubmission(models.Model):

    contest = models.ForeignKey(
        Contest,
        on_delete=models.CASCADE,
        related_name="quiz_submissions"
    )

    participant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="quiz_submissions"
    )

    submission_type = models.CharField(
        max_length=12,
        choices=[
            ("UNKNOWN", "Unknown"),
            ("MANUAL", "Manual"),
            ("AUTOMATIC", "Automatic"),
        ],
        default="UNKNOWN"
    )

    score = models.PositiveIntegerField(default=0)

    grading_status = models.CharField(
        max_length=20,
        choices=[
            ("PENDING", "Pending Evaluation"),
            ("GRADED", "Graded"),
        ],
        default="GRADED"
    )

    submitted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-score", "submitted_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["contest", "participant"],
                name="unique_quiz_submission_per_participant"
            )
        ]

    def save(self, *args, **kwargs):
        if self._state.adding and self.submission_type == "UNKNOWN":
            self.submission_type = "MANUAL"

        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.participant.email} - {self.contest.title}"


class QuizAnswer(models.Model):

    submission = models.ForeignKey(
        QuizSubmission,
        on_delete=models.CASCADE,
        related_name="answers"
    )

    question = models.ForeignKey(
        QuizQuestion,
        on_delete=models.CASCADE,
        related_name="submitted_answers"
    )

    selected_option = models.ForeignKey(
        QuizOption,
        on_delete=models.PROTECT,
        related_name="selected_answers",
        null=True,
        blank=True
    )

    written_answer = models.TextField(
        blank=True,
        default=""
    )

    awarded_marks = models.PositiveIntegerField(
        null=True,
        blank=True
    )

    feedback = models.TextField(
        blank=True,
        default=""
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["submission", "question"],
                name="unique_answer_per_question_submission"
            )
        ]

    def clean(self):

        if self.question.contest_id != self.submission.contest_id:
            raise ValidationError(
                "Question does not belong to this contest."
            )

        if self.question.question_type in ("MCQ", "TRUE_FALSE"):

            if not self.selected_option_id:
                raise ValidationError(
                    "Select an option."
                )

            if self.selected_option.question_id != self.question_id:
                raise ValidationError(
                    "Selected option does not belong to this question."
                )

            if self.written_answer:
                raise ValidationError(
                    "Written answer is not allowed."
                )

        else:

            if self.selected_option_id:
                raise ValidationError(
                    "Options are not allowed."
                )

            if not self.written_answer.strip():
                raise ValidationError(
                    "Written answer is required."
                )

        if self.awarded_marks is not None:

            if self.awarded_marks > self.question.marks:
                raise ValidationError(
                    "Awarded marks exceed question marks."
                )

    def __str__(self):
        return f"Answer to Question {self.question.order}"


class QuizSession(models.Model):

    contest = models.ForeignKey(
        Contest,
        on_delete=models.CASCADE,
        related_name="quiz_sessions"
    )

    participant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="quiz_sessions"
    )

    session_token = models.UUIDField(
        default=uuid.uuid4,
        unique=True,
        editable=False
    )

    # Null for sessions created before V2.9.1; never guess their device mode.
    mobile_mode = models.BooleanField(null=True, default=None)

    is_active = models.BooleanField(default=True)

    started_at = models.DateTimeField(auto_now_add=True)

    last_heartbeat = models.DateTimeField(
        default=timezone.now
    )

    ended_at = models.DateTimeField(
        null=True,
        blank=True
    )

    class Meta:
        ordering = ["-started_at"]

        constraints = [
            models.UniqueConstraint(
                fields=["contest", "participant"],
                condition=models.Q(is_active=True),
                name="unique_active_quiz_session"
            )
        ]

    def __str__(self):
        return f"{self.participant.email} - {self.contest.title}"


class QuizViolation(models.Model):

    session = models.ForeignKey(
        QuizSession,
        on_delete=models.CASCADE,
        related_name="violations"
    )

    event_id = models.UUIDField(unique=True)

    reason = models.CharField(max_length=200)

    created_at = models.DateTimeField(auto_now_add=True)

class QuizAIObservation(models.Model):
    """Separately recorded AI signal; not proof of misconduct or a warning."""
    session = models.ForeignKey(QuizSession, on_delete=models.CASCADE, related_name="ai_observations")
    event_id = models.UUIDField(unique=True)
    kind = models.CharField(max_length=32)
    source = models.CharField(max_length=12)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["session", "kind", "created_at"], name="quiz_ai_session_kind_idx")]


class QuizReviewAppeal(models.Model):
    submission = models.ForeignKey(QuizSubmission, on_delete=models.PROTECT, related_name="review_appeals")
    question = models.ForeignKey(QuizQuestion, null=True, blank=True, on_delete=models.PROTECT)
    reason = models.TextField()
    status = models.CharField(max_length=12, default="PENDING", choices=[("PENDING","Pending"),("APPROVED","Approved"),("REJECTED","Rejected")])
    decision = models.TextField(blank=True, default="")
    reviewer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True)
    audit = models.JSONField(default=dict)
    is_valid = models.BooleanField(default=True)
    class Meta:
        constraints = [models.UniqueConstraint(fields=["submission"], condition=models.Q(is_valid=True), name="one_valid_review_per_submission")]


class QuizReattempt(models.Model):
    original = models.OneToOneField(QuizSubmission, on_delete=models.PROTECT, related_name="reattempt_request")
    new_contest = models.OneToOneField(Contest, null=True, blank=True, on_delete=models.PROTECT, related_name="reattempt_assignment")
    reason = models.TextField()
    status = models.CharField(max_length=12, default="PENDING")
    decision = models.TextField(blank=True, default="")
    reviewer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="reattempt_decisions")
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True)
