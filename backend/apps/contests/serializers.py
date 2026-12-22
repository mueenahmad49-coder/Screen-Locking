
from rest_framework import serializers
from django.utils import timezone
from .schedule_lock import schedule_is_locked, schedule_update_errors
from .models import Contest
from .scheduling import mobile_policy_errors
from .policy import DEFAULT_POLICY
from .ai_policy import ai_policy_error


class ContestSerializer(serializers.ModelSerializer):

    is_upcoming = serializers.BooleanField(read_only=True)
    is_ongoing = serializers.BooleanField(read_only=True)
    is_finished = serializers.BooleanField(read_only=True)
    schedule_locked = serializers.SerializerMethodField()

    def get_schedule_locked(self, obj):
        return schedule_is_locked(obj, timezone.now())

    class Meta:
        model = Contest

        fields = [
            "id",
            "title",
            "exam_policy",
            "description",
            "created_by",
            "start_time",
            "end_time",
            "registration_deadline",
            "schedule_timezone",
            "allow_mobile_exam",
            "status",
            "is_upcoming",
            "is_ongoing",
            "is_finished",
            "schedule_locked",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "created_by",
            "is_upcoming",
            "is_ongoing",
            "is_finished",
            "created_at",
            "updated_at",
        ]

    def validate_exam_policy(self, value):
        if not isinstance(value, dict) or set(value) - set(DEFAULT_POLICY):
            raise serializers.ValidationError("Invalid exam policy.")
        value = {**DEFAULT_POLICY, **value}
        for k, default in DEFAULT_POLICY.items():
            if type(value[k]) is not type(default):
                raise serializers.ValidationError("Invalid setting: " + k)
        if not 1 <= value['max_warnings'] <= 5 or len(value['allowed_apps']) > 1000:
            raise serializers.ValidationError("Invalid warning limit or application list.")
        if value['strict'] and not value['advanced']:
            raise serializers.ValidationError('Strict mode requires Advanced security.')
        ai_error = ai_policy_error(value)
        if ai_error:
            raise serializers.ValidationError(ai_error)
        return value

    def validate(self, attrs):
        instance = self.instance
        if instance is not None:
            errors = schedule_update_errors(instance, attrs, timezone.now())
            if errors:
                raise serializers.ValidationError(errors)
        if attrs.get("status") == Contest.Status.PUBLISHED and (instance is None or instance.status != Contest.Status.PUBLISHED):
            ai_error = ai_policy_error(attrs.get("exam_policy", instance.exam_policy if instance else DEFAULT_POLICY))
            if ai_error:
                raise serializers.ValidationError({"exam_policy": ai_error})
        mobile_errors = mobile_policy_errors(instance, attrs)
        if mobile_errors:
            raise serializers.ValidationError(mobile_errors)
        if instance and 'exam_policy' in attrs and attrs['exam_policy'] != instance.exam_policy:
            if instance.status != Contest.Status.DRAFT or instance.quiz_sessions.exists() or instance.quiz_submissions.exists():
                raise serializers.ValidationError("Security settings are locked after publication or use.")

        start_time = attrs.get(
            "start_time",
            instance.start_time if instance else None
        )

        end_time = attrs.get(
            "end_time",
            instance.end_time if instance else None
        )

        registration_deadline = attrs.get(
            "registration_deadline",
            instance.registration_deadline if instance else None
        )

        errors = {}

        if start_time and end_time and end_time <= start_time:
            errors["end_time"] = "End time must be after start time."

        if (
            start_time
            and registration_deadline
            and registration_deadline > start_time
        ):
            errors["registration_deadline"] = (
                "Registration deadline cannot be after contest start time."
            )

        if errors:
            raise serializers.ValidationError(errors)

        return attrs
