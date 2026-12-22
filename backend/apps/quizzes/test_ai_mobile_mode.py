from datetime import timedelta
import uuid
from django.test import TestCase
from django.core.exceptions import ValidationError
from django.utils import timezone
from rest_framework.test import APIClient
from apps.accounts.models import User
from apps.contests.models import Contest
from apps.contests.policy import default_policy
from apps.registrations.models import Registration
from .models import QuizSession, QuizAIObservation, QuizViolation, QuizSubmission

class MobileAIWarningTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_user(email="mobile-ai-admin@example.test", password="TestPassword123!", first_name="AI", last_name="Admin", role="ADMIN")
        cls.student = User.objects.create_user(email="mobile-ai-student@example.test", password="TestPassword123!", first_name="AI", last_name="Student", role="PARTICIPANT")

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.student)

    def contest(self, desktop=False, mobile=False, allow=True, review=True, max_warnings=5):
        now = timezone.now()
        c = Contest.objects.create(title="Mobile AI mock", description="Test", created_by=self.admin, start_time=now-timedelta(minutes=1), end_time=now+timedelta(minutes=10), registration_deadline=now-timedelta(minutes=2), status="PUBLISHED", allow_mobile_exam=allow, exam_policy={**default_policy(),"ai_review":review,"ai_enforce":desktop,"ai_mobile_enforce":mobile,"mobile":True,"book":True,"max_warnings":max_warnings})
        Registration.objects.create(contest=c, participant=self.student)
        return c

    def start(self, c, mobile=False, token=None, user_agent=None):
        return self.client.post(f"/api/v1/quizzes/contests/{c.pk}/session/start/", {"participant_id":self.student.pk,"mobile_mode":mobile,**({"resume_token":str(token)} if token else {})}, format="json", HTTP_USER_AGENT=user_agent or ("Android" if mobile else "Desktop"))

    def observation(self, s, kind="MOBILE_PHONE", event=None):
        event = str(event or uuid.uuid4())
        r = self.client.post(f"/api/v1/quizzes/contests/{s.contest_id}/ai/observe/",{"event_id":event,"kind":kind,"proofs":[]}, format="json", HTTP_X_QUIZ_SESSION=str(s.session_token))
        return event, r

    def warning(self, s, event, kind="MOBILE_PHONE", extra=None):
        return self.client.post(f"/api/v1/quizzes/contests/{s.contest_id}/session/violation/", {"event_id":event,"session_token":str(s.session_token),"reason":"AI: "+kind,"answers":[],**(extra or {})}, format="json",HTTP_USER_AGENT="Changed user agent")

    def session(self, c, mobile):
        r=self.start(c,mobile)
        self.assertEqual(r.status_code,201,r.data)
        self.assertEqual(r.data["mobile_mode"],mobile)
        s=QuizSession.objects.get(contest=c,participant=self.student)
        self.assertEqual(s.mobile_mode,mobile)
        return s

    def test_independent_policy_matrix(self):
        for desktop in (False,True):
            for mobile in (False,True):
                for device in (False,True):
                    with self.subTest(desktop=desktop,mobile=mobile,device=device):
                        c=self.contest(desktop,mobile)
                        s=self.session(c,device)
                        event,r=self.observation(s)
                        expected=mobile if device else desktop
                        self.assertEqual(r.status_code,201,r.data)
                        self.assertEqual(r.data["automatic"],expected)
                        self.assertEqual(self.observation(s,event=event)[1].data["automatic"],expected)
                        res=self.warning(s,event,extra={"mobile_mode":not device})
                        self.assertEqual(res.status_code,200 if expected else 403,res.data)
                        self.assertEqual(QuizViolation.objects.filter(session=s).count(),int(expected))

    def test_mobile_limit_and_idempotency(self):
        c=self.contest(mobile=True,max_warnings=2)
        s=self.session(c,True)
        self.assertEqual(self.warning(s,str(uuid.uuid4())).status_code,403)
        e,r=self.observation(s)
        self.assertTrue(r.data["automatic"])
        self.assertFalse(self.warning(s,e).data["terminated"])
        self.assertEqual(self.warning(s,e).data["violation_count"],1)
        self.assertTrue(self.observation(s)[1].data["cooldown"])
        e,r=self.observation(s,"BOOK_DETECTED")
        self.assertTrue(r.data["automatic"])
        w=self.warning(s,e,"BOOK_DETECTED")
        self.assertEqual(w.status_code,200,w.data)
        self.assertTrue(w.data["terminated"])
        self.assertEqual(w.data["violation_count"],2)
        s.refresh_from_db()
        self.assertFalse(s.is_active)
        self.assertEqual(QuizSubmission.objects.get(contest=c,participant=self.student).submission_type,"AUTOMATIC")
        self.assertEqual(self.warning(s,e,"BOOK_DETECTED").data["violation_count"],2)
        self.client.force_authenticate(self.admin)
        rows=self.client.get("/api/v1/quizzes/admin/ai-observations/").data
        self.assertEqual(len(rows),2)
        self.assertTrue(all(row["mobile_mode"] and row["warning"] for row in rows))

    def test_desktop_and_mobile_mode_resume(self):
        c=self.contest(desktop=True,mobile=True)
        s=self.session(c,True)
        self.assertEqual(self.start(c,False,s.session_token).status_code,403)
        same=self.start(c,True,s.session_token)
        self.assertEqual(same.status_code,200,same.data)
        self.assertEqual(same.data["session_token"],str(s.session_token))
        self.assertTrue(same.data["mobile_mode"])

    def test_user_agent_and_disabled_mobile_access(self):
        c=self.contest(allow=False)
        self.assertEqual(self.start(c,False,user_agent="Android").status_code,403)
        c2=self.contest(mobile=True)
        r=self.start(c2,False,user_agent="Android")
        self.assertEqual(r.status_code,201,r.data)
        self.assertTrue(r.data["mobile_mode"])

    def test_legacy_session_is_review_only(self):
        c=self.contest(desktop=True,mobile=True)
        s=self.session(c,True)
        QuizSession.objects.filter(pk=s.pk).update(mobile_mode=None)
        event,r=self.observation(s)
        self.assertFalse(r.data["automatic"])
        self.assertEqual(self.warning(s,event).status_code,403)
        self.client.force_authenticate(self.admin)
        self.assertIsNone(self.client.get("/api/v1/quizzes/admin/ai-observations/").data[0]["mobile_mode"])

    def test_create_policy_and_published_lock(self):
        self.client.force_authenticate(self.admin)
        payload=dict(title="Future test",description="Test",start_time="2030-06-01T14:00:00+05:00",end_time="2030-06-01T15:00:00+05:00",registration_deadline="2030-06-01T13:00:00+05:00",status="DRAFT",schedule_timezone="Asia/Karachi",allow_mobile_exam=True)
        base={**default_policy(),"ai_review":True,"ai_enforce":True,"ai_mobile_enforce":True,"mobile":True}
        for data in (
            {**payload,"exam_policy":{**base,"ai_review":False}},
            {**payload,"allow_mobile_exam":False,"exam_policy":base},
            {**payload,"exam_policy":{**base,"advanced":True}},
        ):
            r=self.client.post("/api/v1/contests/",data,format="json")
            self.assertEqual(r.status_code,400,r.data)
        r=self.client.post("/api/v1/contests/",{**payload,"exam_policy":base},format="json")
        self.assertEqual(r.status_code,201,r.data)
        url=f"/api/v1/contests/{r.data['id']}/"
        self.assertEqual(self.client.patch(url,{"status":"PUBLISHED"},format="json").status_code,200)
        self.assertEqual(self.client.patch(url,{"exam_policy":{**base,"ai_mobile_enforce":False}},format="json").status_code,400)

    def test_django_admin_model_policy_lock(self):
        c=self.contest(mobile=True)
        c.exam_policy={**c.exam_policy,"ai_mobile_enforce":False}
        with self.assertRaises(ValidationError) as error:
            c.full_clean()
        self.assertIn("exam_policy",error.exception.message_dict)
