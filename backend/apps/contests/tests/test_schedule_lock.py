from datetime import timedelta
from unittest.mock import patch

from django.contrib.admin.sites import AdminSite
from django.core.exceptions import ValidationError
from django.test import RequestFactory, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.contests.admin import ContestAdmin
from apps.contests.models import Contest
from apps.contests.schedule_lock import SCHEDULE_FIELDS


class ContestScheduleLockTests(TestCase):
    def setUp(self):
        self.now = timezone.now().replace(microsecond=0)
        self.admin = User.objects.create_user(
            email="schedule-admin@example.test", password="TestPassword123!",
            first_name="Schedule", last_name="Admin", role="ADMIN", is_staff=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.contest = Contest.objects.create(
            title="Timing lock test", description="Test", created_by=self.admin,
            start_time=self.now - timedelta(minutes=10),
            end_time=self.now + timedelta(minutes=10),
            registration_deadline=self.now - timedelta(minutes=20),
            status=Contest.Status.PUBLISHED,
        )
        self.url = f"/api/v1/contests/{self.contest.pk}/"

    def test_ongoing_schedule_changes_rejected_and_database_unchanged(self):
        for field in SCHEDULE_FIELDS:
            original = getattr(self.contest, field)
            changed = original + timedelta(minutes=1)
            with self.subTest(field=field):
                response = self.client.patch(
                    self.url, {field: changed.isoformat()}, format="json"
                )
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn(field, response.data)
                self.contest.refresh_from_db()
                self.assertEqual(getattr(self.contest, field), original)

    def test_lock_is_permanent_and_visible(self):
        with patch("django.utils.timezone.now", return_value=self.contest.end_time):
            self.assertTrue(self.client.get(self.url).data["schedule_locked"])
            response = self.client.patch(
                self.url, {"end_time": (self.contest.end_time + timedelta(hours=1)).isoformat()},
                format="json",
            )
            self.assertEqual(response.status_code, 400, response.data)

    def test_no_draft_toggle_bypass(self):
        response = self.client.patch(self.url, {"status": "DRAFT"}, format="json")
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(self.client.patch(self.url, {"status": "CANCELLED"}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(self.url, {"status": "DRAFT"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(
            self.url, {"end_time": (self.contest.end_time + timedelta(hours=1)).isoformat()},
            format="json",
        ).status_code, 400)

    def test_unchanged_times_and_title_update_allowed(self):
        data = {field: getattr(self.contest, field).isoformat() for field in SCHEDULE_FIELDS}
        data["title"] = "Updated title"
        response = self.client.patch(self.url, data, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["schedule_locked"])

    def test_future_exam_editable_and_stale_request_rejected_at_start(self):
        # Shift the test fixture only, bypassing the application API.
        start = self.now + timedelta(hours=1)
        end = start + timedelta(hours=1)
        Contest.objects.filter(pk=self.contest.pk).update(start_time=start, end_time=end)
        self.assertFalse(self.client.get(self.url).data["schedule_locked"])
        later = end + timedelta(minutes=10)
        self.assertEqual(self.client.patch(self.url, {"end_time": later.isoformat()}, format="json").status_code, 200)
        with patch("django.utils.timezone.now", return_value=start):
            self.assertEqual(self.client.patch(
                self.url, {"end_time": (later + timedelta(minutes=1)).isoformat()},
                format="json",
            ).status_code, 400)
        self.contest.refresh_from_db()
        self.assertEqual(self.contest.end_time, later)

    def test_unused_draft_can_be_rescheduled(self):
        Contest.objects.filter(pk=self.contest.pk).update(status=Contest.Status.DRAFT)
        self.assertFalse(self.client.get(self.url).data["schedule_locked"])
        response = self.client.patch(
            self.url, {"end_time": (self.contest.end_time + timedelta(hours=1)).isoformat()},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)

    def test_full_put_cannot_change_timing(self):
        data = dict(title=self.contest.title, description=self.contest.description,
                    exam_policy=self.contest.exam_policy, status=self.contest.status)
        data.update({field: getattr(self.contest, field).isoformat() for field in SCHEDULE_FIELDS})
        data["end_time"] = (self.contest.end_time + timedelta(hours=1)).isoformat()
        response = self.client.put(self.url, data, format="json")
        self.assertEqual(response.status_code, 400, response.data)

    def test_django_admin_fields_readonly_and_model_validation(self):
        request = RequestFactory().get("/admin/contests/contest/")
        request.user = self.admin
        readonly = ContestAdmin(Contest, AdminSite()).get_readonly_fields(request, self.contest)
        self.assertTrue(set(SCHEDULE_FIELDS).issubset(readonly))
        self.contest.end_time += timedelta(hours=1)
        with self.assertRaises(ValidationError) as ctx:
            self.contest.full_clean()
        self.assertIn("end_time", ctx.exception.message_dict)
