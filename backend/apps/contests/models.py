
from django.conf import settings
from django.db import models
from django.utils import timezone
from django.core.exceptions import ValidationError
from .schedule_lock import LOCKED_FIELDS, schedule_update_errors
from .scheduling import DEFAULT_SCHEDULE_TIMEZONE, validate_schedule_timezone, mobile_policy_errors
from .ai_policy import ai_policy_error

class Contest(models.Model):

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"
        CANCELLED = "CANCELLED", "Cancelled"

    from .policy import default_policy
    exam_policy = models.JSONField(default=default_policy)

    title = models.CharField(max_length=200)

    description = models.TextField()

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_contests"
    )

    start_time = models.DateTimeField()

    end_time = models.DateTimeField()

    registration_deadline = models.DateTimeField()

    schedule_timezone = models.CharField(max_length=100, default=DEFAULT_SCHEDULE_TIMEZONE, validators=[validate_schedule_timezone])
    allow_mobile_exam = models.BooleanField(default=False)

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT
    )

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)
    
    def clean(self):
     errors = {}
     previous = None
     if self.pk:
        previous = type(self).objects.filter(pk=self.pk).first()
        if previous is not None:
            changes = {field: getattr(self, field) for field in (*LOCKED_FIELDS, "status")}
            errors.update(schedule_update_errors(previous, changes, timezone.now()))

     changed_policy = previous is None or self.exam_policy != previous.exam_policy
     publishing = self.status == self.Status.PUBLISHED and (previous is None or previous.status != self.Status.PUBLISHED)
     if previous is not None and changed_policy and (previous.status != self.Status.DRAFT or previous.quiz_sessions.exists() or previous.quiz_submissions.exists()):
        errors["exam_policy"] = "Security settings are locked after publication or use."
     if not isinstance(self.exam_policy, dict):
        errors["exam_policy"] = "Invalid exam policy."
     else:
        if changed_policy or publishing:
            if "ai_mobile_enforce" in self.exam_policy and type(self.exam_policy["ai_mobile_enforce"]) is not bool:
                errors["exam_policy"] = "Mobile automatic AI warnings must be a boolean."
            else:
                ai_error = ai_policy_error(self.exam_policy)
                if ai_error:
                    errors["exam_policy"] = ai_error
        errors.update(mobile_policy_errors(previous, {"allow_mobile_exam": self.allow_mobile_exam, "exam_policy": self.exam_policy}))

     if self.start_time and self.end_time:
        if self.end_time <= self.start_time:
            errors["end_time"] = "End time must be after start time."

     if self.registration_deadline and self.start_time:
        if self.registration_deadline > self.start_time:
            errors["registration_deadline"] = (
                "Registration deadline cannot be after contest start time."
            )

     if errors:
        raise ValidationError(errors)

    class Meta:
     ordering = ["-start_time"]

    constraints = [
        models.CheckConstraint(
            condition=models.Q(end_time__gt=models.F("start_time")),
            name="contest_end_after_start"
        ),
        models.CheckConstraint(
            condition=models.Q(
                registration_deadline__lte=models.F("start_time")
            ),
            name="contest_registration_before_start"
        ),
    ]

    def __str__(self):
        return self.title

    @property
    def is_upcoming(self):
        return (
            self.status == self.Status.PUBLISHED
            and timezone.now() < self.start_time
        )

    @property
    def is_ongoing(self):
        now = timezone.now()
        return (
            self.status == self.Status.PUBLISHED
            and self.start_time <= now < self.end_time
        )

    @property
    def is_finished(self):
        return timezone.now() >= self.end_time
