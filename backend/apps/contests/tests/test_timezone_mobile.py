from datetime import timedelta, datetime, timezone as utc_timezone
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from apps.accounts.models import User
from apps.contests.models import Contest
from apps.registrations.models import Registration
from apps.quizzes.models import QuizSession

class ContestTimezoneMobileTests(TestCase):
    def setUp(self):
        self.admin=User.objects.create_user(email="tz-admin@example.test",password="TestPassword123!",first_name="Test",last_name="Admin",role="ADMIN")
        self.student=User.objects.create_user(email="tz-student@example.test",password="TestPassword123!",first_name="Test",last_name="Student",role="PARTICIPANT")
        self.client=APIClient()
        self.client.force_authenticate(self.admin)
        self.now=timezone.now().replace(microsecond=0)
        self.payload=dict(title="Timezone test",description="Test",start_time="2030-06-01T14:00:00+05:00",end_time="2030-06-01T15:00:00+05:00",registration_deadline="2030-06-01T13:00:00+05:00",status="DRAFT",schedule_timezone="Asia/Karachi",allow_mobile_exam=True)
    def test_explicit_time_zone_and_instant(self):
        res=self.client.post("/api/v1/contests/",self.payload,format="json")
        self.assertEqual(res.status_code,201,res.data)
        obj=Contest.objects.get(pk=res.data["id"])
        self.assertEqual(obj.start_time,datetime(2030,6,1,9,tzinfo=utc_timezone.utc))
        self.assertEqual(obj.schedule_timezone,"Asia/Karachi")
        self.assertTrue(obj.allow_mobile_exam)
    def test_invalid_zone_and_incompatible_mode(self):
        for payload in [{**self.payload,"schedule_timezone":"Not/AZone"},{**self.payload,"exam_policy":{"advanced":True}}]:
            self.assertEqual(self.client.post("/api/v1/contests/",payload,format="json").status_code,400)
    def test_clock(self):
        resp=self.client.get("/api/v1/contests/clock/")
        self.assertEqual(resp.status_code,200)
        self.assertIn("no-store",resp["Cache-Control"])
        self.assertLess(abs((resp.data["server_time"]-timezone.now()).total_seconds()),5)
    def create_ongoing(self,allow):
        obj=Contest.objects.create(title="Ongoing",description="Test",created_by=self.admin,start_time=self.now-timedelta(minutes=1),end_time=self.now+timedelta(minutes=20),registration_deadline=self.now-timedelta(minutes=2),status=Contest.Status.PUBLISHED,allow_mobile_exam=allow)
        Registration.objects.create(contest=obj,participant=self.student)
        return obj
    def test_timezone_and_mobile_lock_after_start(self):
        c=self.create_ongoing(False)
        url=f"/api/v1/contests/{c.pk}/"
        for change in [{"schedule_timezone":"UTC"},{"allow_mobile_exam":True}]:
            self.assertEqual(self.client.patch(url,change,format="json").status_code,400)
    def test_mobile_opt_in(self):
        a=self.create_ongoing(False)
        b=self.create_ongoing(True)
        self.client.force_authenticate(self.student)
        for c,expected in [(a,403),(b,201)]:
            resp=self.client.post(f"/api/v1/quizzes/contests/{c.pk}/session/start/",{"participant_id":self.student.pk,"mobile_mode":True},format="json",HTTP_USER_AGENT="Test Android")
            self.assertEqual(resp.status_code,expected,resp.data)
            self.assertEqual(QuizSession.objects.filter(contest=c).count(),1 if expected==201 else 0)
