from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from django.core.exceptions import ValidationError

DEFAULT_SCHEDULE_TIMEZONE = "Asia/Karachi"

def validate_schedule_timezone(value):
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError, TypeError):
        raise ValidationError("Select a valid IANA time zone, such as Asia/Karachi.")

def mobile_is_allowed(contest):
    policy = contest.exam_policy or {}
    return bool(contest.allow_mobile_exam and not (
        policy.get("advanced") or policy.get("strict")
    ))

def mobile_policy_errors(instance, changes):
    policy = changes.get("exam_policy", instance.exam_policy if instance else {}) or {}
    enabled = changes.get("allow_mobile_exam", instance.allow_mobile_exam if instance else False)
    if instance and "allow_mobile_exam" in changes and enabled != instance.allow_mobile_exam:
        if instance.status != "DRAFT" or instance.quiz_sessions.exists() or instance.quiz_submissions.exists():
            return {"allow_mobile_exam": "Mobile access is locked after publication or use."}
    if enabled and (policy.get("advanced") or policy.get("strict")):
        return {"allow_mobile_exam": "Mobile browser exams require Normal security."}
    if policy.get("ai_mobile_enforce") and not enabled:
        return {"exam_policy": "Mobile AI warnings require mobile browser access."}
    return {}

def is_mobile_request(request):
    # User agent and opt-in are compatibility hints, not proof of physical device.
    agent = request.META.get("HTTP_USER_AGENT", "").lower()
    return request.data.get("mobile_mode") is True or any(
        marker in agent for marker in ("android", "iphone", "ipad", "ipod", "mobile")
    )
