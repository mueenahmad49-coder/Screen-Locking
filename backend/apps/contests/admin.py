
from django.contrib import admin, messages
from django.core.exceptions import ValidationError
from django.db import transaction
from django.http import HttpResponseRedirect
from django.utils import timezone
from .schedule_lock import LOCKED_FIELDS, schedule_is_locked
from .models import Contest


@admin.register(Contest)
class ContestAdmin(admin.ModelAdmin):

    list_display = (
        "title",
        "created_by",
        "start_time",
        "end_time",
        "registration_deadline",
        "schedule_timezone",
        "allow_mobile_exam",
        "status",
    )

    list_filter = (
        "status",
        "start_time",
        "created_at",
    )

    search_fields = (
        "title",
        "description",
        "created_by__email",
    )

    readonly_fields = (
        "created_at",
        "updated_at",
    )

    ordering = ("-start_time",)

    def changeform_view(self, request, object_id=None, form_url="", extra_context=None):
        try:
            with transaction.atomic():
                return super().changeform_view(request, object_id, form_url, extra_context)
        except ValidationError as exc:
            # A form submitted right at the start boundary can fail its final
            # model validation. Roll back the save and present the reason.
            self.message_user(request, "; ".join(exc.messages), level=messages.ERROR)
            return HttpResponseRedirect(request.path)

    def get_object(self, request, object_id, from_field=None):
        obj = super().get_object(request, object_id, from_field)
        if obj is not None and request.method == "POST":
            # Serialize the admin form's save/validation against API updates.
            return type(obj).objects.select_for_update().filter(pk=obj.pk).first()
        return obj

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        if obj is not None:
            if schedule_is_locked(obj, timezone.now()):
                fields = (*fields, *LOCKED_FIELDS)
            if obj.status != Contest.Status.DRAFT or obj.quiz_sessions.exists() or obj.quiz_submissions.exists():
                fields = (*fields, "allow_mobile_exam", "exam_policy")
        return fields

    def save_model(self, request, obj, form, change):
        if not obj.pk:
            obj.created_by = request.user

        obj.full_clean()
        super().save_model(request, obj, form, change)
