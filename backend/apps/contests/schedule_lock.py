"""Keep an exam's original schedule immutable once it has started or been used."""

SCHEDULE_FIELDS = ("registration_deadline", "start_time", "end_time")
LOCKED_FIELDS = (*SCHEDULE_FIELDS, "schedule_timezone")
SCHEDULE_LOCK_MESSAGE = "Exam timings are locked after the exam starts or is attempted."


def schedule_is_locked(contest, now):
    # A saved, unpublished draft with no attempts can still be rescheduled.
    # Cancelled contests also remain locked after their scheduled start.
    if contest.status != "DRAFT" and now >= contest.start_time:
        return True
    # Protect legacy records that may already have been moved back to draft.
    return (
        contest.quiz_sessions.exists()
        or contest.quiz_submissions.exists()
    )


def schedule_update_errors(contest, changes, now):
    if not schedule_is_locked(contest, now):
        return {}
    errors = {
        field: SCHEDULE_LOCK_MESSAGE
        for field in LOCKED_FIELDS
        if field in changes and changes[field] != getattr(contest, field)
    }
    if changes.get("status") == "DRAFT" and contest.status != "DRAFT":
        errors["status"] = "A started exam cannot be moved back to Draft."
    return errors
